"""Replaceable local retrieval index. Text and vectors share the history database.

Only Service's existing writer mutates SQLite. This worker reads snapshots,
computes embeddings on loopback, and submits validated commits to that writer.
No generated summaries, remote inference, or second index database.
"""
from __future__ import annotations

import contextlib
import hashlib
import json
import math
from pathlib import Path
import sqlite3
import struct
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

SCHEMA = '''
CREATE INDEX IF NOT EXISTS messages_semantic_candidates ON messages(length(trim(text)),session_id,entry_id)
 WHERE role IN ('user','assistant');
CREATE TABLE IF NOT EXISTS embedding_profiles(
 id TEXT PRIMARY KEY,signature TEXT NOT NULL,configuration TEXT NOT NULL,
 probe BLOB NOT NULL,active INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS one_embedding_profile ON embedding_profiles(active) WHERE active=1;
CREATE TABLE IF NOT EXISTS passages(
 profile TEXT NOT NULL REFERENCES embedding_profiles(id),
 message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
 start INTEGER NOT NULL,end INTEGER NOT NULL,content_sha TEXT NOT NULL,
 vector BLOB NOT NULL CHECK(typeof(vector)='blob' AND length(vector)>0 AND length(vector)%4=0),
 PRIMARY KEY(profile,message_id,start));
CREATE TABLE IF NOT EXISTS embedding_progress(
 profile TEXT NOT NULL REFERENCES embedding_profiles(id),
 message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
 next_offset INTEGER NOT NULL,complete INTEGER NOT NULL,
 PRIMARY KEY(profile,message_id));
'''
PROBE = 'History retrieval compatibility probe: the repaired audio callback now notices a newly connected device.'


def load_vector_functions(db):
    try:
        import sqlite_vec
    except ImportError:
        return False
    if not hasattr(db,'enable_load_extension'):
        return False
    db.enable_load_extension(True)
    try:
        sqlite_vec.load(db)
    except sqlite3.Error:
        return False
    finally:
        db.enable_load_extension(False)
    return True


def blob(vector):
    return struct.pack('<'+'f'*len(vector), *vector)


def floats(data):
    return struct.unpack('<'+'f'*(len(data)//4), data)


def compatible(a, b):
    if len(a) != len(b):
        return False
    aa=sum(v*v for v in a); bb=sum(v*v for v in b)
    return bool(aa and bb and sum(x*y for x,y in zip(a,b))/math.sqrt(aa*bb) > 0.99999)


def chunk(text, start, byte_limit=1800, overlap=160):
    fragment=text[start:].encode('utf8')[:byte_limit].decode('utf8','ignore')
    if not fragment:
        return start,start,True
    end=start+len(fragment)
    if end<len(text):
        boundary=max(fragment.rfind('\n\n'),fragment.rfind('\n'),fragment.rfind('. '))
        if boundary>len(fragment)//2:
            end=start+boundary+1
    complete=end>=len(text)
    following=end if complete else max(start+1,end-overlap)
    return end,following,complete


def active_profile(db):
    row=db.execute('SELECT * FROM embedding_profiles WHERE active=1').fetchone()
    return dict(row) if row else None


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Client:
    def __init__(self, settings):
        if settings.get('embeddings') is not True:
            raise ValueError('History embeddings are disabled')
        self.config=json.loads(Path(__file__).with_name('history-semantic.json').read_text())
        for key in ('endpoint','model','modelDirectory'):
            value=settings.get(key)
            if not isinstance(value,str) or not value.strip():
                raise ValueError('History embeddings require '+key)
            self.config[key]=value
        dimensions=settings.get('dimensions',self.config['dimensions'])
        if type(dimensions) is not int or dimensions<=0:
            raise ValueError('History dimensions must be a positive integer')
        self.config['dimensions']=dimensions
        if not Path(self.config['modelDirectory']).expanduser().is_absolute():
            raise ValueError('History modelDirectory must be an absolute path')
        url=urllib.parse.urlsplit(self.config['endpoint'])
        if url.scheme!='http' or url.hostname not in ('127.0.0.1','::1') or url.username is not None or url.password is not None or url.query or url.fragment:
            raise ValueError('History embeddings require an unauthenticated numeric loopback HTTP endpoint')
        host='[::1]' if url.hostname=='::1' else '127.0.0.1'
        self.config['endpoint']=f'http://{host}:{url.port or 80}{url.path}'
        self._stat=None; self._signature=None; self._identity=None
        self.lock=threading.Lock(); self.changed=threading.Event()
        self.last_error=None; self.indexing=False

    def identity(self):
        directory=Path(self.config['modelDirectory']).expanduser()
        paths=sorted(p for p in directory.iterdir() if p.is_file() and p.suffix in ('.safetensors','.json','.txt'))
        if not any(p.suffix=='.safetensors' for p in paths):
            raise RuntimeError('Local history embedding model is not installed')
        stamp=tuple((str(p),p.stat().st_size,p.stat().st_mtime_ns) for p in paths)
        with self.lock:
            if stamp!=self._stat:
                checks={}
                for path in paths:
                    with path.open('rb') as f:
                        checks[path.name]=hashlib.file_digest(f,'sha256').hexdigest()
                identity={k:v for k,v in self.config.items() if k not in ('modelDirectory','endpoint','batchSize')}
                identity.update(documentFormat=1,files=checks)
                self._identity=json.dumps(identity,sort_keys=True,separators=(',',':'))
                self._signature=hashlib.sha256(self._identity.encode()).hexdigest()
                self._stat=stamp
        return self._signature,self._identity

    def embed(self, texts, timeout=45):
        body=json.dumps({'model':self.config['model'],'input':[PROBE,*texts],
                         'dimensions':self.config['dimensions'],'max_length':8192,'truncation':False}).encode()
        request=urllib.request.Request(self.config['endpoint'],data=body,headers={'Content-Type':'application/json'})
        # Never honor proxy environment variables for private conversation text.
        opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
        try:
            with opener.open(request,timeout=timeout) as response:
                result=json.loads(response.read(8_000_000))
        except urllib.error.HTTPError as exc:
            raise RuntimeError(f'Local embedding endpoint returned HTTP {exc.code}') from None
        except (urllib.error.URLError,TimeoutError):
            raise RuntimeError('Local embedding server is unavailable; keyword search remains available') from None
        data=sorted(result['data'],key=lambda row:row['index'])
        if len(data)!=len(texts)+1 or [r['index'] for r in data]!=list(range(len(data))):
            raise ValueError('Incomplete local embedding response')
        vectors=[r['embedding'] for r in data]
        for v in vectors:
            if len(v)!=self.config['dimensions'] or not all(math.isfinite(x) for x in v) or not any(v):
                raise ValueError('Invalid local embedding vector')
        return vectors[0],vectors[1:]

    def query(self, db, text):
        profile=active_profile(db)
        signature,_=self.identity()
        if not profile or profile['signature']!=signature:
            self.changed.set()
            raise RuntimeError('Semantic index is initializing or rebuilding for the current model')
        prompt='Instruct: '+self.config['queryInstruction']+'\nQuery:'+text
        probe,vectors=self.embed([prompt],timeout=5)
        if not compatible(probe,floats(profile['probe'])):
            self.changed.set()
            raise RuntimeError('Embedding runtime changed; rebuilding semantic index rather than mixing vectors')
        return profile,blob(vectors[0])


def prepare_profile(db, params):
    """Writer-only. Never mix models, dimensions, prompts, or chunk contracts."""
    current=active_profile(db)
    if current and current['signature']==params['signature'] and compatible(floats(current['probe']),params['probe']):
        return {'profile':current['id']}
    key=hashlib.sha256(params['signature'].encode()+blob(params['probe'])).hexdigest()
    with db:
        db.execute('UPDATE embedding_profiles SET active=0 WHERE active=1')
        db.execute('INSERT INTO embedding_profiles VALUES(?,?,?,?,1,?) ON CONFLICT(id) DO UPDATE SET active=1',
                   (key,params['signature'],params['configuration'],blob(params['probe']),params['timestamp']))
        db.execute('DELETE FROM passages WHERE profile<>?',(key,))
        db.execute('DELETE FROM embedding_progress WHERE profile<>?',(key,))
    return {'profile':key}


def commit(db, params):
    current=active_profile(db)
    if not current or current['id']!=params['profile']:
        return {'committed':0}
    dimensions=json.loads(current['configuration'])['dimensions']; committed=0
    with db:
        for row in params['rows']:
            original=db.execute('SELECT m.*,s.title FROM messages m JOIN sessions s ON s.id=m.session_id WHERE m.id=?',(row['message_id'],)).fetchone()
            if not original or (original['session_id'],original['entry_id'])!=(row['session_id'],row['entry_id']) or hashlib.sha256(original['text'].encode()).hexdigest()!=row['content_sha']:
                continue  # Source rewrite overtook inference; row IDs can be reused.
            if hashlib.sha256(document_text(db,original,row['start'],row['end']).encode()).hexdigest()!=row['document_sha']:
                continue  # Same answer, but its branch context or title changed.
            size=len(original['text'])
            if not (0<=row['start']<row['end']<=size and row['start']<row['next_offset']<=size) or bool(row['complete'])!=(row['end']==size):
                raise ValueError('Embedding passage offsets do not match the source message')
            if len(row['vector'])!=dimensions or not all(math.isfinite(v) for v in row['vector']):
                raise ValueError('Embedding dimensions or values do not match the active profile')
            db.execute('INSERT OR REPLACE INTO passages VALUES(?,?,?,?,?,?)',
                       (current['id'],row['message_id'],row['start'],row['end'],row['content_sha'],blob(row['vector'])))
            db.execute('INSERT OR REPLACE INTO embedding_progress VALUES(?,?,?,?)',
                       (current['id'],row['message_id'],row['next_offset'],int(row['complete'])))
            committed+=1
    return {'committed':committed}


def preceding_user(db, row):
    if row['role']=='user': return ''
    found=db.execute('''WITH RECURSIVE ancestry(id,parent_id,depth) AS (
      SELECT id,parent_id,0 FROM entries WHERE session_id=? AND id=?
      UNION ALL SELECT e.id,e.parent_id,a.depth+1 FROM entries e JOIN ancestry a ON e.id=a.parent_id
      WHERE e.session_id=? AND a.depth<64)
      SELECT m.text FROM ancestry a JOIN messages m ON m.entry_id=a.id AND m.session_id=?
      WHERE m.role='user' AND length(m.text)>=24 ORDER BY a.depth LIMIT 1''',
      (row['session_id'],row['entry_id'],row['session_id'],row['session_id'])).fetchone()
    return found[0][:600] if found else ''


def document_text(db,row,start,end):
    context=preceding_user(db,row)
    document='Conversation: '+row['title'][:160]+'\n'
    if context: document+='Earlier user: '+context+'\n'
    return document+row['role'].title()+': '+row['text'][start:end]


def pending(db, client, profile):
    # Rank small covered-index rows first; don't reread every message body for
    # every inference batch. Only materialize the selected source passages.
    rows=db.execute('''WITH candidates AS MATERIALIZED (
      SELECT m.id,coalesce(p.next_offset,0) AS position FROM messages m
      JOIN entries e ON e.session_id=m.session_id AND e.id=m.entry_id
      LEFT JOIN embedding_progress p ON p.message_id=m.id AND p.profile=?
      WHERE m.role IN ('user','assistant') AND length(trim(m.text))>=? AND coalesce(p.complete,0)=0
      ORDER BY e.timestamp DESC,m.id DESC LIMIT ?)
      SELECT m.id,m.text,m.role,m.session_id,m.entry_id,s.title,c.position
      FROM candidates c JOIN messages m ON m.id=c.id JOIN sessions s ON s.id=m.session_id''',
      (profile,client.config['minimumCharacters'],client.config['batchSize'])).fetchall()
    jobs=[]; documents=[]
    for row in rows:
        text=row['text']; start=row['position']
        end,following,complete=chunk(text,start,client.config['chunkBytes'],client.config['overlapCharacters'])
        document=document_text(db,row,start,end)
        documents.append(document)
        jobs.append({'message_id':row['id'],'session_id':row['session_id'],'entry_id':row['entry_id'],
                     'start':start,'end':end,'next_offset':following,'document_sha':hashlib.sha256(document.encode()).hexdigest(),
                     'complete':complete,'content_sha':hashlib.sha256(text.encode()).hexdigest()})
    return jobs,documents


def worker(service, client, connect, now):
    while not service.stop.is_set():
        try:
            signature,identity=client.identity()
            with contextlib.closing(connect(service.path,True)) as db:
                profile=active_profile(db)
                needs_profile=not profile or profile['signature']!=signature or client.changed.is_set()
                if needs_profile:
                    jobs=[];documents=[]
                else:
                    jobs,documents=pending(db,client,profile['id'])
            if needs_profile:
                probe,_=client.embed([])
                service.synchronize('_semantic_profile',{'signature':signature,'configuration':identity,'probe':probe,'timestamp':now()})
                client.changed.clear(); client.last_error=None
                continue
            if not jobs:
                client.indexing=False
                service.stop.wait(2)
                continue
            client.indexing=True
            probe,vectors=client.embed(documents)
            if not compatible(probe,floats(profile['probe'])):
                client.changed.set()
                continue
            for job,vector in zip(jobs,vectors): job['vector']=vector
            service.synchronize('_semantic_commit',{'profile':profile['id'],'rows':jobs})
            client.last_error=None
            service.stop.wait(0.05)  # Give interactive work and new source imports a turn.
        except Exception as exc:
            client.indexing=False; client.last_error=str(exc)
            service.stop.wait(10)


def status(db, client):
    profile=active_profile(db)
    result={'model':client.config['model'],'indexing':client.indexing,'last_error':client.last_error,
            'eligible_messages':db.execute("SELECT count(*) FROM messages WHERE role IN ('user','assistant') AND length(trim(text))>=?",(client.config['minimumCharacters'],)).fetchone()[0],
            'indexed_messages':0,'passages':0}
    if profile:
        result.update(profile=profile['id'],indexed_messages=db.execute('SELECT count(*) FROM embedding_progress WHERE profile=? AND complete=1',(profile['id'],)).fetchone()[0],
                      passages=db.execute('SELECT count(*) FROM passages WHERE profile=?',(profile['id'],)).fetchone()[0])
    return result


def search(db, client, params, filters):
    profile,query=client.query(db,params['query'])
    if not load_vector_functions(db):
        raise RuntimeError('sqlite-vec is unavailable in the importer environment')
    clauses,args=filters(params)
    # Filter first, then rank distinct messages. One long message must not fill
    # the candidate pool with overlapping chunks and hide other conversations.
    nearest=db.execute('''SELECT m.id,min(vec_distance_cosine(p.vector,?)) AS distance
      FROM passages p JOIN messages m ON m.id=p.message_id
      JOIN entries e ON e.session_id=m.session_id AND e.id=m.entry_id
      JOIN sessions s ON s.id=m.session_id WHERE p.profile=?'''+(' AND '+' AND '.join(clauses) if clauses else '')+
      ' GROUP BY m.id ORDER BY distance LIMIT 100',[query,profile['id'],*args]).fetchall()
    hits=[]
    for candidate in nearest:
        row=db.execute('''SELECT m.id,m.session_id,m.entry_id,m.role,m.tool_name,e.timestamp,s.title,s.cwd,s.source_file,
          s.started_at,s.last_chat_at,s.updated_at,p.start AS char_offset,p.end AS char_end,
          substr(m.text,p.start+1,min(p.end-p.start,1200)) AS excerpt,vec_distance_cosine(p.vector,?) AS distance
          FROM passages p JOIN messages m ON m.id=p.message_id
          JOIN entries e ON e.session_id=m.session_id AND e.id=m.entry_id
          JOIN sessions s ON s.id=m.session_id WHERE p.profile=? AND m.id=? ORDER BY distance LIMIT 1''',
          (query,profile['id'],candidate['id'])).fetchone()
        if row: hits.append(dict(row))
    coverage=status(db,client)
    return hits,{'profile':profile['id'],'model':client.config['model'],
      'indexed_messages':coverage['indexed_messages'],'eligible_messages':coverage['eligible_messages'],
      'worker_error':coverage['last_error'],'scope':'User/assistant passages; tools remain keyword-searchable.'}


def fuse(lexical, semantic):
    merged={};scores={}
    for kind,hits in [('keyword',lexical),('semantic',semantic)]:
        for rank,hit in enumerate(hits,1):
            mid=hit['id'];scores[mid]=scores.get(mid,0)+1/(60+rank)
            if mid not in merged: merged[mid]=dict(hit);merged[mid]['matched_by']=[]
            merged[mid]['matched_by'].append(kind)
            if kind=='semantic':
                merged[mid].update(distance=hit['distance'],char_offset=hit['char_offset'],char_end=hit['char_end'],excerpt=hit['excerpt'])
    for mid,row in merged.items(): row['rank']=-scores[mid]
    return sorted(merged.values(),key=lambda row:row['rank'])


def select_hybrid(ranked, semantic_hits, limit):
    # Consensus alone can bury the very paraphrases semantic retrieval adds.
    # Preserve leading fused hits and a semantic prefix; fill deduplicated slots
    # in fused order. The stronger calling assistant judges the actual evidence.
    selected={row['id'] for row in ranked[:(limit+1)//2]}
    selected.update(row['id'] for row in semantic_hits[:limit//2])
    for row in ranked:
        if len(selected)>=limit: break
        selected.add(row['id'])
    return [row for row in ranked if row['id'] in selected][:limit]
