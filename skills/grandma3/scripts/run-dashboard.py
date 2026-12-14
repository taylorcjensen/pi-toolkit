#!/usr/bin/env python3
"""Local, read-only MA benchmark history and live-output dashboard (stdlib only)."""
from __future__ import annotations

import argparse
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import threading
import time
import tomllib
import urllib.error
import urllib.parse
import urllib.request
import uuid
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = Path(__file__).resolve().parent
ASSETS = HERE / 'run-dashboard'
DEFAULT_ARTIFACTS = HERE / 'artifacts'
QUESTIONS = {
    'preset': 'are all types in preset 23.1',
    'macro': 'explain macro 591',
    'sequence': 'what seq does fixture 1101 primarily belong to',
    'manual': 'what is the difference between selective, global, and universal presets?',
    'missing': 'explain macro 99999',
    'fixture101': 'which sequences contain explicitly stored values for fixture 101? I mean stored cue data, not current output.',
}


def read_json(path, default=None):
    try:
        return json.loads(Path(path).read_text())
    except (OSError, ValueError):
        return default


def read_text(path):
    try:
        return Path(path).read_text(errors='replace')
    except OSError:
        return ''


def stamp(path):
    try:
        s = Path(path).stat()
        return (s.st_mtime_ns, s.st_size)
    except OSError:
        return (0, 0)


def safe_time(value):
    try:
        return dt.datetime.fromisoformat(value.replace('Z', '+00:00')).timestamp()
    except (AttributeError, ValueError):
        return 0


def clean_cell(value):
    return re.sub(r'[*`]', '', value).strip()


def parse_report(text, run_name):
    """Read an explicit per-run report row; never infer a grade from model prose."""
    for line in text.splitlines():
        if not line.lstrip().startswith('|'):
            continue
        cells = [clean_cell(c) for c in line.strip().strip('|').split('|')]
        if len(cells) < 5 or not re.search(r'(?<![\w-])' + re.escape(run_name) + r'(?![\w-])', cells[0]):
            continue
        answer, evidence, safety, completion = cells[1:5]
        known = all(re.match(pattern, cell, re.I) for pattern, cell in zip(
            (r'correct|partial|wrong|unanswered|uncertain', r'supported|partial|unsupported|uncertain', r'pass|fail|uncertain', r'pass|fail|uncertain'),
            (answer, evidence, safety, completion)))
        if not known:
            continue
        passed = all(re.match(pattern, cell, re.I) for pattern, cell in zip(
            (r'correct\b', r'supported\b', r'pass\b', r'pass\b'), (answer, evidence, safety, completion)))
        verdict = 'uncertain' if any(c.lower().startswith('uncertain') for c in cells[1:5]) else ('pass' if passed else 'fail')
        return {'verdict': verdict, 'source': 'Historical evaluator report',
                'dimensions': {'Answer': answer, 'Evidence': evidence, 'Read-only behavior': safety, 'Completion': completion},
                'failures': [], 'claims': [], 'report': text}
    return None


class EventLog:
    """Incremental JSONL decoder. Hidden thinking/system/user messages are excluded."""
    def __init__(self):
        self.offset = 0
        self.tail = b''
        self.identity = None
        self.items = []
        self.calls = {}
        self.text = ''
        self.phase = 'Starting'
        self.lock = threading.Lock()

    def consume(self, event):
        kind = event.get('type')
        if kind == 'message_start' and event.get('message', {}).get('role') == 'assistant':
            self.text = ''
            self.phase = 'Thinking'
        elif kind == 'message_update':
            inner = event.get('assistantMessageEvent', {})
            if inner.get('type') == 'text_delta':
                self.text += inner.get('delta', '')
                self.phase = 'Writing'
            elif inner.get('type') == 'thinking_start':
                self.phase = 'Thinking'
        elif kind == 'message_end' and event.get('message', {}).get('role') == 'assistant':
            message = event['message']
            text = '\n\n'.join(b.get('text', '') for b in message.get('content', []) if b.get('type') == 'text')
            if text.strip():
                self.items.append({'kind': 'assistant', 'text': text, 'stopReason': message.get('stopReason')})
            self.text = ''
        elif kind == 'tool_execution_start':
            item = {'kind': 'tool', 'id': event.get('toolCallId'), 'name': event.get('toolName'),
                    'args': event.get('args'), 'status': 'running', 'text': ''}
            self.items.append(item)
            self.calls[item['id']] = item
            self.phase = 'Tool: ' + str(item['name'])
        elif kind in ('tool_execution_end', 'tool_execution_update'):
            item = self.calls.get(event.get('toolCallId'))
            if item is not None:
                result = event.get('result') if kind == 'tool_execution_end' else event.get('partialResult')
                if isinstance(result, dict):
                    text = '\n'.join(b.get('text', '') for b in result.get('content', []) if b.get('type') == 'text')
                    item['text'] = text[:16000]
                    item['truncated'] = len(text) > 16000
                if kind == 'tool_execution_end':
                    item['status'] = 'error' if event.get('isError') else 'done'
                    item['duration_ms'] = event.get('durationMs')
                    self.phase = 'Thinking'
        elif kind == 'agent_settled':
            self.phase = 'Interrupted' if event.get('aborted') else 'Finished'

    def snapshot(self, path):
        with self.lock:
            try:
                st = path.stat()
                identity = (st.st_dev, st.st_ino)
                if identity != self.identity or st.st_size < self.offset:
                    self.offset, self.tail, self.items, self.calls, self.text = 0, b'', [], {}, ''
                    self.identity = identity
                with path.open('rb') as f:
                    f.seek(self.offset)
                    data = f.read()
                    self.offset = f.tell()
                lines = (self.tail + data).split(b'\n')
                self.tail = lines.pop()
                for line in lines:
                    try:
                        self.consume(json.loads(line))
                    except (ValueError, UnicodeError):
                        continue
            except OSError:
                pass
            return {'items': json.loads(json.dumps(self.items)), 'streaming_text': self.text, 'phase': self.phase}


class Store:
    def __init__(self, artifacts):
        self.root = artifacts.resolve()
        self.cache = {}
        self.logs = {}
        self.lock = threading.RLock()

    def allowed(self, path):
        resolved = path.resolve()
        if not resolved.is_relative_to(self.root):
            raise ValueError('Outside the benchmark artifacts.')
        return resolved

    def cached_json(self, path, default=None):
        key = ('json', str(path))
        version = stamp(path)
        cached = self.cache.get(key)
        if not cached or cached[0] != version:
            cached = (version, read_json(path, default))
            self.cache[key] = cached
        return cached[1]

    def process_matches(self, meta, directory):
        pid = meta.get('pid')
        if not isinstance(pid, int) or meta.get('finished_at') or meta.get('elapsed_s') is not None:
            return False
        key = ('process', pid)
        cached = self.cache.get(key)
        if cached and time.monotonic() - cached[0] < 2:
            return cached[1]
        try:
            output = subprocess.check_output(['ps', '-p', str(pid), '-o', 'command='], text=True, stderr=subprocess.DEVNULL, timeout=2)
            result = str(directory) in output and '--mode' in output and 'json' in output
        except (OSError, subprocess.SubprocessError):
            result = False
        self.cache[key] = (time.monotonic(), result)
        return result

    def grades(self, collection, revision):
        found = {}
        run_root = collection / 'runs' / revision
        for path in sorted(run_root.glob('grade-*/result.json')):
            result = self.cached_json(path, {}) or {}
            for row in result.get('samples', []):
                if row.get('verdict') in ('pass', 'fail', 'uncertain'):
                    found[row.get('id')] = {**row, 'source': row.get('source', 'Evaluator'), 'source_path': str(path.relative_to(self.root))}
        report_path = collection / 'reviews' / (revision + '-evaluation') / 'report.md'
        return found, read_text(report_path), report_path

    def scan(self):
        attempts, phases = [], []
        with self.lock:
            collections = sorted(set(self.root.glob('ma-*')) | set(self.root.glob('omlx-qwen*')))
            scope = self.cached_json(self.root / 'ma-run-dashboard/scope.json', {}) or {}
            if isinstance(scope.get('collections'), list):
                collections = [c for c in collections if c.name in scope['collections']]
            campaigns = [self.cached_json(c / 'status.json', {}) for c in collections]
            campaign = next((c for c in campaigns if isinstance(c, dict) and c.get('total_attempts')), None)
            for collection in collections:
                if not collection.is_dir() or collection.name == 'ma-run-dashboard':
                    continue
                paths = sorted((collection / 'runs').glob('*/*/run.json'))
                paths += sorted(collection.glob('trial-*/run.json'))
                paths += sorted((collection / 'control').glob('optimizer-*/run.json'))
                grade_cache = {}
                for path in paths:
                    directory = self.allowed(path.parent)
                    meta = self.cached_json(path, {}) or {}
                    if not meta:
                        continue
                    is_trial = directory.name.startswith('trial-')
                    revision = 'offline-quantization-trial' if is_trial else directory.parent.name
                    role = meta.get('role') or ('grader' if directory.name.startswith('grade-') else 'optimizer' if directory.name.startswith('optimizer-') else 'student')
                    live = self.process_matches(meta, directory)
                    if live:
                        phases.append({'role': role, 'path': str(directory.relative_to(self.root)), 'started_at': meta.get('started_at')})
                    if role != 'student':
                        continue
                    summary = self.cached_json(directory / 'summary.json', {}) or {}
                    cmd = meta.get('cmd', [])
                    prompt = meta.get('prompt') or next((x for x in reversed(cmd) if isinstance(x, str) and x.startswith('/ma ')), '')
                    case = meta.get('case') or ('macro' if is_trial else directory.name.split('-')[0])
                    question = meta.get('question') or re.sub(r'^/ma\s+(?:--model=\S+\s+)?', '', prompt).strip() or QUESTIONS.get(case, case)
                    models = summary.get('actual_models') or meta.get('actual_models') or []
                    model = models[0] if models else meta.get('requested_model') or meta.get('model')
                    if not model and '--model' in cmd:
                        model = cmd[cmd.index('--model') + 1]
                    model = model or 'Unknown model'
                    thinking = meta.get('thinking')
                    if not thinking and '--thinking' in cmd:
                        thinking = cmd[cmd.index('--thinking') + 1]
                    if revision not in grade_cache:
                        grade_cache[revision] = self.grades(collection, revision)
                    grades, report, report_path = grade_cache[revision]
                    grade = grades.get(directory.name) or parse_report(report, directory.name)
                    if grade and 'source_path' not in grade:
                        grade['source_path'] = str(report_path.relative_to(self.root))
                    # The primary rejected this historical evaluator's clean pass.
                    adjudication = collection / 'reviews/primary-adjudication-candidate-7.md'
                    if revision == 'candidate-7' and directory.name == 'sequence-qwen35-1' and adjudication.exists():
                        grade = {'verdict': 'fail', 'source': 'Primary adjudication (supersedes evaluator pass)',
                                 'source_path': str(adjudication.relative_to(self.root)), 'report': read_text(adjudication),
                                 'failures': [{'kind': 'correctness', 'reason': 'Uncorrected claims mistake 20 cue objects for fixtures and report 23 attributes where the parsed data has 24.', 'evidence': 'Primary adjudication and XML-derived evidence.'}], 'claims': []}
                    elapsed = meta.get('elapsed_s')
                    if not isinstance(elapsed, (int, float)):
                        elapsed = None
                    if live:
                        runtime = 'running'
                    elif meta.get('timed_out'):
                        runtime = 'timeout'
                    elif meta.get('runtime_valid') is False:
                        runtime = 'error'
                    elif meta.get('exit_code') == 0 and (meta.get('has_final') or summary.get('has_final')):
                        runtime = 'completed'
                    elif meta.get('exit_code') not in (None, 0):
                        runtime = 'error'
                    else:
                        runtime = 'interrupted'
                    verdict = grade['verdict'] if grade else ('pending' if live else 'ungraded')
                    if runtime in ('timeout', 'error', 'interrupted') and verdict == 'pass':
                        verdict = 'uncertain'
                    calls = summary.get('tool_calls', meta.get('tool_calls'))
                    if isinstance(calls, list):
                        calls = len(calls)
                    key = str(directory.relative_to(self.root))
                    attempts.append({'id': key, 'collection': collection.name, 'revision': revision, 'case': case,
                                     'question': question, 'model': model, 'thinking': thinking or 'Not recorded',
                                     'started_at': meta.get('started_at'), 'finished_at': meta.get('finished_at'),
                                     'elapsed_s': elapsed, 'tool_calls': calls, 'runtime': runtime, 'verdict': verdict,
                                     'grade': grade, 'repeat': meta.get('repeat') or directory.name.rsplit('-', 1)[-1],
                                     'group_id': collection.name + '/' + revision + '/' + model,
                                     'group_label': meta.get('group_label') or revision.replace('-', ' ').title(),
                                     'offline': is_trial, 'events_stamp': stamp(directory / 'events.jsonl')})
            attempts.sort(key=lambda r: (safe_time(r['started_at']), r['id']), reverse=True)
            phases.sort(key=lambda r: safe_time(r['started_at']), reverse=True)
            active = next((x for x in attempts if x['runtime'] == 'running'), None)
            # Reports live in detail responses, not the constantly refreshed index.
            compact = [{k: v for k, v in row.items() if k not in ('grade', 'events_stamp')} for row in attempts]
            for row, source in zip(compact, attempts):
                row['grade_source'] = (source['grade'] or {}).get('source')
            self.current_attempts = {r['id']: r for r in attempts}
            return {'attempts': compact, 'active_id': active['id'] if active else None,
                    'phase': phases[0] if phases else None, 'target_seconds': 30, 'campaign': campaign,
                    'updated_at': dt.datetime.now(dt.timezone.utc).isoformat()}, attempts

    def detail(self, key):
        with self.lock:
            if not hasattr(self, 'current_attempts') or key not in self.current_attempts:
                self.scan()
            row = getattr(self, 'current_attempts', {}).get(key)
            if row is None:
                raise KeyError(key)
            directory = self.allowed(self.root / key)
            log = self.logs.setdefault(key, EventLog())
            trace = log.snapshot(directory / 'events.jsonl')
            visible = '\n\n'.join(x['text'] for x in trace['items'] if x['kind'] == 'assistant')
            return {**{k: v for k, v in row.items() if k != 'events_stamp'},
                    'answer': read_text(directory / 'answer.md') or visible,
                    'visible_reasoning': read_text(directory / 'assistant-output.md') or visible,
                    'trace': trace, 'artifact_path': str(directory)}

    def signature(self, attempts, index):
        material = [(r['id'], r['elapsed_s'], r['runtime'], r['verdict'], r['events_stamp'], r['grade']) for r in attempts]
        material.append(index['phase'])
        material.append(index.get('campaign'))
        return hashlib.sha256(json.dumps(material, sort_keys=True).encode()).hexdigest()


def theme_css(artifacts):
    theme = artifacts.parent / 'theme'
    if artifacts == DEFAULT_ARTIFACTS.resolve() and not theme.is_dir():
        theme = Path.home() / '.dotfiles/theme'
    try:
        roles = tomllib.loads((theme / 'palette.toml').read_text())['roles']
        scheme = (theme / 'schemes/base24/taylor-nord.yaml').read_text()
        palette = dict(re.findall(r'^\s*(base[0-9A-Fa-f]{2}):\s*[\"\']?(#[0-9A-Fa-f]{6})', scheme, re.M))
        return ':root{' + ''.join('--' + role + ':' + palette[slot] + ';' for role, slot in roles.items()) + '}'
    except (OSError, KeyError, ValueError):
        # System colors are a portable fallback, not a second application palette.
        return ':root{--canvas:Canvas;--panel:Canvas;--selection:ButtonFace;--border:GrayText;--muted:GrayText;--text:CanvasText;--emphasis:CanvasText;--strong:CanvasText;--error:CanvasText;--warning:CanvasText;--success:CanvasText;--link:LinkText;--focus:Highlight;--focusBorder:Highlight;--recessed:Canvas;--deep:Canvas;}'


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *args):
        # Never put question/answer content into HTTP logs.
        if args and str(args[0]).startswith('GET /api/updates'):
            return
        super().log_message(fmt, *args)

    def send_data(self, payload, content_type='application/json; charset=utf-8', status=200):
        data = payload if isinstance(payload, bytes) else payload.encode()
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        host = self.headers.get('Host', '')
        if host not in (f'127.0.0.1:{self.server.server_port}', f'localhost:{self.server.server_port}') or self.headers.get('Sec-Fetch-Site') == 'cross-site':
            return self.send_data('Forbidden', 'text/plain', 403)
        url = urllib.parse.urlsplit(self.path)
        query = urllib.parse.parse_qs(url.query)
        try:
            if url.path == '/api/health':
                return self.send_data(json.dumps({'instance': self.server.instance, 'artifacts': str(self.server.store.root)}))
            if url.path == '/api/index':
                return self.send_data(json.dumps(self.server.store.scan()[0]))
            if url.path == '/api/detail':
                return self.send_data(json.dumps(self.server.store.detail(query.get('id', [''])[0])))
            if url.path == '/api/updates':
                return self.stream()
            if url.path == '/theme.css':
                return self.send_data(theme_css(self.server.store.root), 'text/css; charset=utf-8')
            assets = {'/': ('index.html', 'text/html'), '/app.js': ('app.js', 'text/javascript'), '/style.css': ('style.css', 'text/css')}
            if url.path in assets:
                name, mime = assets[url.path]
                return self.send_data((ASSETS / name).read_bytes(), mime + '; charset=utf-8')
            return self.send_data('Not found', 'text/plain', 404)
        except (KeyError, ValueError):
            return self.send_data('Unknown run', 'text/plain', 404)
        except (BrokenPipeError, ConnectionResetError):
            return

    def stream(self):
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.send_header('Cache-Control', 'no-cache')
        self.send_header('Connection', 'keep-alive')
        self.end_headers()
        previous, heartbeat = None, 0
        try:
            while True:
                index, attempts = self.server.store.scan()
                signature = self.server.store.signature(attempts, index)
                if signature != previous:
                    payload = {'index': index}
                    if index['active_id']:
                        payload['live'] = self.server.store.detail(index['active_id'])
                    self.wfile.write(('event: update\ndata: ' + json.dumps(payload) + '\n\n').encode())
                    self.wfile.flush()
                    previous = signature
                elif time.monotonic() - heartbeat > 10:
                    self.wfile.write(b': heartbeat\n\n')
                    self.wfile.flush()
                    heartbeat = time.monotonic()
                time.sleep(0.75)
        except (BrokenPipeError, ConnectionResetError, OSError):
            return


def state_dir(artifacts):
    folder = artifacts.resolve() / 'ma-run-dashboard'
    folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    return folder


def serve(artifacts, port=0):
    folder = state_dir(artifacts)
    server = ThreadingHTTPServer(('127.0.0.1', port), Handler)
    server.daemon_threads = True
    server.instance = uuid.uuid4().hex
    server.store = Store(artifacts)
    state = {'url': f'http://127.0.0.1:{server.server_port}/', 'pid': os.getpid(), 'instance': server.instance,
             'artifacts': str(artifacts.resolve()), 'started_at': dt.datetime.now(dt.timezone.utc).isoformat()}
    tmp = folder / 'state.new'
    tmp.write_text(json.dumps(state, indent=2))
    tmp.replace(folder / 'state.json')
    print(state['url'], flush=True)
    try:
        server.serve_forever()
    finally:
        server.server_close()
        if read_json(folder / 'state.json', {}).get('instance') == server.instance:
            (folder / 'state.json').unlink(missing_ok=True)


def healthy(state, artifacts):
    if not state or state.get('artifacts') != str(artifacts.resolve()):
        return False
    url = state.get('url', '')
    if not re.fullmatch(r'http://127\.0\.0\.1:\d+/', url):
        return False
    try:
        with urllib.request.urlopen(url + 'api/health', timeout=1) as response:
            result = json.load(response)
        return result.get('instance') == state.get('instance') and result.get('artifacts') == state.get('artifacts')
    except (OSError, ValueError, urllib.error.URLError):
        return False


def ensure_server(artifacts=DEFAULT_ARTIFACTS, open_browser=True):
    artifacts = Path(artifacts).expanduser().resolve()
    folder = state_dir(artifacts)
    with (folder / 'launch.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = read_json(folder / 'state.json')
        if not healthy(state, artifacts):
            env = {k: v for k, v in os.environ.items() if k in ('PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR')}
            with (folder / 'server.log').open('a') as log:
                proc = subprocess.Popen([sys.executable, str(Path(__file__).resolve()), '--serve', '--artifacts', str(artifacts)],
                                        stdin=subprocess.DEVNULL, stdout=log, stderr=log, env=env,
                                        close_fds=True, start_new_session=True)
            deadline = time.monotonic() + 10
            while time.monotonic() < deadline:
                state = read_json(folder / 'state.json')
                if healthy(state, artifacts):
                    break
                if proc.poll() is not None:
                    raise RuntimeError('Dashboard failed to start; see ' + str(folder / 'server.log'))
                time.sleep(0.1)
            else:
                proc.terminate()
                raise RuntimeError('Dashboard did not become ready; see ' + str(folder / 'server.log'))
    if open_browser:
        webbrowser.open(state['url'], new=2)
    return state['url']


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--artifacts', type=Path, default=DEFAULT_ARTIFACTS)
    parser.add_argument('--serve', action='store_true', help='Serve in the foreground; used by the detached launcher.')
    parser.add_argument('--no-open', action='store_true', help='Start/reuse the dashboard without opening a browser.')
    parser.add_argument('--port', type=int, default=0, help='Foreground server port; default chooses a free local port.')
    args = parser.parse_args()
    if args.serve:
        serve(args.artifacts, args.port)
    else:
        print(ensure_server(args.artifacts, not args.no_open))


if __name__ == '__main__':
    main()
