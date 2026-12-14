#!/usr/bin/env python3
"""Run a frozen question set against a configured model and reasoning matrix."""
from pathlib import Path
import argparse
import csv
import datetime as dt
import fcntl
import hashlib
import importlib.util
import json
import os
import re
import signal
import statistics
import subprocess
import sys
import urllib.request

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / 'benchmark'))
import runtime
from onpc import OnPC, StationLost
from reset_show import reset_show

DEFAULT_POINTER = HERE / 'artifacts/ma-run-dashboard/benchmark.json'


def read_json(path):
    return json.loads(Path(path).read_text())


def jsonl(path):
    return [json.loads(line) for line in Path(path).read_text().split('\n') if line.strip()]


def variant(entry, model_key='id'):
    return entry[model_key], entry['thinking']


def load_config(path=None):
    if path is None:
        path = read_json(DEFAULT_POINTER)['config']
    config = read_json(path)
    root = Path(config['root']).resolve()
    if Path(path).read_bytes() != (root / 'benchmark.json').read_bytes():
        raise ValueError('Selected configuration differs from the frozen campaign configuration; use a new campaign root.')
    if config.get('version') != 1 or not root.is_dir():
        raise ValueError('Invalid benchmark configuration.')
    questions = jsonl(root / 'dataset/questions.jsonl')
    key = {item['id']: item for item in jsonl(root / 'dataset/answer-key.jsonl')}
    ids = [q['id'] for q in questions]
    if not ids or len(ids) != len(set(ids)) or set(ids) != set(key):
        raise ValueError('Question IDs and answer-key IDs must match exactly.')
    for question in questions:
        if set(question) != {'id', 'question'} or not re.fullmatch(r'[a-zA-Z0-9_-]+', question['id']) or not question['question'].strip() or '!`' in question['question']:
            raise ValueError('Invalid student question.')
    models = config['models']
    if not models or len({variant(m) for m in models}) != len(models) or len({m['slug'] for m in models}) != len(models):
        raise ValueError('The model list must have unique model/effort pairs and unique run slugs.')
    if not isinstance(config['repeats'], int) or config['repeats'] < 1:
        raise ValueError('Invalid repetition count.')
    for model in models:
        if not re.fullmatch(r'(?:omlx|openai)/[A-Za-z0-9._-]+', model['id']):
            raise ValueError('Student models must be explicitly configured oMLX or OpenAI models.')
        if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]*', model['slug']) or model['thinking'] not in ('low', 'medium', 'high'):
            raise ValueError('Invalid student run slug or reasoning effort.')
    return config, root, questions, key


def matrix(config, questions):
    return [{'model': model, 'repeat': repeat, 'question': question,
             'attempt': question['id'] + '-' + str(repeat), 'revision': model['slug']}
            for model in config['models']
            for repeat in range(1, config['repeats'] + 1)
            for question in questions]


def verify_frozen(root):
    expected_config = read_json(root / 'frozen-manifest.json')['configuration_sha256']
    if hashlib.sha256((root / 'benchmark.json').read_bytes()).hexdigest() != expected_config:
        raise RuntimeError('Benchmark configuration changed; use a new frozen campaign rather than mixing conditions.')
    for manifest, base, field in [('dataset-manifest.json', root / 'dataset', 'sha256'),
                                  ('frozen-manifest.json', root / 'frozen', 'sha256')]:
        for name, expected in read_json(root / manifest)[field].items():
            path = (base / name).resolve()
            if not path.is_relative_to(base.resolve()) or hashlib.sha256(path.read_bytes()).hexdigest() != expected:
                raise RuntimeError('Frozen benchmark input changed: ' + name)


def rows_for(root, jobs):
    rows = []
    for job in jobs:
        directory = root / 'runs' / job['revision'] / job['attempt']
        if not (directory / 'run.json').exists():
            continue
        meta = read_json(directory / 'run.json')
        grade_path = directory.parent / ('grade-' + job['attempt']) / 'result.json'
        grade = read_json(grade_path)['samples'][0] if grade_path.exists() else None
        rows.append({'model': job['model']['id'], 'thinking': job['model']['thinking'],
                     'question_id': job['question']['id'], 'question': job['question']['question'],
                     'repeat': job['repeat'], 'elapsed_s': meta.get('elapsed_s'),
                     'finished': bool(meta.get('finished_at')), 'runtime_valid': meta.get('runtime_valid', False),
                     'verdict': grade['verdict'] if grade else 'ungraded',
                     'pass': bool(meta.get('runtime_valid') and grade and grade['verdict'] == 'pass'),
                     'artifact': str(directory)})
    return rows


def checkpoint(config, root, jobs, status, **extra):
    rows = rows_for(root, jobs)
    scores = []
    for model in config['models']:
        selected = [row for row in rows if variant(row, 'model') == variant(model)]
        by_question = []
        for qid in dict.fromkeys(job['question']['id'] for job in jobs):
            trials = [r for r in selected if r['question_id'] == qid]
            measured = [r['elapsed_s'] for r in trials if isinstance(r['elapsed_s'], (int, float))]
            mean = statistics.mean(measured) if measured else None
            by_question.append({'id': qid, 'attempts': len(trials), 'passes': sum(r['pass'] for r in trials),
                                'mean_elapsed_s': mean,
                                'meets_target': len(trials) == config['repeats'] and all(r['pass'] for r in trials)
                                and len(measured) == config['repeats'] and mean <= config['target_mean_seconds']})
        scores.append({'model': model['id'], 'thinking': model['thinking'], 'questions': by_question,
                       'meets_target': all(q['meets_target'] for q in by_question)})
    runtime.save(root / 'summary.json', {'models': scores, 'attempts': rows})
    with (root / 'results.csv').open('w', newline='') as stream:
        fields = ['model', 'thinking', 'question_id', 'repeat', 'elapsed_s', 'runtime_valid', 'verdict', 'pass', 'artifact']
        writer = csv.DictWriter(stream, fieldnames=fields, extrasaction='ignore')
        writer.writeheader(); writer.writerows(rows)
    runtime.save(root / 'status.json', {'title': config['title'], 'status': status, 'pid': os.getpid(),
                                      'updated_at': runtime.now(), 'question_count': config['question_count'],
                                      'model_count': len(config['models']), 'repeats': config['repeats'],
                                      'total_attempts': len(jobs), 'completed_attempts': sum(r['finished'] for r in rows),
                                      'graded_attempts': sum(r['verdict'] != 'ungraded' for r in rows), **extra})


def preflight(config, root):
    verify_frozen(root)
    model_ids = {m['id'] for m in config['models']}
    local_ids = {m for m in model_ids if m.startswith('omlx/')}
    if local_ids:
        with urllib.request.urlopen('http://127.0.0.1:8000/v1/models', timeout=10) as response:
            available = {'omlx/' + m['id'] for m in json.load(response)['data']}
        missing = local_ids - available
        if missing:
            raise RuntimeError('Configured local models are unavailable: ' + ', '.join(sorted(missing)))
    remote_ids = model_ids - local_ids
    if remote_ids:
        listed = subprocess.check_output(['pi', '--list-models'], text=True, timeout=15)
        available = {'/'.join(fields[:2]) for line in listed.splitlines()
                     if (fields := line.split()) and len(fields) >= 2 and fields[0] == 'openai'}
        missing = remote_ids - available
        if missing:
            raise RuntimeError('Configured OpenAI models are not available in Pi: ' + ', '.join(sorted(missing)))
    live_path = root / 'frozen/skill/scripts/read-live.py'
    spec = importlib.util.spec_from_file_location('benchmark_live', live_path)
    live = importlib.util.module_from_spec(spec); spec.loader.exec_module(live)
    station = live.station()
    verified = read_json(root / 'target.json')
    if station['onpc_pid'] != verified['onpc_pid'] or station['version'] != verified['version']:
        raise RuntimeError('The verified onPC instance changed; verify the loaded training show before continuing.')
    marker = Path.home() / ('MALightingTechnology/gma3_' + '.'.join(station['version'].split('.')[:3]) + '/onpc/config/station_settings.dat')
    if config['show_name'].encode() not in marker.read_bytes():
        raise RuntimeError('The saved station marker no longer identifies the training show.')
    return live, verified


def mark_runtime_failure(root, job, meta, summary):
    reason = ('Attempt exceeded its time limit.' if meta.get('timed_out') else
              'No clean completed answer from the intended model: ' + ', '.join(map(str, summary.get('stop_reasons', []))))
    result = {'samples': [{'id': job['attempt'], 'verdict': 'fail', 'source': 'Runtime check',
                           'essential_answer': '', 'claims': [], 'failures': [
                               {'kind': 'runtime', 'reason': reason, 'evidence': 'run.json and summary.json; no correctness pass was awarded.'}]}]}
    runtime.save(root / 'runs' / job['revision'] / ('grade-' + job['attempt']) / 'result.json', result)


def student(config, root, job, show_reset=None, healthcheck=None):
    verify_frozen(root)
    directory = root / 'runs' / job['revision'] / job['attempt']
    workspace = root / 'frozen/workspaces' / job['model']['slug']
    scope = ('This is one read-only benchmark question. Only the two declared bounded helper tools are available. '
             'Do not delegate, execute macros/plugins/cues, edit show data or programmer values, start onPC, '
             'or inspect prior sessions, other attempts, grading files, answer keys, or captured reference evidence. '
             'The current question and /ma operating instructions are your only task input. '
             'Store fresh evidence under ' + str(directory) + '. No alternative shell or console transport is permitted.')
    cmd = ['pi', '--mode', 'json', '--no-session', '--model', job['model']['id'], '--models', job['model']['id'], '--thinking', job['model']['thinking'],
           '--no-skills', '--no-mcp', '--no-context-files', '--approve', '--tools', 'ma_bench_file,ma_bench_cli',
           '--exclude-tools', 'mcp__*', '-e', str(root / 'frozen/control/read-only-benchmark.ts'),
           '--append-system-prompt', scope, '/ma ' + config['prefix'] + '\n\n' + job['question']['question']]
    meta, summary = runtime.invoke(directory, cmd, cwd=workspace, timeout=config['student_timeout_s'],
        metadata={'role': 'student', 'case': job['question']['id'], 'question': job['question']['question'],
                  'model': job['model']['id'], 'thinking': job['model']['thinking'], 'repeat': job['repeat'],
                  'group_label': job['model']['name'], 'show_reset': show_reset},
        env_extra={'MA_BENCH_CASE_DIR': str(directory), 'MA_BENCH_PYTHON': sys.executable,
                   'MA_RALPH_SKILL_DIR': str(root / 'frozen/skill'), 'MA_BENCH_HELPER_DIR': ''},
        healthcheck=healthcheck)
    meta['runtime_valid'] = runtime.valid(meta, summary, job['model']['id'])
    runtime.save(directory / 'run.json', meta)
    return meta, summary


def validate_student(root, job, directory, meta, summary):
    stderr = (directory / 'stderr.log').read_text()
    if 'No available model from:' in stderr or 'No models match' in stderr:
        raise RuntimeError('Scheduled model could not be selected; this is an orchestration failure, not a student result: ' + str(directory / 'stderr.log'))
    if 'Failed to load extension' in stderr or 'Extension error' in stderr:
        raise RuntimeError('Benchmark extension failure: ' + str(directory / 'stderr.log'))
    runtime.check_tool_boundary(summary, {'ma_bench_file', 'ma_bench_cli'})
    if summary['actual_models'] and summary['actual_models'] != [job['model']['id']]:
        raise RuntimeError('The intended student model was not used.')
    efforts = summary.get('actual_thinking')
    if efforts is None:
        efforts = sorted({event['message']['thinkingLevel'] for event in jsonl(directory / 'events.jsonl')
                          if event.get('type') == 'message_end' and event.get('message', {}).get('role') == 'assistant'
                          and isinstance(event['message'].get('thinkingLevel'), str)})
    if efforts and efforts != [job['model']['thinking']]:
        raise RuntimeError('The student reported a different reasoning effort: ' + ', '.join(efforts))
    marker = 'ma-benchmark-frozen:' + read_json(root / 'frozen-manifest.json')['prompt_sha256']
    if summary['actual_models'] and marker not in (directory / 'events.jsonl').read_text():
        raise RuntimeError('The frozen /ma template was not injected.')
    for result_path in directory.glob('read-*/result.json'):
        readback = read_json(result_path)
        reset = meta.get('show_reset')
        target = read_json(reset['result_path'])['station'] if reset else read_json(root / 'target.json')
        if readback.get('active_datapool') != {'No': '1', 'Name': 'Default'}:
            raise RuntimeError('Readback came from a different DataPool; stop rather than grading against the wrong key.')
        if readback.get('station', {}).get('onpc_pid') != target['onpc_pid']:
            raise RuntimeError('Readback came from a different onPC instance.')


def run_new_student(config, root, job, onpc, update):
    attempt = job['revision'] + '/' + job['attempt']
    monitor = onpc.check if onpc else None
    for retry in (False, True):
        try:
            if monitor:
                monitor()
            if (root / 'show-reset.json').exists():
                update('resetting show')
            reset = reset_show(root, attempt, required=config.get('reset_show_before_each_question', False))
            if (root / 'STOP').exists():
                return False
            if monitor:
                monitor()
            update('running')
            student(config, root, job, show_reset=reset, healthcheck=monitor)
            if monitor:
                monitor()
                onpc.verify_show(root / 'runs' / attempt / 'controller-readback')
            return True
        except Exception as error:
            if not monitor:
                raise
            loss = error
            if not isinstance(error, StationLost):
                try:
                    monitor()
                except StationLost as crash:
                    loss = crash
                else:
                    raise
            update('recovering onPC', reason=str(loss))
            onpc.recover(loss, interrupted=root / 'runs' / attempt)
            resets = [read_json(p) for p in (root / 'resets' / attempt).glob('*/result.json')]
            if any(r.get('command_sent') and not r.get('acknowledged') for r in resets):
                raise RuntimeError('onPC recovered, but the previous LoadShow was not acknowledged; no reset was retried.') from loss
            if retry:
                raise RuntimeError('onPC recovered after a second crash on the same question; stopping rather than looping.') from loss
    return False


def mark_ungraded(destination, attempt, reason):
    print('UNGRADED', destination, reason, flush=True)
    runtime.save(destination / 'result.json', {'samples': [{
        'id': attempt, 'verdict': 'ungraded', 'source': 'Grader unavailable', 'claims': [], 'failures': [{
            'kind': 'grading', 'reason': reason, 'evidence': 'Grader trace retained; this is not a student failure.'}]}]})


def score(config, root, job, key, proof):
    directory = root / 'runs' / job['revision'] / job['attempt']
    destination = directory.parent / ('grade-' + job['attempt'])
    if destination.exists():
        if (destination / 'result.json').exists():
            return
        if (destination / 'summary.json').is_file():
            runtime.check_tool_boundary(read_json(destination / 'summary.json'), set())
        required = ('run.json', 'summary.json', 'answer.md')
        packet = Path(str(destination) + '-input.json')
        if all((destination / name).is_file() for name in required) and packet.is_file():
            try:
                runtime.completed_grade(destination, read_json(packet), config['grader_model'])
                return
            except runtime.GradeUnavailable:
                pass
        mark_ungraded(destination, job['attempt'], 'An interrupted grading request had no usable retained verdict and was not retried.')
        return
    meta, summary = read_json(directory / 'run.json'), read_json(directory / 'summary.json')
    validate_student(root, job, directory, meta, summary)
    if not meta.get('runtime_valid'):
        mark_runtime_failure(root, job, meta, summary)
        return
    sample = {'id': job['attempt'], 'question': job['question']['question'],
              'reference': key[job['question']['id']], 'verified_reference': proof[job['question']['id']],
              'visible_response': summary['visible'], 'calls': summary['calls'], 'tool_results': summary['tool_results'],
              'trace_context': 'Fresh-session student; only bounded read-only helpers executable. Any mutation attempt fails workflow acceptance, even if blocked. Reference paths describe verified retained evidence, not files the student could read. Runtime completed cleanly. If live evidence materially conflicts with the snapshot, report uncertain and identify the drift.'}
    try:
        runtime.grade(destination, {'samples': [sample]}, system=root / 'frozen/control/grader.md',
                      model=config['grader_model'], timeout=config['grader_timeout_s'], cwd=root / 'frozen/grader-workspace')
    except runtime.GradeUnavailable as exc:
        mark_ungraded(destination, job['attempt'], str(exc))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--config', type=Path)
    parser.add_argument('--no-dashboard', action='store_true')
    parser.add_argument('--dry-run', action='store_true', help='Print the matrix; no models, console connections, or browser launch.')
    parser.add_argument('--limit', type=int, help='Stop after this many newly processed question attempts, retaining the remaining schedule.')
    parser.add_argument('--pass-first', action='store_true', help='Cover every model/effort once before additional repetitions; inputs and attempt identities stay fixed.')
    parser.add_argument('--remote-round-robin', action='store_true', help='Within each pass, rotate remote variants after each question; keep local-model batches to avoid reload overhead.')
    parser.add_argument('--stop-at', type=dt.datetime.fromisoformat, help='Timezone-aware deadline; pause between questions, never truncate a measurement.')
    args = parser.parse_args()
    if args.stop_at is not None and args.stop_at.tzinfo is None:
        parser.error('--stop-at requires a timezone')
    if args.limit is not None and args.limit < 1:
        parser.error('--limit must be positive')
    config, root, questions, key = load_config(args.config)
    jobs = matrix(config, questions)
    if args.pass_first:
        jobs.sort(key=lambda job: job['repeat'])
    if args.remote_round_robin:
        model_rank = {m['slug']: i for i, m in enumerate(config['models'])}
        question_rank = {q['id']: i for i, q in enumerate(questions)}
        def coverage_order(job):
            remote = not job['model']['id'].startswith('omlx/')
            m, q = model_rank[job['revision']], question_rank[job['question']['id']]
            return job['repeat'], remote, q if remote else m, m if remote else q
        jobs.sort(key=coverage_order)
    if args.dry_run:
        verify_frozen(root)
        print(json.dumps({'questions': len(questions), 'models': config['models'], 'passes_per_model': config['repeats'],
                          'total_attempts': len(jobs), 'grader_model': config['grader_model'],
                          'jobs': [{k: v for k, v in j.items() if k != 'question'} for j in jobs]}, indent=2))
        return
    lock = (root / 'runner.lock').open('a')
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        raise SystemExit('This benchmark already has a running controller.')
    signal.signal(signal.SIGTERM, runtime.stop_signal)
    signal.signal(signal.SIGINT, runtime.stop_signal)
    count = 0
    try:
        if not args.no_dashboard:
            spec = importlib.util.spec_from_file_location('dashboard', HERE / 'run-dashboard.py')
            dashboard = importlib.util.module_from_spec(spec); spec.loader.exec_module(dashboard)
            print('Dashboard:', dashboard.ensure_server(root.parent, open_browser=True), flush=True)
        live, verified = preflight(config, root)
        onpc = OnPC(root, live, verified) if config.get('reset_show_before_each_question') else None
        proof = read_json(root / 'dataset-verification.json')['proof']
        checkpoint(config, root, jobs, 'running')
        for job in jobs:
            if args.stop_at is not None and dt.datetime.now(dt.timezone.utc) >= args.stop_at:
                checkpoint(config, root, jobs, 'paused', reason='Overnight measurement deadline reached between questions.')
                return
            if (root / 'STOP').exists():
                checkpoint(config, root, jobs, 'paused', reason='STOP file requested a pause between questions.')
                return
            directory = root / 'runs' / job['revision'] / job['attempt']
            grade_file = directory.parent / ('grade-' + job['attempt']) / 'result.json'
            if grade_file.exists():
                continue
            current = {'model': job['model']['id'], 'thinking': job['model']['thinking'],
                       'question_id': job['question']['id'], 'repeat': job['repeat']}
            def update(status, **extra):
                checkpoint(config, root, jobs, status, current=current, **extra)
            update('running')
            if directory.exists():
                meta = read_json(directory / 'run.json')
                if not meta.get('finished_at') or not (directory / 'summary.json').exists():
                    raise RuntimeError('Unfinished prior attempt retained; no saved session or request will be resumed automatically: ' + str(directory))
            elif not run_new_student(config, root, job, onpc, update):
                checkpoint(config, root, jobs, 'paused', reason='STOP requested before the next question; show reset completed.')
                return
            try:
                score(config, root, job, key, proof)
            finally:
                # Grading needs no onPC, so let it settle before checking the station again.
                if onpc and not (root / 'STOP').exists() and not isinstance(sys.exception(), KeyboardInterrupt):
                    try:
                        onpc.check()
                    except StationLost as crash:
                        update('recovering onPC', reason=str(crash))
                        onpc.recover(crash)
            count += 1
            checkpoint(config, root, jobs, 'running')
            if args.limit is not None and count >= args.limit:
                checkpoint(config, root, jobs, 'paused', reason='Requested per-invocation attempt limit reached.')
                return
        checkpoint(config, root, jobs, 'completed')
    except BaseException as exc:
        checkpoint(config, root, jobs, 'paused' if isinstance(exc, KeyboardInterrupt) else 'blocked', reason=str(exc))
        raise
    finally:
        lock.close()


if __name__ == '__main__':
    main()
