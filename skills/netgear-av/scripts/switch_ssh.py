"""Narrow SSH fallback for NETGEAR CLI reads and static in-band management moves."""
import errno
import ipaddress
import os
from pathlib import Path
import re
import select
import socket
import subprocess
import time

from command_formats import CommandFormats
from readback import InvalidReadback, Unavailable


ANSI = re.compile(rb'\x1b\[[0-?]*[ -/]*[@-~]')
PROMPT = re.compile(rb'(?:^|[\r\n])([^\r\n]{1,150}[>#])[ \t]*$')


class Console:
    def __init__(self, ip, user, password, *, original=None):
        self.ip, self.last = ip, ''
        env = {k:os.environ[k] for k in ('HOME','PATH','SSH_AUTH_SOCK','USER','LOGNAME','TMPDIR') if k in os.environ}
        if password:
            env.update(SWITCH_PASSWORD=password, SSH_ASKPASS=str(Path(__file__).with_name('ssh-askpass')),
                       SSH_ASKPASS_REQUIRE='force', DISPLAY='netgear-av')
        # Numeric destination, no ssh-config alias or forwarding. Use ssh-agent / default user keys.
        options = ['-F','/dev/null','-tt','-o','StrictHostKeyChecking=yes','-o','ClearAllForwardings=yes',
                   '-o','ForwardAgent=no','-o','ConnectTimeout=5','-o','ConnectionAttempts=1',
                   '-o','NumberOfPasswordPrompts=1','-o','PreferredAuthentications=publickey,password',
                   '-o','BatchMode=' + ('no' if password else 'yes')]
        if original:
            # After moving the address, require the ORIGINAL known_hosts key before any password is sent.
            options += ['-o','HostKeyAlias=' + original,'-o','CheckHostIP=no','-o','UpdateHostKeys=no']
        self.proc = subprocess.Popen(['/usr/bin/ssh', *options, '-l', user, '--', ip], stdin=subprocess.PIPE,
                                     stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env, start_new_session=True)

    def read(self):
        buffer = b''; deadline = time.monotonic() + 12
        while len(buffer) < 2_000_000:
            remaining = deadline - time.monotonic()
            if remaining <= 0 or not select.select([self.proc.stdout], [], [], remaining)[0]:
                raise Unavailable('SSH CLI timed out; verify reachability, login privilege and the active session')
            more = os.read(self.proc.stdout.fileno(), 65536)
            if not more:
                if b'ermission denied' in buffer:
                    raise InvalidReadback('SSH authentication denied')
                if b'ost key verification failed' in buffer or b'IDENTIFICATION HAS CHANGED' in buffer:
                    raise InvalidReadback('SSH host key untrusted or changed; verify it independently')
                raise Unavailable('SSH session closed before a device prompt')
            buffer += more
            clean = ANSI.sub(b'', buffer)
            if re.search(rb'(?:--More--|--More-- or \(q\)uit)[ \t\b]*$',clean,re.I):
                self.proc.stdin.write(b' '); self.proc.stdin.flush(); continue
            if re.search(rb'(?:password|passphrase)\s*:\s*$',clean,re.I):
                raise InvalidReadback('additional CLI privilege/credential required; no command sent to this prompt')
            m = PROMPT.search(clean)
            if m:
                self.last = m.group(1).decode(errors='replace')
                return clean[:m.start()].decode(errors='replace').replace('\r','').strip()
        raise Unavailable('SSH output exceeded the bounded reader')

    def command(self, text):
        self.proc.stdin.write((text+'\n').encode()); self.proc.stdin.flush()
        output = self.read()
        lines = output.splitlines()
        if lines and lines[0].strip() == text:
            lines.pop(0)
        value = '\n'.join(lines).strip()
        if re.search(r'(?im)^\s*(?:%|error\b|invalid (?:input|command)|incomplete command|unrecognized command)', value):
            raise InvalidReadback('switch CLI rejected ' + text.split()[0])
        return value

    def __enter__(self):
        try:
            self.read()
            if self.last.endswith('>'):
                self.command('enable')
            if not self.last.endswith('#'):
                raise Unavailable('SSH did not reach a privileged device CLI')
            return self
        except BaseException:
            self.close(); raise

    def close(self):
        try:
            self.proc.stdin.close()
        except BrokenPipeError:
            pass
        if self.proc.poll() is None:
            self.proc.terminate()
        try:
            self.proc.wait(timeout=2)
        except subprocess.TimeoutExpired:
            self.proc.kill(); self.proc.wait()
        self.proc.stdout.close()

    def __exit__(self, *_):
        self.close()


def value(output, label):
    lines = re.findall(r'^[ \t]*' + re.escape(label) + r'(?:[ \t]*\.{2,}[ \t]*|[ \t]*:[ \t]*|[ \t]{2,})([^\r\n]+)',output,re.M|re.I)
    return lines[0].strip() if len(lines) == 1 else None


def cli_formats(info):
    description = value(info, 'System Description') or ''
    return CommandFormats(value(info, 'Machine Model') or description, value(info, 'Software Version') or '',
                          description=description)


def mgmt_fields(output):
    addr, mask = value(output,'IP Address'), value(output,'Subnet Mask')
    try:
        interface = ipaddress.IPv4Interface(f'{addr}/{mask}')
    except ValueError:
        raise InvalidReadback('no unique IPv4 management address and mask in SSH readback') from None
    return interface, value(output,'IPv4 Management Interface'), value(output,'Source Interface'), value(output,'Default Gateway'), value(output,'Method')


def check_candidate(address):
    # One TCP check at the requested new IP, no login. Silence is not an allocation check.
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(1)
        code = sock.connect_ex((str(address), 22))
    if code in (0, errno.ECONNREFUSED, errno.ECONNRESET):
        raise InvalidReadback('proposed address already responds; no move')
    if code not in (errno.ETIMEDOUT, errno.EWOULDBLOCK, errno.EAGAIN, errno.EHOSTUNREACH, errno.EHOSTDOWN):
        raise InvalidReadback('could not check path to proposed address; no move')


def move(console, cmd, info, opts, password):
    setter = cli_formats(info).select(('ssh', 'CONFIGURE', 'management-ip'), None)
    if setter is None:
        raise Unavailable('no verified in-band management setter for this SSH CLI; no move')
    serial = value(info,'Serial Number')
    if not serial:
        raise InvalidReadback('no unique hardware serial in SSH readback; no move')
    state = mgmt_fields(console.command('show ip management'))
    old, name, source, gateway, method = state
    port = re.fullmatch(r'vlan\s+(\d+)', name or '',re.I)
    new = ipaddress.IPv4Interface(cmd.value)
    if str(old.ip) != cmd.ip or not port or not source or source.casefold() != name.casefold() or (method or '').lower() not in ('manual','static','none'):
        raise InvalidReadback('target must be the current static in-band management VLAN and source interface; no move')
    if new == old:
        return {'ip':cmd.ip,'result':'unchanged'}
    if new.network != old.network:
        raise InvalidReadback('subnet/prefix change requires an explicit gateway and recovery plan; no move')
    if not gateway or new.ip == ipaddress.IPv4Address(gateway):
        raise InvalidReadback('unknown gateway or proposed address equals gateway; no move')
    # Address-dependent DHCP/gateway/querier settings must be planned together, never silently discarded.
    running = console.command('show running-config')
    addr_re = re.compile(r'(?<![.\d])'+re.escape(cmd.ip)+r'(?![.\d])')
    new_re = re.compile(r'(?<![.\d])'+re.escape(str(new.ip))+r'(?![.\d])')
    suffix = re.escape(cmd.ip) + r'(?:\s+'+re.escape(str(old.netmask))+r'|[ /]' + str(old.network.prefixlen) + r')$'
    own = re.compile(r'ip management vlan '+port[1]+r'\s+'+suffix,re.I)
    svi = re.compile(r'ip address\s+'+suffix,re.I)
    inside, found = False, False
    for statement in running.splitlines():
        s = statement.strip()
        if s.startswith('!'): continue
        if s.startswith('interface ') or s in ('exit','end'):
            inside = bool(re.fullmatch(r'interface vlan\s+'+port[1],s,re.I))
        if new_re.search(s):
            raise InvalidReadback('proposed address is already referenced in the switch configuration; no move')
        if addr_re.search(s):
            if not (own.fullmatch(s) or inside and svi.fullmatch(s)):
                raise InvalidReadback('current address also referenced outside the management setting; no move')
            found = True
    if not found:
        raise InvalidReadback('could not establish the existing management config; no move')
    check_candidate(new.ip)
    if mgmt_fields(console.command('show ip management')) != state:
        raise InvalidReadback('management settings changed; no move')
    console.command('configure')
    if 'config' not in console.last.lower():
        raise InvalidReadback('did not enter Global Config mode; no move')
    try:
        console.command(setter.format(vid=int(port[1]), address=new.ip, mask=new.netmask))
    except (Unavailable, OSError):
        pass  # The expected effect can drop the old session. Never replay the write.
    console.close()
    try:
        with Console(str(new.ip),opts.user,password,original=cmd.ip) as moved:
            if value(moved.command('show version'),'Serial Number') != serial:
                raise InvalidReadback('new endpoint did not report the original serial')
            actual = mgmt_fields(moved.command('show ip management'))
            if actual[0] != new or actual[1:] != state[1:]:
                raise InvalidReadback('management readback differs at new address')
    except (OSError, ValueError) as exc:
        raise InvalidReadback(f'move attempted ONCE; not verified ({exc}). Check old/new addresses via independent management before any retry; not saved') from None
    return {'old_ip':str(old),'new_ip':str(new),'serial':serial,'result':'same hardware and management settings verified; running only'}


def execute(cmd, opts, password):
    with Console(cmd.ip, opts.user, password) as cli:
        info = cli.command('show version')
        if opts.expect_serial and value(info,'Serial Number') != opts.expect_serial:
            raise InvalidReadback('SSH serial mismatch or unavailable')
        if cmd.verb == 'configure' and cmd.what == 'ip':
            return move(cli,cmd,info,opts,password)
        if cmd.verb != 'show':
            raise Unavailable('no verified SSH adapter for this change; no write via SSH')
        if cmd.what == 'summary':
            return {'ip':cmd.ip,'source':'SSH','inventory':info}
        formats = cli_formats(info)
        if cmd.what == 'port' and cmd.prop in (None,'speed'):
            if cmd.ports:
                # A bare physical port number cannot select a stack unit.
                template = formats.select(('ssh', 'SHOW', 'physical-port'), None)
                if template is None:
                    raise Unavailable('no unambiguous bare port notation via SSH; inspect all port identifiers instead')
                return [{'port':n,'status':cli.command(template.format(port=n))} for n in cmd.ports]
            native = 'show interfaces status all'
        else:
            native = {'ip':'show ip management','vlans':'show vlan','vlan':'show vlan {vid}',
                      'neighbors':'show lldp remote-device all','stp':'show spanning-tree'}.get(cmd.what)
        template = formats.select(('ssh', 'SHOW', cmd.what), native)
        if not template:
            raise Unavailable('no verified SSH read for this property')
        native = template.format(vid=cmd.vid)
        return {'source':'SSH','command':native,'readback':cli.command(native)}
