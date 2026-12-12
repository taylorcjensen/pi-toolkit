#!/usr/bin/env python3
"""Bounded, local, read-only MA Terminal queries. Never launches onPC or runs stored commands."""
import argparse
import collections
import errno
import json
import os
import pathlib
import pty
import re
import select
import signal
import subprocess
import sys
import time
import uuid
import xml.etree.ElementTree as ET

HERE = pathlib.Path(__file__).resolve().parent
ANSI = re.compile(r'\x1b\[[0-?]*[ -/]*[@-~]')
API_TOPICS = ['keyword_lua', 'lua_objectfree_objectlist', 'lua_object_get', 'lua_objectfree_printf', 'lua_objectfree_datapool']
OBJECT_TOPICS = {'Fixture': ['patch_what_are_fixtures'], 'Preset': ['presets', 'presets_create'],
                 'Macro': ['macros', 'macro_edit'], 'Sequence': ['cue_sequence', 'cue_content_sheet']}
ADDRESS = r'[0-9]+(?:\.[0-9]+)*'
RANGE = ADDRESS + r'(?: +Thru +' + ADDRESS + r')?'
SELECTOR = re.compile(r'(Fixture|Channel|Group|Preset|Sequence|Macro|Plugin|Layout|Appearance) +(?:Thru|' + RANGE + r'(?: +\+ +' + RANGE + r')*)')


def selector(value):
    if not SELECTOR.fullmatch(value):
        raise argparse.ArgumentTypeError('Use a numeric object selector, a numeric range, or Class Thru. Names and command text are not accepted.')
    return ' '.join(value.split())


def property_name(value):
    if not re.fullmatch(r'[A-Za-z][A-Za-z0-9_]{0,127}', value):
        raise argparse.ArgumentTypeError('Use a documented property identifier.')
    return value


def lua_literal(value):
    # The outer MA command uses double quotes; do not depend on nested CLI escaping.
    if any(ord(char) < 32 or ord(char) == 127 or char in "\"'\\" for char in value):
        raise ValueError('This command requires a path/string without quotes, backslashes, or control characters.')
    return "'" + value + "'"


def station():
    output = subprocess.check_output(['ps', '-axo', 'pid=,command='], text=True)
    pattern = re.compile(r'^\s*(\d+) (/Applications/grandMA3 onPC ([0-9.]+)\.app/Contents/MacOS/grandMA3onPC)\s*$')
    matches = [match for line in output.splitlines() if (match := pattern.fullmatch(line))]
    if len(matches) != 1:
        raise ValueError('Expected exactly one running local grandMA3 onPC instance; found ' + str(len(matches)) + '. Nothing was launched.')
    match = matches[0]
    terminal = pathlib.Path('/Applications/grandMA3 Terminal ' + match[3] + '.app/Contents/MacOS/app_terminal')
    if not terminal.is_file():
        raise ValueError('Matching MA Terminal is not installed: ' + str(terminal))
    return {'onpc_pid': int(match[1]), 'version': match[3], 'endpoint': '127.0.0.1', 'terminal': str(terminal)}


class Terminal:
    """Own one fresh PTY child; a missing completion never becomes an empty result."""
    def __init__(self, target, directory):
        self.target, self.directory = target, directory
        self.log = (directory / 'terminal.log').open('ab')
        self.pid = self.fd = None
        self.connected = False
        self.reaped = False

    def start(self):
        pid, fd = pty.fork()
        if pid == 0:
            os.execv(self.target['terminal'], [self.target['terminal']])
        self.pid, self.fd = pid, fd
        self.until(re.compile(r'Unconnected>'), 10)
        self.send('help')
        help_text = self.until(re.compile(r'Unconnected>'), 10)
        if not re.search(r'\bCMDLINE\s+\[ip\]', help_text, re.IGNORECASE):
            raise ValueError('This client does not document the expected CMDLINE [ip] connection form.')
        self.send('cmdline 127.0.0.1')
        self.until(re.compile(r'(?:^|\n)[^\r\n>]+(?:\[[^\r\n\]]*\]|@[^\r\n>]+)>'), 10)
        self.connected = True

    def send(self, command):
        if '\n' in command or '\r' in command or len(command.encode()) > 900:
            raise ValueError('Refusing a multiline or oversized Terminal command.')
        data = (command + '\r').encode('utf-8')
        self.log.write(('\nSENT: ' + command + '\n').encode()); self.log.flush()
        while data:
            written = os.write(self.fd, data)
            data = data[written:]

    def until(self, pattern, timeout=30):
        deadline = time.monotonic() + timeout
        data = bytearray()
        while time.monotonic() < deadline:
            ready, _, _ = select.select([self.fd], [], [], min(0.2, max(0, deadline - time.monotonic())))
            if not ready:
                continue
            try:
                chunk = os.read(self.fd, 65536)
            except OSError as exc:
                if exc.errno == errno.EIO:
                    raise RuntimeError('Terminal exited before the expected read completion.') from exc
                raise
            if not chunk:
                raise RuntimeError('Terminal closed before the expected read completion.')
            self.log.write(chunk); self.log.flush(); data.extend(chunk)
            if len(data) > 4_000_000:
                raise RuntimeError('Readback exceeded its bounded size; no partial result is accepted.')
            text = ANSI.sub('', data.decode('utf-8', errors='replace')).replace('\r', '')
            if pattern.search(text):
                return text
        raise TimeoutError('No matching Terminal completion within the bounded wait. See terminal.log; no query was retried.')

    def close(self):
        if self.fd is not None and not self.reaped:
            try:
                self.send('exit')
            except OSError:
                pass
            deadline = time.monotonic() + 3
            while time.monotonic() < deadline:
                waited, status = os.waitpid(self.pid, os.WNOHANG)
                if waited:
                    self.reaped = True
                    break
                ready, _, _ = select.select([self.fd], [], [], 0.1)
                if ready:
                    try:
                        chunk = os.read(self.fd, 65536)
                        self.log.write(chunk)
                    except OSError:
                        pass
            if not self.reaped:
                os.kill(self.pid, signal.SIGTERM)
                deadline = time.monotonic() + 2
                while time.monotonic() < deadline:
                    waited, status = os.waitpid(self.pid, os.WNOHANG)
                    if waited:
                        self.reaped = True
                        break
                    time.sleep(0.05)
                if not self.reaped:
                    os.kill(self.pid, signal.SIGKILL)
                    os.waitpid(self.pid, 0)
                    self.reaped = True
            os.close(self.fd)
            self.fd = None
        self.log.close()


def property_command(selected, fields, unique, children_count=False):
    prefix = 'MAREAD_' + uuid.uuid4().hex
    source = lua_literal(str(HERE / 'read-properties.lua'))
    arguments = ','.join(lua_literal(field) for field in fields)
    code = ('local f=assert(loadfile(' + source + '))();f(' + lua_literal(selected) + ',{' + arguments + '},' + lua_literal(prefix) + ',' + str(unique).lower() + ',' + str(children_count).lower() + ')')
    return 'Lua "' + code + '"', prefix


def unhex(value):
    return None if value == '~' else bytes.fromhex(value).decode('utf-8')


def parse_properties(text, prefix, fields):
    messages = re.findall(re.escape(prefix) + r' ([^\n]*)', text)
    rows, active, pool, counts = [], None, None, None
    for message in messages:
        if message.startswith('ERROR '):
            raise RuntimeError(unhex(message[6:]))
        if message.startswith('POOL '):
            values = message[5:].split(':')
            if len(values) != 2 or pool is not None:
                raise ValueError('Malformed or repeated DataPool frame.')
            pool = dict(zip(['No', 'Name'], map(unhex, values)))
        elif match := re.fullmatch(r'ROW (\d+) (\d+)(?: (\d+))?', message):
            if active is not None or int(match[1]) != len(rows) + 1:
                raise ValueError('Missing or reordered property row.')
            active = {'number': int(match[1]), 'length': int(match[2]), 'child_count': int(match[3]) if match[3] is not None else None, 'text': ''}
        elif match := re.fullmatch(r'CHUNK (\d+) (\d+) ([0-9a-f:~]+)', message):
            if active is None or int(match[1]) != active['number'] or int(match[2]) != len(active['text']) + 1:
                raise ValueError('Missing or reordered property chunk.')
            active['text'] += match[3]
        elif match := re.fullmatch(r'ENDROW (\d+)', message):
            if active is None or int(match[1]) != active['number'] or len(active['text']) != active['length']:
                raise ValueError('Incomplete property row.')
            values = active['text'].split(':')
            if len(values) != 2 * len(fields):
                raise ValueError('Property field count did not match the query.')
            row = {field: {'raw': unhex(values[2 * index]), 'display': unhex(values[2 * index + 1])} for index, field in enumerate(fields)}
            if active['child_count'] is not None:
                row['_child_count'] = active['child_count']
            rows.append(row); active = None
        elif match := re.fullmatch(r'END objects=(\d+) rows=(\d+)', message):
            if counts is not None:
                raise ValueError('Repeated completion frame.')
            counts = (int(match[1]), int(match[2]))
    if counts is None or active is not None or counts[1] != len(rows) or pool is None:
        raise ValueError('Incomplete framed property read; no partial result is accepted.')
    if counts[1] > counts[0]:
        raise ValueError('Emitted rows exceed selected objects.')
    return {'active_datapool': pool, 'selected_object_count': counts[0], 'emitted_row_count': counts[1], 'rows': rows}


def operation_command(action, selected, export_directory='', pool_no=''):
    prefix = 'MAREAD_' + uuid.uuid4().hex
    source = lua_literal(str(HERE / 'read-commands.lua'))
    arguments = ','.join(lua_literal(value) for value in (action, selected, prefix, export_directory, pool_no))
    return 'Lua "local f=assert(loadfile(' + source + '))();f(' + arguments + ')"', prefix


def parse_children(text, expected_count):
    lines = text.splitlines()
    headers = [index for index, line in enumerate(lines) if re.match(r'^\s*LOCK\s+NO\s+NAME\b', line)]
    if len(headers) != 1:
        raise ValueError('Expected one recognizable native child table; raw response is preserved.')
    header_index = headers[0]
    columns = [(match.group(), match.start()) for match in re.finditer(r'\S+', lines[header_index])]
    starts = dict(columns)
    native_rows, identities = [], set()
    for line in lines[header_index + 1:]:
        number = re.fullmatch(r'([0-9]+(?:\.[0-9]+)*)(?:\s*\([0-9]+\))?', line[starts['NO']:starts['NAME']].strip())
        if not number:
            continue
        if number[1] in identities:
            raise ValueError('Repeated child number in native table.')
        identities.add(number[1]); native_rows.append(line)
    if len(native_rows) != expected_count:
        raise ValueError('Native child rows do not match the object API child count; no partial table is accepted.')
    # MA pads formatted text inconsistently after names/ANSI command colors.
    # Preserve the native listing; do not fabricate structured cells from offsets.
    return '\n'.join([lines[header_index]] + native_rows)


def canonical_guid(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError('No GUID was available for export identity validation.')
    normalized = re.sub(r'[\s{}-]', '', value)
    data = bytes.fromhex(normalized)
    if not data:
        raise ValueError('An empty GUID cannot identify an export.')
    return data.hex()


def live_guid_inventory(inventory):
    expected = {}
    for row in inventory['rows']:
        guid = canonical_guid(row['Guid']['display'] or row['Guid']['raw'])
        if guid in expected:
            raise ValueError('Duplicate live GUIDs; the query is not unambiguous.')
        expected[guid] = row
    if len(expected) != inventory['selected_object_count']:
        raise ValueError('Live GUID inventory is incomplete.')
    return expected


def export_files(directory, inventory):
    expected = live_guid_inventory(inventory)
    deadline = time.monotonic() + 10
    last_error = 'Export files have not appeared yet.'
    while time.monotonic() < deadline:
        files = sorted(directory.glob('*.xml'))
        found = []
        try:
            for path in files:
                root = ET.parse(path).getroot()
                if root.tag.rsplit('}', 1)[-1] != 'GMA3':
                    raise ValueError('Not a GMA3 XML export: ' + str(path))
                if len(root) != 1:
                    raise ValueError('Expected exactly one identified object per export file: ' + str(path))
                child = root[0]
                found.append((canonical_guid(child.get('Guid')), path, child))
            if files and collections.Counter(guid for guid, _, _ in found) == collections.Counter(expected.keys()):
                objects = []
                for guid, path, child in found:
                    live = expected[guid]
                    objects.append({'kind': child.tag.rsplit('}', 1)[-1], 'No': live['No']['raw'],
                                    'Name': live['Name']['raw'], 'Guid': child.get('Guid'), 'file': str(path)})
                return {'files': [str(path) for path in files], 'exported_object_count': len(objects),
                        'exported_objects': objects,
                        'inventory_note': 'Every exported object GUID matches the live queried inventory exactly. No/Name above are live getter values; XML may omit a default name or pool slot. No filenames or name-based identities were guessed.'}
            last_error = 'Export GUIDs/counts do not yet match the live queried inventory.'
        except ET.ParseError as exc:
            last_error = 'Export XML was incomplete or invalid: ' + str(exc)
        time.sleep(0.1)
    raise ValueError(last_error + ' No export was retried; inspect the preserved files/log.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument('--live', action='store_true', help='Connect to the verified local onPC for authorized inspection.')
    common.add_argument('--plan', action='store_true', help='Show documentation topics without connecting.')
    common.add_argument('--artifact-dir', type=pathlib.Path, default=pathlib.Path.cwd() / 'artifacts' / 'ma-inspection')
    sub = parser.add_subparsers(dest='action', required=True)
    props = sub.add_parser('properties', parents=[common])
    props.add_argument('selector', type=selector)
    props.add_argument('properties', nargs='+', type=property_name)
    props.add_argument('--unique', action='store_true')
    for name in ('children', 'export'):
        action_parser = sub.add_parser(name, parents=[common])
        action_parser.add_argument('selector', type=selector)
    args = parser.parse_args()
    if args.action == 'children' and not re.fullmatch(r'[A-Za-z]+ +' + ADDRESS, args.selector):
        parser.error('Child inspection requires one explicit numeric object, not a range.')
    fields = args.properties if args.action == 'properties' else (['No', 'Name', 'Guid'] if args.action == 'export' else ['No', 'Name'])
    if len(fields) > 32 or len(set(fields)) != len(fields):
        parser.error('Request at most 32 distinct property names.')
    unique = args.action == 'properties' and args.unique
    command, prefix = property_command(args.selector, fields, unique, args.action == 'children')
    topics = ['onpc_terminal_app'] + API_TOPICS + OBJECT_TOPICS.get(args.selector.split()[0], [])
    if args.action == 'children':
        topics += ['lua_object_count', 'lua_objectfree_cmd', 'keyword_changedestination', 'keyword_list']
    elif args.action == 'export':
        topics += ['lua_object_export']
    plan = {'action': args.action, 'selector': args.selector, 'topics': topics,
            'method': 'Version-matched local Terminal PTY; only bundled property reads, child listing, or XML exports into a new private artifact directory. No stored commands are run.',
            'commands': [command]}
    if args.plan:
        print(json.dumps({key: value for key, value in plan.items() if key != 'commands'}, indent=2)); return 0
    if not args.live:
        parser.error('Use --plan offline or --live for explicitly authorized local inspection.')
    def interrupted(_signum, _frame):
        raise InterruptedError('Inspection interrupted; partial evidence was preserved.')
    signal.signal(signal.SIGTERM, interrupted)
    directory, terminal = None, None
    try:
        if len(command.encode()) > 900:
            raise ValueError('Property query exceeds the command bound; request fewer fields.')
        target = station()
        directory = args.artifact_dir.expanduser().resolve() / ('read-' + uuid.uuid4().hex)
        directory.mkdir(parents=True, mode=0o700)
        (directory / 'plan.json').write_text(json.dumps(plan, indent=2))
        terminal = Terminal(target, directory)
        terminal.start()
        terminal.send(command)
        response = terminal.until(re.compile(re.escape(prefix) + r' (?:END objects=\d+ rows=\d+|ERROR [0-9a-f]+)'))
        inventory = parse_properties(response, prefix, fields)
        if inventory['active_datapool']['No'] is None:
            raise ValueError('No active DataPool could be read; this is not evidence of object absence.')
        result = inventory if args.action == 'properties' else {'active_datapool': inventory['active_datapool'], 'found': bool(inventory['selected_object_count']), 'inventory': inventory['rows']}
        if args.action != 'properties' and inventory['selected_object_count']:
            if inventory['selected_object_count'] > 1000:
                raise ValueError('This action is bounded to 1000 objects; request a smaller range.')
            if args.action == 'children':
                if inventory['selected_object_count'] != 1:
                    raise ValueError('Child inspection did not resolve exactly one object.')
                expected_count = inventory['rows'][0].get('_child_count')
                if expected_count is None or expected_count > 1000:
                    raise ValueError('Unknown or excessive child count; no native List was sent.')
                result['child_count'] = expected_count
                result['native_listing'] = ''
            export_directory = ''
            if args.action == 'export':
                live_guid_inventory(inventory)
                export_path = directory / 'exports'
                export_path.mkdir()
                export_directory = str(export_path)
            if args.action == 'export' or expected_count:
                operation, operation_prefix = operation_command(args.action, args.selector, export_directory, inventory['active_datapool']['No'])
                plan['commands'].append(operation)
                (directory / 'plan.json').write_text(json.dumps(plan, indent=2))
                terminal.send(operation)
                response = terminal.until(re.compile(re.escape(operation_prefix) + r' (?:DONE|ERROR [0-9a-f]+)'))
                error = re.search(re.escape(operation_prefix) + r' ERROR ([0-9a-f]+)', response)
                if error:
                    raise RuntimeError(unhex(error[1]))
                if args.action == 'children':
                    (directory / 'children.txt').write_text(response)
                    result['native_listing'] = parse_children(response, expected_count)
                else:
                    result.update(export_files(pathlib.Path(export_directory), inventory))
        terminal.close(); terminal = None
        result.update({'action': args.action, 'selector': args.selector, 'station': target, 'artifacts': str(directory),
                       'scope': 'Active user context. Pool objects are in the active DataPool, not every DataPool in the show. Fixture-object counts may include organizational parents, not just physical lights. null means that property getter returned nil, not false or an empty object. Child counts do not describe stored phaser/selection data.'})
        (directory / 'result.json').write_text(json.dumps(result, ensure_ascii=False, indent=2))
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    except (OSError, ValueError, RuntimeError, TimeoutError) as exc:
        print(json.dumps({'error': str(exc), 'artifacts': str(directory) if directory else None}, ensure_ascii=False), file=sys.stderr)
        return 2
    finally:
        if terminal is not None:
            terminal.close()


if __name__ == '__main__':
    sys.exit(main())
