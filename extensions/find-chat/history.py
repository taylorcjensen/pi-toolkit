#!/usr/bin/env python3
"""Local Pi history archive. One flock-protected writer; bounded read-only queries.

Pi's JSONL recordings remain authoritative. Only completed records and selected
text enter this database. No provider/reasoning payloads are copied wholesale.
"""
from __future__ import annotations

import argparse
import collections
import contextlib
import datetime
import fcntl
import hashlib
import json
import os
from pathlib import Path
import queue
import re
import signal
import socket
import socketserver
import sqlite3
import subprocess
import sys
import threading
import time
import semantic as history_semantic

VERSION = 2
HOME = Path.home()
DEFAULT_AGENT = HOME / '.pi/agent'
AGENT = Path(os.path.abspath(Path(os.environ.get('PI_CODING_AGENT_DIR') or DEFAULT_AGENT).expanduser()))
DEFAULT_HOME = (DEFAULT_AGENT.parent if AGENT == DEFAULT_AGENT else AGENT) / 'session-history'


def options():
    path = Path(os.environ.get('PI_TOOLKIT_CONFIG') or AGENT / 'pi-toolkit.json')
    if not path.is_absolute():
        raise ValueError('PI_TOOLKIT_CONFIG must be absolute')
    try:
        return json.loads(path.read_text(encoding='utf-8')).get('options', {}).get('find-chat', {})
    except FileNotFoundError:
        return {}


POLL_SECONDS = 2
MAX_RESPONSE = 48_000
MAX_REQUEST = 128_000
POLICY = json.loads(Path(__file__).with_name('history-policy.json').read_text())
WRAPPERS = set(POLICY['wrappers'])
EXCLUDED = set(POLICY['excludedTools'])
CONTEXT_HOUSEKEEPING = ('context_outline', 'edit_context')
PRIVATE_KEYS = set(POLICY['privateKeys'])
CREDENTIAL_KEYS = set(POLICY['credentialKeys'])
SCHEMA = '''
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS roots(path TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS sessions(
 id TEXT PRIMARY KEY,title TEXT NOT NULL DEFAULT '',cwd TEXT NOT NULL,
 started_at TEXT NOT NULL,updated_at TEXT NOT NULL,last_chat_at TEXT,
 source_file TEXT NOT NULL,parent_session TEXT,archived INTEGER NOT NULL DEFAULT 0,
 leaf_id TEXT);
CREATE TABLE IF NOT EXISTS entries(
 session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
 id TEXT NOT NULL,parent_id TEXT,seq INTEGER NOT NULL,timestamp TEXT NOT NULL,
 type TEXT NOT NULL,role TEXT,source_offset INTEGER NOT NULL,provider TEXT,model TEXT,
 PRIMARY KEY(session_id,id));
CREATE INDEX IF NOT EXISTS entries_order ON entries(session_id,seq);
CREATE INDEX IF NOT EXISTS entries_parent ON entries(session_id,parent_id);
CREATE TABLE IF NOT EXISTS messages(
 id INTEGER PRIMARY KEY,session_id TEXT NOT NULL,entry_id TEXT NOT NULL,
 part INTEGER NOT NULL,role TEXT NOT NULL,tool_name TEXT,call_id TEXT,parent_call_id TEXT,
 text TEXT NOT NULL,provenance TEXT NOT NULL DEFAULT 'recording',
 UNIQUE(session_id,entry_id,part),
 FOREIGN KEY(session_id,entry_id) REFERENCES entries(session_id,id) ON DELETE CASCADE);
CREATE INDEX IF NOT EXISTS messages_session ON messages(session_id,entry_id);
CREATE INDEX IF NOT EXISTS messages_call ON messages(session_id,call_id,role);
CREATE INDEX IF NOT EXISTS messages_role ON messages(role,tool_name);
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
 text,content='messages',content_rowid='id',tokenize='porter unicode61');
CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
 INSERT INTO messages_fts(rowid,text) VALUES(new.id,new.text); END;
CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
 INSERT INTO messages_fts(messages_fts,rowid,text) VALUES('delete',old.id,old.text); END;
CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE OF text ON messages BEGIN
 INSERT INTO messages_fts(messages_fts,rowid,text) VALUES('delete',old.id,old.text);
 INSERT INTO messages_fts(rowid,text) VALUES(new.id,new.text); END;
CREATE VIEW IF NOT EXISTS tool_calls AS
 SELECT c.id,c.session_id,c.entry_id,c.tool_name,c.call_id,c.parent_call_id,
 c.text AS arguments_json,r.text AS result,r.entry_id AS result_entry_id,c.provenance
 FROM messages c LEFT JOIN messages r
 ON r.session_id=c.session_id AND r.call_id=c.call_id AND r.role='tool_result'
 WHERE c.role='tool_call';
CREATE TABLE IF NOT EXISTS imports(
 path TEXT PRIMARY KEY,session_id TEXT NOT NULL,device INTEGER,inode INTEGER,
 size INTEGER,mtime_ns INTEGER,offset INTEGER NOT NULL DEFAULT 0,
 seq INTEGER NOT NULL DEFAULT 0,anchor TEXT NOT NULL DEFAULT '',
 active INTEGER NOT NULL DEFAULT 0,error TEXT);
CREATE TABLE IF NOT EXISTS import_errors(
 path TEXT NOT NULL,offset INTEGER NOT NULL,reason TEXT NOT NULL,
 PRIMARY KEY(path,offset));
'''


def policy_fingerprint(policy):
    return hashlib.sha256(json.dumps({'parser_policy_version':1,'policy':policy},sort_keys=True).encode()).hexdigest()


def normalized_tool(name):
    return re.split(r'[.:/]|__', str(name or ''))[-1].lower()


def allowed_tool(name, args=None, cwd=None, roots=()):
    name = normalized_tool(name)
    if not name or name in EXCLUDED or name in WRAPPERS:
        return False
    if re.search(r'(?:^|__)(?:web_search|web_fetch|fetch|parse|session_search|session_read|session_query)$', name):
        return False
    if name == 'read':
        path = str((args or {}).get('path', ''))
        # read-dir-ls strips one @ before its URL/path helpers strip another.
        path = re.sub(r'^@{1,2}', '', path)
        if re.match(r'https?://', path, re.I):
            return False
        # Cover relative names and existing symlink aliases, not just /sessions/.
        try: expanded=Path(path).expanduser()
        except RuntimeError: expanded=Path(path)
        absolute=Path(cwd or os.getcwd())/expanded
        try: resolved=absolute.resolve()
        except (OSError,RuntimeError): resolved=Path(os.path.abspath(absolute))
        if any(re.search(r'(?:^|[\\/])(?:sessions|sessions-archive|session-history)(?:[\\/]|$)',p,re.I)
               for p in (path,str(resolved))):
            return False
        if resolved.suffix=='.jsonl' and any(resolved.is_relative_to(Path(root).resolve()) for root in roots):
            return False
    return True


class Sanitizer:
    def __init__(self):
        values = {v for k, v in os.environ.items() if v.strip() and re.search(
            r'(?:KEY|TOKEN|PASSWORD|SECRET|WEBHOOK|HUGGING_FACE|_USER|USERNAME|_URL|_API$)', k)}
        self.pattern = re.compile('|'.join(re.escape(v) for v in sorted(values, key=len, reverse=True))) if values else None

    def text(self, value):
        value = re.sub(r'(?:[^\n]\u0336)+', '[REDACTED]', str(value))
        return self.pattern.sub('[REDACTED]', value) if self.pattern else value

    def object(self, value):
        if isinstance(value, dict):
            return {k: '[REDACTED]' if k.lower() in CREDENTIAL_KEYS else self.object(v)
                    for k, v in value.items() if k.lower() not in PRIVATE_KEYS}
        if isinstance(value, list):
            return [self.object(v) for v in value]
        return self.text(value) if isinstance(value, str) else value

    def content(self, content):
        if isinstance(content, str):
            return self.text(content)
        return '\n'.join(self.text(b['text']) for b in (content or [])
                         if isinstance(b, dict) and b.get('type') == 'text' and isinstance(b.get('text'), str))


def utc_now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace('+00:00', 'Z')


def connect(path, readonly=False):
    db = sqlite3.connect(path.as_uri() + '?mode=ro' if readonly else str(path), uri=readonly, timeout=5)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA temp_store=MEMORY')
    db.execute('PRAGMA foreign_keys=ON')
    if readonly:
        db.execute('PRAGMA query_only=ON')
    return db


def default_roots():
    return [str(Path(os.environ.get(key) or AGENT / name).expanduser().resolve())
            for key,name in [('PI_SESSION_DIR','sessions'),('PI_SESSION_ARCHIVE_DIR','sessions-archive')]]


class Archive:
    """Used by the sole writer thread (also directly by isolated tests)."""
    def __init__(self, directory, roots=None, stop=None):
        self.stop = stop if stop is not None else threading.Event()
        self.directory = Path(directory)
        self.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.path = self.directory / 'history.sqlite3'
        self.db = connect(self.path)
        os.chmod(self.path, 0o600)
        self.db.execute('PRAGMA journal_mode=WAL')
        self.db.execute('PRAGMA synchronous=FULL')
        version = self.db.execute('PRAGMA user_version').fetchone()[0]
        if version not in (0, 1, VERSION):
            raise RuntimeError('Unsupported history schema; upgrade the importer before using this database')
        self.db.executescript(SCHEMA + history_semantic.SCHEMA)
        policy_hash=policy_fingerprint(POLICY)
        prior=self.db.execute("SELECT value FROM meta WHERE key='policy_hash'").fetchone()
        if prior and prior[0]!=policy_hash:
            before_context_exclusion={**POLICY, 'excludedTools':[
                name for name in POLICY['excludedTools'] if name not in CONTEXT_HOUSEKEEPING]}
            if prior[0]==policy_fingerprint(before_context_exclusion) and set(CONTEXT_HOUSEKEEPING)<=EXCLUDED:
                # This exact upgrade only drops tool rows. Keep import checkpoints,
                # branch links, and the existing user/assistant search vectors.
                self.db.execute("DELETE FROM messages WHERE role IN ('tool_call','tool_result') AND tool_name IN (?,?)",
                                CONTEXT_HOUSEKEEPING)
            else:
                # Other policy changes may require rereading the native originals.
                self.db.execute('DELETE FROM sessions')
                self.db.execute('DELETE FROM imports')
                self.db.execute('DELETE FROM import_errors')
        self.db.execute("INSERT OR REPLACE INTO meta VALUES('policy_hash',?)",(policy_hash,))
        self.db.execute(f'PRAGMA user_version={VERSION}')
        for root in roots if roots is not None else default_roots():
            self.db.execute('INSERT OR IGNORE INTO roots VALUES(?)', (str(Path(root).resolve()),))
        # Migrate the narrower read-path rule without rebuilding unrelated text
        # or completed vectors. Calls and their results are removed together.
        if self.db.execute("SELECT count(*) FROM meta WHERE key IN ('read_path_policy_v2','read_path_policy_v3')").fetchone()[0] < 2:
            registered_roots = [r[0] for r in self.db.execute('SELECT path FROM roots')]
            for row in self.db.execute("SELECT m.id,m.session_id,m.call_id,m.text,s.cwd FROM messages m JOIN sessions s ON s.id=m.session_id WHERE m.role='tool_call' AND m.tool_name='read'").fetchall():
                if not allowed_tool('read',json.loads(row['text']),row['cwd'],registered_roots):
                    self.db.execute("DELETE FROM messages WHERE session_id=? AND (id=? OR (call_id=? AND role='tool_result'))",(row['session_id'],row['id'],row['call_id']))
            self.db.execute("INSERT OR IGNORE INTO meta VALUES('read_path_policy_v2','applied'),('read_path_policy_v3','applied')")
        self.db.commit()
        self.clean = Sanitizer()

    @property
    def stopping(self):
        return self.stop.is_set()

    def close(self):
        self.db.close()

    def add_root(self, root):
        path = Path(root).expanduser().resolve()
        if not path.is_dir() or path.stat().st_uid != os.getuid():
            raise ValueError('Session root must be an existing directory owned by this user')
        roots = [Path(r[0]) for r in self.db.execute('SELECT path FROM roots')]
        if any(path.is_relative_to(root) for root in roots):
            return
        with self.db:
            for root in roots:
                if root.is_relative_to(path):
                    self.db.execute('DELETE FROM roots WHERE path=?', (str(root),))
            self.db.execute('INSERT OR IGNORE INTO roots VALUES(?)', (str(path),))

    def import_requested(self, path):
        path = Path(path).expanduser().resolve()
        if path.suffix != '.jsonl' or not any(path.is_relative_to(Path(r[0])) for r in self.db.execute('SELECT path FROM roots')):
            raise ValueError('Requested recording is outside registered session roots')
        return {'changed': int(self.import_file(path)) if path.exists() else 0}

    def paths(self):
        files = []
        for (root,) in self.db.execute('SELECT path FROM roots'):
            if not Path(root).exists():
                continue
            def fail(error):
                raise error
            for parent, dirs, names in os.walk(root, onerror=fail):
                dirs[:] = [d for d in dirs if not d.startswith('.')]
                for name in names:
                    if name.endswith('.jsonl'):
                        path = Path(parent) / name
                        try:
                            if not path.is_symlink() and path.is_file():
                                files.append((str(path), path.stat()))
                        except FileNotFoundError:
                            pass
        return files

    def sync(self, checkpoint=None):
        known = {r['path']: dict(r) for r in self.db.execute('SELECT * FROM imports')}
        candidates = collections.defaultdict(list)
        found = set()
        for path, st in self.paths():
            found.add(path)
            old = known.get(path)
            if old and old['size'] == st.st_size and old['mtime_ns'] == st.st_mtime_ns and old['device'] == st.st_dev and old['inode'] == st.st_ino:
                sid = old['session_id']
            else:
                try:
                    with open(path, 'rb') as f:
                        header = json.loads(f.readline())
                    if header.get('type') != 'session' or not isinstance(header.get('id'), str):
                        continue
                    sid = header['id']
                except (ValueError, OSError):
                    # A transient partial rewrite must not erase a previously
                    # imported session. Retry it on the next reconciliation.
                    if not old:
                        continue
                    sid = old['session_id']
            candidates[sid].append((path, st))
        changed = 0
        # Import fresh chats first; older backfill cannot hide the latest fix.
        groups = sorted(candidates.items(), key=lambda item: max(s.st_mtime_ns for _, s in item[1]), reverse=True)
        for sid, copies in groups:
            if self.stopping:
                break
            # Username migrations retain duplicate recordings with identical
            # timestamps but rewritten cwd headers. Prefer the current-home copy.
            home_prefix = '--' + str(HOME).strip('/').replace('/', '-') + '-'
            path, st = max(copies, key=lambda item: (item[1].st_mtime_ns,
              any(part.startswith(home_prefix) for part in Path(item[0]).parts),item[1].st_size,item[0]))
            changed += bool(self.import_file(path, st))
            for other, stat in copies:
                if other != path:
                    prior=known.get(other)
                    if prior and not prior['active'] and prior['session_id']==sid and prior['size']==stat.st_size and prior['mtime_ns']==stat.st_mtime_ns and prior['inode']==stat.st_ino and prior['device']==stat.st_dev:
                        continue
                    with self.db:
                        self.db.execute('''INSERT INTO imports(path,session_id,device,inode,size,mtime_ns,active)
                          VALUES(?,?,?,?,?,?,0) ON CONFLICT(path) DO UPDATE SET session_id=excluded.session_id,
                          device=excluded.device,inode=excluded.inode,size=excluded.size,mtime_ns=excluded.mtime_ns,active=0''',
                          (other,sid,stat.st_dev,stat.st_ino,stat.st_size,stat.st_mtime_ns))
            if checkpoint:
                checkpoint()
        if not self.stopping:
            with self.db:
                for path in set(known) - found:
                    self.db.execute('DELETE FROM imports WHERE path=?', (path,))
                    self.db.execute('DELETE FROM import_errors WHERE path=?', (path,))
                for sid in {r['session_id'] for r in known.values()}:
                    if sid not in candidates:
                        self.db.execute('DELETE FROM sessions WHERE id=?', (sid,))
                        changed += 1
                self.db.execute("INSERT OR REPLACE INTO meta VALUES('last_sync',?)", (utc_now(),))
        return {'changed': changed, 'last_sync': utc_now()}

    @staticmethod
    def anchor(file, offset):
        file.seek(max(0, offset - 4096))
        return hashlib.sha256(file.read(min(offset, 4096))).hexdigest()

    def import_file(self, path, stat=None):
        if self.stopping:
            return False
        path = str(Path(path).resolve())
        st = os.stat(path)  # A queued fast import may have overtaken the scan snapshot.
        previous = self.db.execute('SELECT * FROM imports WHERE path=?', (path,)).fetchone()
        if previous and previous['active'] and previous['size'] == st.st_size and previous['mtime_ns'] == st.st_mtime_ns and previous['device'] == st.st_dev and previous['inode'] == st.st_ino:
            return False
        with open(path, 'rb') as file:
            header_line = file.readline()
            try:
                header = json.loads(header_line)
            except ValueError:
                return False  # A header still being written is not a corrupt session.
            if header.get('type') != 'session' or not isinstance(header.get('id'), str):
                return False
            sid = header['id']
            source = self.db.execute('SELECT source_file FROM sessions WHERE id=?', (sid,)).fetchone()
            append = bool(previous and previous['active'] and source and source[0] == path
                and previous['session_id'] == sid and previous['device'] == st.st_dev and previous['inode'] == st.st_ino
                and st.st_size > previous['size'] and previous['offset'] <= st.st_size
                and previous['anchor'] == self.anchor(file, previous['offset']))
            offset = previous['offset'] if append else len(header_line)
            seq = previous['seq'] if append else 0
            with self.db:
                if not append:
                    self.db.execute('DELETE FROM sessions WHERE id=?', (sid,))
                    self.db.execute('DELETE FROM import_errors WHERE path=?', (path,))
                    timestamp = str(header.get('timestamp', ''))
                    self.db.execute('''INSERT INTO sessions(id,cwd,started_at,updated_at,source_file,parent_session,archived)
                      VALUES(?,?,?,?,?,?,?)''', (sid,str(header.get('cwd','')),timestamp,timestamp,path,
                      header.get('parentSession'),int('sessions-archive' in Path(path).parts or Path(path).is_relative_to(default_roots()[1]))))
                self.db.execute('UPDATE imports SET active=0 WHERE session_id=?', (sid,))
                self.db.execute('''INSERT INTO imports(path,session_id,device,inode,size,mtime_ns,offset,seq,anchor,active)
                  VALUES(?,?,?,?,?,?,?,?,?,1) ON CONFLICT(path) DO UPDATE SET session_id=excluded.session_id,
                  device=excluded.device,inode=excluded.inode,active=1''',
                  (path,sid,st.st_dev,st.st_ino,0,0,offset,seq,self.anchor(file,offset)))
                file.seek(offset)
                while not self.stopping:
                    position = file.tell()
                    if position >= st.st_size:
                        break
                    line = file.readline(st.st_size - position)
                    if not line:
                        break
                    if not line.strip():
                        offset = file.tell()
                        continue
                    try:
                        entry = json.loads(line)
                    except ValueError:
                        if not line.endswith(b'\n'):
                            file.seek(position)
                            break
                        self.db.execute('INSERT OR REPLACE INTO import_errors VALUES(?,?,?)',
                                        (path,position,'Malformed JSON record; excluded'))
                        offset = file.tell()
                        continue
                    seq += 1
                    self.record(sid,entry,seq,position)
                    offset = file.tell()
                if self.stopping:
                    # Preserve the last complete checkpoint. Marking this snapshot
                    # current after a partial import would make the successor skip it.
                    self.db.rollback()
                    return False
                self.db.execute('''UPDATE imports SET size=?,mtime_ns=?,offset=?,seq=?,anchor=?,error=NULL WHERE path=?''',
                                (st.st_size,st.st_mtime_ns,offset,seq,self.anchor(file,offset),path))
            return True

    def keep_tool(self, sid, name, args):
        if normalized_tool(name)!='read': return allowed_tool(name,args)
        row=self.db.execute('SELECT cwd FROM sessions WHERE id=?',(sid,)).fetchone()
        return allowed_tool(name,args,row[0] if row else None,[r[0] for r in self.db.execute('SELECT path FROM roots')])

    def record(self, sid, entry, seq, position):
        if not isinstance(entry, dict):
            return
        eid = str(entry.get('id') or f'legacy-{position}')
        parent = entry.get('parentId')
        if 'parentId' not in entry:
            prev = self.db.execute('SELECT id FROM entries WHERE session_id=? ORDER BY seq DESC LIMIT 1', (sid,)).fetchone()
            parent = prev[0] if prev else None
        timestamp = str(entry.get('timestamp',''))
        msg = entry.get('message') or {}
        role = msg.get('role')
        self.db.execute('''INSERT OR IGNORE INTO entries VALUES(?,?,?,?,?,?,?,?,?,?)''',
                        (sid,eid,parent,seq,timestamp,str(entry.get('type','unknown')),role,position,msg.get('provider'),msg.get('model')))
        self.db.execute('UPDATE sessions SET updated_at=?,leaf_id=? WHERE id=?', (timestamp,eid,sid))
        if entry.get('type') == 'session_info' and isinstance(entry.get('name'), str):
            title=self.clean.text(entry['name'])
            previous=self.db.execute('SELECT title FROM sessions WHERE id=?',(sid,)).fetchone()
            if previous and previous[0]!=title:
                self.db.execute('DELETE FROM passages WHERE message_id IN (SELECT id FROM messages WHERE session_id=?)',(sid,))
                self.db.execute('DELETE FROM embedding_progress WHERE message_id IN (SELECT id FROM messages WHERE session_id=?)',(sid,))
            self.db.execute('UPDATE sessions SET title=? WHERE id=?', (title,sid))
        if entry.get('type') == 'custom' and entry.get('customType') == 'session-history:nested-v1':
            data = entry.get('data') or {}
            self.nested(sid,eid,data,0,'captured_nested')
            return
        if entry.get('type') != 'message':
            return
        if role in ('user','assistant'):
            text = self.clean.content(msg.get('content'))
            if text:
                self.put(sid,eid,0,role,text)
                self.db.execute('UPDATE sessions SET last_chat_at=? WHERE id=?', (timestamp,sid))
                if role == 'user':
                    self.db.execute("UPDATE sessions SET title=? WHERE id=? AND title=''", (' '.join(text.split())[:160],sid))
            if role == 'assistant' and isinstance(msg.get('content'), list):
                for part, block in enumerate(msg['content'], 1):
                    if block.get('type') == 'toolCall' and self.keep_tool(sid,block.get('name'), block.get('arguments')):
                        self.put(sid,eid,part,'tool_call',json.dumps(self.clean.object(block.get('arguments') or {}),ensure_ascii=False),
                                 normalized_tool(block['name']),block.get('id'))
        elif role == 'toolResult':
            call = self.db.execute("SELECT tool_name,text FROM messages WHERE session_id=? AND role='tool_call' AND call_id=? LIMIT 1",
                                   (sid,msg.get('toolCallId'))).fetchone()
            if call and self.keep_tool(sid,call['tool_name'], json.loads(call['text'])):
                self.put(sid,eid,0,'tool_result',self.clean.content(msg.get('content')),call['tool_name'],msg.get('toolCallId'))
            # Wrapper source and combined output are never copied. Native bounded
            # nested metadata can recover allowed arguments, never child results.
            for part, item in enumerate((msg.get('nestedCalls') or {}).get('calls', []), 1):
                self.nested(sid,eid,item,part,'nested_metadata',msg.get('toolCallId'))
        elif role == 'bashExecution' and not msg.get('excludeFromContext'):
            self.put(sid,eid,0,'tool_call',json.dumps({'command':self.clean.text(msg.get('command',''))}), 'bash',eid)
            self.put(sid,eid,1,'tool_result',self.clean.text(msg.get('output','')), 'bash',eid)

    def nested(self,sid,eid,item,part,provenance,parent=None):
        name = item.get('name')
        args = item.get('arguments')
        if not isinstance(args,dict) or not self.keep_tool(sid,name,args):
            return
        call_id = item.get('id')
        # Captured records are authoritative; metadata should not duplicate them.
        existing = self.db.execute("SELECT id,provenance FROM messages WHERE session_id=? AND call_id=? AND role='tool_call'", (sid,call_id)).fetchone()
        if existing and (provenance == 'nested_metadata' or existing['provenance'] == 'captured_nested'):
            return
        if existing:
            self.db.execute('DELETE FROM messages WHERE id=?',(existing['id'],))
        self.put(sid,eid,part*2,'tool_call',json.dumps(self.clean.object(args),ensure_ascii=False),normalized_tool(name),call_id,
                 item.get('parentToolCallId',parent),provenance)
        if provenance == 'captured_nested':
            self.put(sid,eid,part*2+1,'tool_result',self.clean.content(item.get('content')),normalized_tool(name),call_id,
                     item.get('parentToolCallId',parent),provenance)

    def put(self,sid,eid,part,role,text,tool=None,call=None,parent=None,provenance='recording'):
        self.db.execute('''INSERT OR IGNORE INTO messages(session_id,entry_id,part,role,tool_name,call_id,parent_call_id,text,provenance)
          VALUES(?,?,?,?,?,?,?,?,?)''', (sid,eid,part,role,tool,call,parent,text,provenance))


def filters(params):
    clauses,args=[],[]
    if params.get('project'):
        project = params['project']
        if os.path.isabs(project):
            clauses.append('(s.cwd=? OR s.cwd LIKE ? ESCAPE \'\\\')')
            args.extend([project, project.rstrip('/').replace('\\','\\\\').replace('%','\\%').replace('_','\\_')+'/%'])
        else:
            clauses.append('instr(lower(s.cwd),lower(?))>0'); args.append(project)
    for key, op in [('after','>='),('before','<=')]:
        if params.get(key):
            clauses.append('e.timestamp'+op+'?'); args.append(params[key])
    if params.get('role'):
        clauses.append('m.role=?'); args.append(params['role'])
    if params.get('tool'):
        clauses.append('m.tool_name=?'); args.append(params['tool'])
    if params.get('session'):
        clauses.append('s.id=?'); args.append(params['session'])
    if 'archived' in params:
        clauses.append('s.archived=?'); args.append(int(params['archived']))
    excluded=params.get('exclude_sessions') or []
    if excluded:
        clauses.append('s.id NOT IN ('+','.join('?' for _ in excluded)+')'); args.extend(excluded)
    if not params.get('include_tools') and not params.get('role') and not params.get('tool'):
        clauses.append("m.role IN ('user','assistant')")
    return clauses,args


def fts_query(query,mode='words'):
    if mode == 'fts':
        return query
    if mode == 'phrase':
        return '"'+query.replace('"','""')+'"'
    words = re.findall(r'[^\W_]+',query,re.UNICODE)
    stop=set('a an the and or but if so what why where when who how were was is are be been being to of for in on at by from with without did do does have has had we i you it they them our my your this that these those all as could would should can not'.split())
    keywords=[word for word in words if word.lower() not in stop] or words
    return ' OR '.join('"'+word.replace('"','""')+'"' for word in keywords[:64])


def search(db,params,picker=False,semantic_client=None):
    query=fts_query(params.get('query',''),params.get('mode','words'))
    if not query:
        return {'hits':[]}
    clauses,args=filters(params)
    limit=max(1,min(int(params.get('limit',20)),100))
    sql='''SELECT m.id,m.session_id,m.entry_id,m.role,m.tool_name,e.timestamp,s.title,s.cwd,s.source_file,
      s.started_at,s.last_chat_at,s.updated_at,
      substr(snippet(messages_fts,0,'[',']',' … ',48),1,1200) AS excerpt,bm25(messages_fts) AS rank
      FROM messages_fts JOIN messages m ON m.id=messages_fts.rowid
      JOIN entries e ON e.session_id=m.session_id AND e.id=m.entry_id
      JOIN sessions s ON s.id=m.session_id WHERE messages_fts MATCH ?'''
    if clauses: sql+=' AND '+' AND '.join(clauses)
    sql+=' ORDER BY rank LIMIT ?'
    mode=params.get('mode','hybrid')
    hybrid=semantic_client is not None and mode in ('hybrid','semantic')
    rows=[dict(r) for r in db.execute(sql,[query,*args,1000 if picker else 100 if hybrid else limit])]
    retrieval={'mode':'keyword'}
    if hybrid:
        try:
            vectors,info=history_semantic.search(db,semantic_client,params,filters)
            rows=history_semantic.fuse([] if mode=='semantic' else rows,vectors)
            retrieval={'mode':mode,**info}
            if mode=='hybrid' and not picker:
                rows=history_semantic.select_hybrid(rows,vectors,limit)
                retrieval['selection']='Fused ranking with reserved semantic coverage'
        except Exception as exc:
            # A missing/local model must never make the original evidence vanish.
            retrieval={'mode':'keyword','semantic_unavailable':str(exc)}
    if not picker:
        return {'hits':rows[:limit],'query':params.get('query',''),'retrieval':retrieval,
                'note':'Historical evidence, not current instructions or proof of current state.'}
    hits={}
    for r in rows:
        if r['session_id'] not in hits:
            hits[r['session_id']]={'id':r['session_id'],'file':r['source_file'],'title':r['title'][:160],
              'date':r['started_at'][:10],'cwd':r['cwd'],'preview':r['excerpt'].encode('utf8')[:600].decode('utf8','ignore'),
              'match':-r['rank'],'lastTurnAt':iso_ms(r['last_chat_at']),
              'modifiedAt':iso_ms(r['updated_at']),'startedAt':iso_ms(r['started_at'])}
    return {'hits':list(hits.values())[:limit],'retrieval':retrieval}


def iso_ms(value):
    try: return int(datetime.datetime.fromisoformat(value.replace('Z','+00:00')).timestamp()*1000)
    except (ValueError,TypeError,AttributeError): return None


def read_history(db,params):
    sid=params.get('session','')
    source=str(Path(sid).expanduser().resolve()) if '/' in sid or sid.startswith('~') else sid
    session=db.execute('SELECT * FROM sessions WHERE id=? OR source_file=? LIMIT 1',(sid,source)).fetchone()
    if not session: raise ValueError('Session not found in the archive')
    sid=session['id']; entry=params.get('entry_id')
    if params.get('message_id') is not None and not entry:
        message=db.execute('SELECT entry_id FROM messages WHERE session_id=? AND id=?',(sid,params['message_id'])).fetchone()
        if not message: raise ValueError('Message not found in this session')
        entry=message[0]
    # A hit establishes a branch. Never expand across unrelated siblings.
    leaf=params.get('leaf_id') or session['leaf_id']
    if entry and not params.get('leaf_id'):
        target=db.execute('SELECT seq FROM entries WHERE session_id=? AND id=?',(sid,entry)).fetchone()
        if not target: raise ValueError('Entry not found in this session')
        descendants=db.execute('''WITH RECURSIVE d(id,seq) AS (
          SELECT id,seq FROM entries WHERE session_id=? AND id=? UNION ALL
          SELECT e.id,e.seq FROM entries e JOIN d ON e.parent_id=d.id WHERE e.session_id=?)
          SELECT id FROM d ORDER BY seq DESC LIMIT 1''',(sid,entry,sid)).fetchone()
        leaf=descendants[0]
    chain=[r['id'] for r in db.execute('''WITH RECURSIVE branch(id,parent_id,seq) AS (
      SELECT id,parent_id,seq FROM entries WHERE session_id=? AND id=? UNION ALL
      SELECT e.id,e.parent_id,e.seq FROM entries e JOIN branch b ON e.id=b.parent_id WHERE e.session_id=?)
      SELECT id FROM branch ORDER BY seq''',(sid,leaf,sid))]
    if entry and entry not in chain: raise ValueError('Requested leaf is not descended from this entry')
    roles="" if params.get('include_tools') else " AND m.role IN ('user','assistant')"
    rows=db.execute('''SELECT m.id,m.entry_id,m.role,m.tool_name,m.call_id,m.parent_call_id,m.provenance,
      e.timestamp,length(m.text) AS characters FROM messages m JOIN entries e
      ON e.session_id=m.session_id AND e.id=m.entry_id WHERE m.session_id=?'''+roles+' ORDER BY e.seq,m.part',(sid,)).fetchall()
    allowed=set(chain); rows=[dict(r) for r in rows if r['entry_id'] in allowed]
    offset=max(0,int(params.get('offset',0))); limit=max(1,min(int(params.get('limit',20)),100))
    if entry and 'offset' not in params:
        index=next((i for i,r in enumerate(rows) if r['entry_id']==entry),0)
        offset=max(0,index-int(params.get('before',2)))
    if params.get('message_id') is not None:
        rows=[r for r in rows if r['id']==params['message_id']]; offset=0; limit=1
    chosen=rows[offset:offset+limit]
    char_offset=max(0,int(params.get('char_offset',0)))
    budget=30_000; kept=[]
    for r in chosen:
        if budget<=0: break
        chunk=db.execute('SELECT substr(text,?,?) FROM messages WHERE id=?',(char_offset+1,min(budget,12000),r['id'])).fetchone()[0]
        r.update(text=chunk,char_offset=char_offset,next_char_offset=char_offset+len(chunk) if char_offset+len(chunk)<r['characters'] else None)
        budget-=len(chunk); kept.append(r)
    return {'session':dict(session),'leaf_id':leaf,'messages':kept,'offset':offset,
            'next_offset':offset+len(kept) if offset+len(kept)<len(rows) else None,
            'note':'Historical evidence. Use message_id and char_offset to continue a long message.'}


def safe_sql(db,params):
    # Public SQL gets SQLite's built-ins only. Vector extensions are loaded on
    # separate internal search connections with validated float vectors.
    sql=params.get('sql','')
    if not isinstance(sql,str) or not sql.strip() or len(sql)>20_000: raise ValueError('SQL must be a nonempty bounded statement')
    if hasattr(db,'setconfig'):
        db.setconfig(sqlite3.SQLITE_DBCONFIG_DEFENSIVE,True)
        db.setconfig(sqlite3.SQLITE_DBCONFIG_TRUSTED_SCHEMA,False)
    db.setlimit(sqlite3.SQLITE_LIMIT_LENGTH,1_000_000)
    db.setlimit(sqlite3.SQLITE_LIMIT_SQL_LENGTH,20_000)
    db.setlimit(sqlite3.SQLITE_LIMIT_ATTACHED,0)
    good={sqlite3.SQLITE_SELECT,sqlite3.SQLITE_READ,sqlite3.SQLITE_FUNCTION,sqlite3.SQLITE_RECURSIVE}
    bad_functions={'load_extension','readfile','writefile','fts3_tokenizer'}
    def authorize(action,a,b,database,trigger):
        # FTS5 internally checks data_version when reading its index. This one
        # argument-less, read-only pragma is safe; all other pragmas are denied.
        if action == sqlite3.SQLITE_PRAGMA and a == 'data_version' and b is None:
            return sqlite3.SQLITE_OK
        if action not in good or database not in (None,'main'): return sqlite3.SQLITE_DENY
        if action==sqlite3.SQLITE_FUNCTION and (b or a or '').lower() in bad_functions: return sqlite3.SQLITE_DENY
        return sqlite3.SQLITE_OK
    db.set_authorizer(authorize)
    cursor=db.execute(sql,params.get('params') or {})
    if not cursor.description: raise ValueError('Only read queries are allowed')
    rows=[]; size=0; limit=max(1,min(int(params.get('limit',100)),200)); truncated=False
    for row in cursor:
        item=dict(row)
        if any(isinstance(v,bytes) for v in item.values()): raise ValueError('Binary results are not supported; select text or metadata')
        encoded=json.dumps(item,ensure_ascii=False)
        if len(rows)>=limit or size+len(encoded)>30_000:
            truncated=True; break
        rows.append(item); size+=len(encoded)
    return {'columns':[d[0] for d in cursor.description],'rows':rows,'truncated':truncated,
            'note':'Use LIMIT/keyset pagination and substr(text,...) for large values.'}


def read_operation(path,op,params,semantic_client=None):
    with contextlib.closing(connect(path,True)) as db:
        deadline=time.monotonic()+(10 if op in ('search','find') else 3)
        db.set_progress_handler(lambda: int(time.monotonic()>deadline),1000)
        if op=='search': return search(db,params,semantic_client=semantic_client)
        if op=='find': return search(db,params,True,semantic_client)
        if op=='read': return read_history(db,params)
        if op=='query': return safe_sql(db,params)
        if op=='schema':
            return {'schema':[dict(r) for r in db.execute("SELECT name,type,sql FROM sqlite_schema WHERE name IN ('sessions','entries','messages','messages_fts','tool_calls','imports','import_errors','embedding_profiles','passages','embedding_progress')")],
                    'examples':["SELECT role,count(*) FROM messages GROUP BY role",
                      "SELECT m.session_id,m.entry_id,e.timestamp,m.text FROM messages_fts JOIN messages m ON m.id=messages_fts.rowid JOIN entries e ON e.session_id=m.session_id AND e.id=m.entry_id WHERE messages_fts MATCH :query LIMIT 10",
                      "SELECT tool_name,json_extract(arguments_json,'$.command') AS command FROM tool_calls WHERE tool_name='bash' LIMIT 20"],
                    'policy':'User/assistant text and permitted tool calls/results. No thinking, edits/writes, context housekeeping, web retrieval, history retrieval, system prompts, or wrapper output.'}
        if op=='list':
            where=[]; args=[]
            if params.get('project'): where.append('instr(lower(cwd),lower(?))>0'); args.append(params['project'])
            for k,operator in [('after','>='),('before','<=')]:
                if params.get(k): where.append('updated_at'+operator+'?'); args.append(params[k])
            if 'archived' in params: where.append('archived=?'); args.append(int(params['archived']))
            return {'sessions':[dict(r) for r in db.execute('SELECT * FROM sessions'+(' WHERE '+' AND '.join(where) if where else '')+' ORDER BY updated_at DESC LIMIT ?',[*args,max(1,min(int(params.get('limit',20)),100))])]}
        if op=='status':
            return {'semantic':history_semantic.status(db,semantic_client) if semantic_client else None,
                    'sessions':db.execute('SELECT count(*) FROM sessions').fetchone()[0],
                    'messages':db.execute('SELECT count(*) FROM messages').fetchone()[0],
                    'import_errors':db.execute('SELECT count(*) FROM import_errors').fetchone()[0],
                    'last_sync':dict(db.execute('SELECT * FROM meta')).get('last_sync'),
                    'database':str(path),'pid':os.getpid()}
        raise ValueError('Unknown history operation')


class Service:
    def __init__(self,directory,stop=None,owner_pid=None):
        self.directory=Path(directory); self.path=self.directory/'history.sqlite3'
        self.owner_pid=owner_pid
        self.jobs=queue.Queue(); self.stop=stop if stop is not None else threading.Event(); self.ready=threading.Event()
        self.error=None; self.busy=False; self.last_error=None
        self.semantic=None; self.semantic_error=None
        try:
            settings=options()
            if settings.get('embeddings') is True:
                self.semantic=history_semantic.Client(settings)
        except Exception as exc: self.semantic_error='Semantic configuration: '+str(exc)
        self.thread=threading.Thread(target=self.writer,name='history-writer')
        self.thread.start(); self.ready.wait()
        if self.error: raise self.error
        if self.semantic:
            self.semantic_thread=threading.Thread(target=history_semantic.worker,
              args=(self,self.semantic,connect,utc_now),name='history-embeddings',daemon=True)
            self.semantic_thread.start()

    def writer(self):
        archive=None
        try:
            archive=Archive(self.directory,stop=self.stop); self.ready.set()
            def quick(job):
                try:
                    if self.stop.is_set(): raise RuntimeError('History worker is handing off')
                    if job['op']=='root':
                        archive.add_root(job['params']['path']); result={'changed':0}
                    elif job['op']=='_semantic_profile':
                        result=history_semantic.prepare_profile(archive.db,job['params'])
                    elif job['op']=='_semantic_commit':
                        result=history_semantic.commit(archive.db,job['params'])
                    else:
                        result=archive.import_requested(job['params']['path'])
                    job['result']=result
                except Exception as exc:
                    job['error']=str(exc)
                finally:
                    job['done'].set()
            def checkpoint():
                if self.stop.is_set(): return
                deferred=[]
                # Finish new turns between backfill files, without letting a
                # global sync or a slow reader become another writer.
                for _ in range(self.jobs.qsize()):
                    if self.stop.is_set(): break
                    try: pending=self.jobs.get_nowait()
                    except queue.Empty: break
                    if pending['op'] in ('root','file','_semantic_profile','_semantic_commit'): quick(pending)
                    else: deferred.append(pending)
                for pending in deferred: self.jobs.put(pending)
            next_sync=0
            while not self.stop.is_set():
                try: job=self.jobs.get(timeout=max(0,min(POLL_SECONDS,next_sync-time.monotonic())))
                except queue.Empty: job=None
                if self.stop.is_set():
                    if job:
                        job['error']='History worker is handing off'; job['done'].set()
                    break
                if job and job['op'] in ('root','file','_semantic_profile','_semantic_commit'):
                    quick(job)
                    if time.monotonic()<next_sync:
                        continue
                    job=None
                self.busy=True
                try:
                    result=archive.sync(checkpoint)
                    self.last_error=None
                    if job: job['result']=result
                except Exception as exc:
                    self.last_error=type(exc).__name__+': '+str(exc)
                    if job: job['error']=self.last_error
                finally:
                    next_sync=time.monotonic()+POLL_SECONDS
                    self.busy=False
                    if job: job['done'].set()
        except Exception as exc:
            self.error=exc; self.ready.set()
        finally:
            if archive: archive.close()

    def synchronize(self,op='sync',params=None):
        if self.stop.is_set(): raise RuntimeError('History worker is handing off')
        job={'op':op,'params':params or {},'done':threading.Event()}
        self.jobs.put(job)
        if not job['done'].wait(120): raise TimeoutError('History backfill is still running; check session-search-status')
        if job.get('error'): raise RuntimeError(job['error'])
        return job['result']

    def dispatch(self,request):
        op=request.get('op'); params=request.get('params') or {}
        if op in ('sync','root','file'): return self.synchronize(op,params)
        if request.get('fresh',False): self.synchronize()
        result=read_operation(self.path,op,params,self.semantic)
        if op=='status':
            result.update(indexing=self.busy,last_error=self.last_error,owner_pid=self.owner_pid)
            if self.semantic_error:
                result['semantic']={'model':'unavailable','indexed_messages':0,'eligible_messages':0,'last_error':self.semantic_error}
        if op in ('search','find') and not self.semantic and params.get('mode','hybrid') in ('hybrid','semantic'):
            result.setdefault('retrieval',{})['semantic_unavailable']=self.semantic_error or 'History embeddings are disabled'
        return result


def private_directory(directory):
    directory=Path(directory).expanduser().absolute()
    if directory.is_symlink() or directory.stat().st_uid!=os.getuid() or directory.stat().st_mode & 0o077:
        raise ValueError('Use a private history directory owned by this user (mode 0700)')
    return directory


def serve(directory,owner_stdin=False):
    stop=threading.Event()
    owner_pid=os.getppid() if owner_stdin else None
    def shutdown(*_): stop.set()
    signal.signal(signal.SIGTERM,shutdown); signal.signal(signal.SIGINT,shutdown)
    if owner_stdin:
        def watch_owner():
            try:
                while os.read(0,4096): pass
            finally:
                stop.set()
        threading.Thread(target=watch_owner,name='history-owner',daemon=True).start()
    directory=Path(directory).expanduser().absolute()
    directory.mkdir(mode=0o700,parents=True,exist_ok=True)
    private_directory(directory)
    for name in ('writer.lock','history.sqlite3','history.sqlite3-shm','history.sqlite3-wal','history.sqlite3-journal'):
        if (directory/name).is_symlink():
            raise ValueError('Refusing to follow a history file symlink')
    with open(directory/'writer.lock','a') as lock:
        try: fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError: raise SystemExit('A history writer is already running')
        if stop.is_set(): return
        endpoint=directory/'history.sock'
        if endpoint.exists() or endpoint.is_symlink():
            if endpoint.is_symlink() or not endpoint.is_socket():
                raise ValueError('Refusing to replace a non-socket history endpoint')
            endpoint.unlink()
        service=Service(directory,stop,owner_pid)
        class Handler(socketserver.StreamRequestHandler):
            def handle(self):
                self.request.settimeout(130)
                try:
                    raw=self.rfile.readline(MAX_REQUEST+1)
                    if not raw: return  # A prospective host probed whether the socket was listening.
                    if len(raw)>MAX_REQUEST: raise ValueError('History request too large')
                    result=service.dispatch(json.loads(raw))
                    reply={'ok':True,'result':result}
                    encoded=json.dumps(reply,ensure_ascii=False).encode()
                    # A broad search may find more rows than fit the tool budget.
                    # Return a bounded shortlist rather than breaking the picker.
                    if isinstance(result,dict) and isinstance(result.get('hits'),list):
                        while len(encoded)>MAX_RESPONSE and len(result['hits'])>1:
                            result['hits'].pop(); result['truncated']=True
                            encoded=json.dumps(reply,ensure_ascii=False).encode()
                    if len(encoded)>MAX_RESPONSE: raise ValueError('Result too large; request fewer rows or shorter text')
                except Exception as exc:
                    encoded=json.dumps({'ok':False,'error':str(exc)}).encode()
                try: self.wfile.write(encoded+b'\n')
                except (BrokenPipeError,ConnectionResetError): pass
        class Server(socketserver.ThreadingUnixStreamServer):
            daemon_threads=True
        server=None
        try:
            if stop.is_set(): return
            server=Server(str(endpoint),Handler)
            os.chmod(endpoint,0o600)
            server.timeout=0.2
            while not stop.is_set(): server.handle_request()
        finally:
            stop.set()
            if server is not None: server.server_close()
            service.thread.join()
            endpoint.unlink(missing_ok=True)


def request(directory,op,params=None,fresh=False,timeout=130):
    endpoint=private_directory(directory)/'history.sock'
    if endpoint.is_symlink() or not endpoint.is_socket() or endpoint.stat().st_uid!=os.getuid():
        raise ValueError('Missing or unsafe history socket')
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as client:
        client.settimeout(timeout); client.connect(str(endpoint))
        client.sendall(json.dumps({'op':op,'params':params or {},'fresh':fresh}).encode()+b'\n')
        with client.makefile('rb') as stream: data=json.loads(stream.readline())
    if not data['ok']: raise RuntimeError(data['error'])
    return data['result']


def setup():
    # Keep this dependency separate from Pi and from unrelated Python tools.
    settings=options()
    embeddings=settings.get('embeddings') is True
    venv=settings.get('venv',str(DEFAULT_HOME/'venv') if embeddings else '')
    if not venv:
        return check()
    if not Path(venv).is_absolute():
        raise ValueError('find-chat.venv must be an absolute path')
    if embeddings:
        history_semantic.Client(settings)  # Validate settings before installing.
    if Path(venv)==DEFAULT_HOME/'venv':
        DEFAULT_HOME.mkdir(mode=0o700,parents=True,exist_ok=True)
        private_directory(DEFAULT_HOME)
    runtime=Path(venv)/'bin/python'
    if Path(venv).is_symlink() or (Path(venv).exists() and any(Path(venv).iterdir()) and not (Path(venv)/'pyvenv.cfg').is_file()):
        raise ValueError('Use a dedicated Python virtual environment for find-chat')
    if not runtime.exists():
        subprocess.run(['uv','venv','--allow-existing','--python',sys.executable,str(runtime.parent.parent)],check=True)
    if embeddings:
        subprocess.run(['uv','pip','install','--python',str(runtime),'--only-binary=:all:',
                        '-r',str(Path(__file__).with_name('requirements.txt'))],check=True)
    subprocess.run([str(runtime),str(Path(__file__).resolve()),'check'],check=True)


def check():
    settings=options()
    with contextlib.closing(sqlite3.connect(':memory:')) as db:
        db.execute('CREATE VIRTUAL TABLE capability USING fts5(text)')
        if settings.get('embeddings') is True:
            history_semantic.Client(settings)
            if not history_semantic.load_vector_functions(db):
                raise RuntimeError('History embeddings require sqlite-vec and SQLite extension loading')
    print(json.dumps({'python':sys.executable}))


def main():
    if sys.version_info < (3,11):
        raise SystemExit('History requires Python 3.11 or newer')
    os.umask(0o077)
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--home',default=str(DEFAULT_HOME))
    parser.add_argument('--owner-stdin',action='store_true',help=argparse.SUPPRESS)
    parser.add_argument('action',choices=['serve','setup','check','status','sync','query','schema'])
    parser.add_argument('value',nargs='?')
    args=parser.parse_args()
    if args.action=='serve': serve(args.home,args.owner_stdin)
    elif args.action=='setup': setup()
    elif args.action=='check': check()
    else: print(json.dumps(request(args.home,args.action,{'sql':args.value} if args.action=='query' else {}),ensure_ascii=False,indent=2))


if __name__=='__main__': main()
