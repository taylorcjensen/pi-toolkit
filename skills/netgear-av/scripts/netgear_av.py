#!/usr/bin/env python3
"""One switch, addressed by its literal management IP. No inventory or discovery."""
import argparse
from dataclasses import dataclass
import getpass
import http.client
import ipaddress
import json
import os
from pathlib import Path
import re
import ssl
import sys

from readback import InvalidReadback
from switch_ops import Switch, Unavailable, session
from switch_read import HTTPFailure, fingerprint, management_ip
import switch_ssh

GRAMMAR = '''
  show switch IP
  show switch IP name | location | ip | neighbors | profiles | vlans | lags | stp | poe | saved
  show switch IP logs [COUNT] | vlan VID [querier]
  show switch IP ports [N[,N-M]...] [label|link|speed|neighbor|profile|pvid|tagged|untagged|poe|counters]
  configure switch IP name NAME | location TEXT | ip NEW_IP/PREFIX
  configure switch IP port N[,N-M]... label TEXT | profile NAME | poe on|off
  configure switch IP vlan VID create NAME | name NAME | igmp on|off
  run switch IP backup [NEW_FILE] | save | reboot | port N poe-cycle

Examples:
  netgear-av show switch 192.0.2.10 ports
  netgear-av configure switch 192.0.2.10 port 8 profile NDI
  netgear-av configure switch 192.0.2.10 ip 192.0.2.20/24
  netgear-av run switch 192.0.2.10 save

Configure changes running state. Save explicitly commits the ENTIRE running config.
Normal switch login: SWITCH_USER (default admin), SWITCH_PASSWORD or a hidden prompt.
TLS: system trust, NETGEAR_CA_FILE, or a verified NETGEAR_CERT_SHA256 leaf pin.
'''


@dataclass
class Command:
    verb: str
    ip: str
    what: str = 'summary'
    ports: object = None
    prop: object = None
    value: object = None
    vid: object = None
    count: int = 30


def num(s, hi, label):
    if not re.fullmatch(r'[1-9][0-9]{0,4}',s) or int(s) > hi:
        raise ValueError(f'{label} must be 1–{hi}')
    return int(s)


def ports(s):
    result = set()
    for part in s.split(','):
        a, sep, b = part.partition('-'); first = num(a,1024,'port'); last = num(b,1024,'port') if sep else first
        if last < first:
            raise ValueError('descending port range')
        result.update(range(first,last+1))
    return sorted(result)


def text_arg(parts):
    text = ' '.join(parts)
    if not text.strip() or len(text) > 255 or not text.isprintable():
        raise ValueError('expected printable nonempty text (up to 255 characters)')
    return text


def parse_words(words, prompt=None):
    if len(words) < 3 or words[0].lower() not in ('show','configure','run') or words[1].lower() != 'switch':
        raise ValueError('expected: show|configure|run switch <literal-management-IP> ...')
    cmd = Command(words[0].lower(),management_ip(words[2])); tail = list(words[3:])
    if tail:
        cmd.what = tail.pop(0).lower()
    elif cmd.verb == 'show':
        return cmd
    else:
        raise ValueError('missing setting or action; see --help')
    if cmd.what in ('port','ports'):
        plural = cmd.what == 'ports'; cmd.what = 'port'
        if tail and tail[0][:1].isdigit():
            cmd.ports = ports(tail.pop(0))
        elif cmd.verb != 'show' or not plural:
            raise ValueError('specify physical port number(s); use show ... ports to list all')
        if tail:
            cmd.prop = tail.pop(0).lower()
        if cmd.verb == 'show' and not tail and cmd.prop in (None,'label','link','speed','neighbor','profile','pvid','tagged','untagged','poe','counters'):
            return cmd
        if cmd.verb == 'configure' and cmd.prop in ('label','profile','poe'):
            cmd.value = text_arg(tail)
            if cmd.prop != 'poe' or cmd.value.lower() in ('on','off'):
                if cmd.prop == 'poe': cmd.value = cmd.value.lower()
                return cmd
        if cmd.verb == 'run' and cmd.prop == 'poe-cycle' and len(cmd.ports) == 1 and not tail:
            return cmd
    elif cmd.what == 'vlan' and tail:
        cmd.vid = num(tail.pop(0),4093,'VLAN')
        if cmd.verb == 'show' and not tail:
            return cmd
        if cmd.verb == 'show' and [t.lower() for t in tail] == ['querier']:
            cmd.what = 'querier'; return cmd
        if cmd.verb == 'configure' and tail:
            cmd.prop = tail.pop(0).lower(); cmd.value = text_arg(tail)
            if cmd.prop in ('name','create'): return cmd
            if cmd.prop == 'igmp' and cmd.value.lower() in ('on','off'):
                cmd.value = cmd.value.lower(); return cmd
    elif cmd.verb == 'show':
        if cmd.what == 'logs' and len(tail) <= 1:
            if tail: cmd.count = num(tail[0],1000,'log count')
            return cmd
        if not tail and cmd.what in ('name','location','ip','neighbors','profiles','vlans','lags','stp','poe','saved'):
            return cmd
    elif cmd.verb == 'configure':
        if cmd.what in ('name','location'):
            cmd.value = text_arg(tail); return cmd
        if cmd.what == 'ip':
            if not tail and prompt:
                tail = [prompt(f'Current target: {cmd.ip}. New management IPv4/prefix: ').strip()]
            if len(tail) != 1 or not re.fullmatch(r'(?:[0-9]{1,3}\.){3}[0-9]{1,3}/[0-9]{1,2}',tail[0]):
                raise ValueError('supply a new IPv4 address with an explicit prefix, e.g. 192.0.2.20/24')
            n = ipaddress.IPv4Interface(tail[0]); management_ip(str(n.ip))
            if n.network.prefixlen < 31 and n.ip in (n.network.network_address,n.network.broadcast_address):
                raise ValueError('proposed address is a network or broadcast address')
            cmd.value = str(n); return cmd
    elif cmd.verb == 'run':
        if cmd.what == 'backup' and len(tail) <= 1:
            cmd.value = Path(tail[0]).expanduser() if tail else None; return cmd
        if cmd.what in ('save','reboot') and not tail:
            return cmd
    raise ValueError('unrecognized command or extra argument; see netgear-av --help')


def can_ssh(cmd):
    return cmd.verb == 'show' and cmd.what in ('summary','ip','vlans','vlan','neighbors','stp','port') and cmd.prop in (None,'speed')


def dispatch(cmd, opts, password):
    # The published REST vlan_ip setter configures an SVI, not the management interface.
    if cmd.verb == 'configure' and cmd.what == 'ip':
        return switch_ssh.execute(cmd,opts,password)
    unit = None
    try:
        if password is None:
            raise Unavailable('no switch REST password (set SWITCH_PASSWORD via the secrets workflow)')
        with session(cmd.ip,opts,password) as call:
            unit = Switch(call,cmd.ip,opts,password)
            return getattr(unit,cmd.verb)(cmd)
    except (OSError, ValueError, http.client.HTTPException) as exc:
        if unit and unit.attempts:
            backup = f' Before-image: {unit.before_image}.' if unit.before_image else ''
            raise InvalidReadback(f"Write(s) attempted: {', '.join(unit.attempts)}. Readback incomplete ({exc}); inspect current state before retrying. No automatic replay.{backup}") from None
        if not (isinstance(exc,(Unavailable,ConnectionRefusedError,TimeoutError)) or
                isinstance(exc,HTTPFailure) and exc.status in (404,405,501)) or not can_ssh(cmd):
            raise
        print(f'ConfigAgent unavailable ({str(exc) or type(exc).__name__}); using SSH on the same IP.',file=sys.stderr)
        return switch_ssh.execute(cmd,opts,password)


def cell(value):
    if value is None: return 'unknown'
    if isinstance(value,list) and all(not isinstance(v,(list,dict)) for v in value):
        return ', '.join(cell(v) for v in value) or '—'
    if isinstance(value,(dict,list,bool)): return json.dumps(value,ensure_ascii=True)
    return ''.join(c if c.isprintable() else ascii(c)[1:-1] for c in str(value))


def render(result, as_json):
    if as_json:
        print(json.dumps(result,indent=2,ensure_ascii=True,allow_nan=False)); return
    if isinstance(result,dict):
        for k,v in result.items():
            if k in ('inventory','readback') and isinstance(v,str):
                print(k + ':'); print('\n'.join(cell(l) for l in v.splitlines()))
            else: print(f'{k}: {cell(v)}')
    elif isinstance(result,list) and result and all(isinstance(x,dict) for x in result):
        cols = list(dict.fromkeys(k for x in result for k in x)); rows = [[c.upper() for c in cols]]
        rows.extend([cell(r.get(c)) for c in cols] for r in result)
        widths = [max(len(r[i]) for r in rows) for i in range(len(cols))]
        for row in rows: print('  '.join(c.ljust(w) for c,w in zip(row,widths)).rstrip())
    elif isinstance(result,list):
        print('\n'.join(cell(x) for x in result) or '(none)')
    else: print(cell(result))


def main(argv=None):
    p=argparse.ArgumentParser(prog='netgear-av',description=__doc__,epilog=GRAMMAR,formatter_class=argparse.RawDescriptionHelpFormatter,allow_abbrev=False)
    p.add_argument('words',nargs='*',metavar='WORD')
    p.add_argument('--json',action='store_true',help='machine-readable result')
    p.add_argument('--user',default=os.getenv('SWITCH_USER','admin'))
    p.add_argument('--expect-serial',help='reject a different or missing hardware serial')
    p.add_argument('--ca-file',default=os.getenv('NETGEAR_CA_FILE'))
    p.add_argument('--cert-sha256',type=fingerprint,default=os.getenv('NETGEAR_CERT_SHA256'))
    p.add_argument('--av-profile-pin',type=fingerprint,default=os.getenv('NETGEAR_AV_CERT_SHA256'))
    opts = p.parse_intermixed_args(argv)
    if opts.expect_serial is not None and not opts.expect_serial.strip():
        p.error('--expect-serial cannot be empty')
    try:
        cmd = parse_words(opts.words,input if sys.stdin.isatty() else None)
        if not re.fullmatch(r'[A-Za-z0-9_.@-]{1,64}',opts.user):
            raise ValueError('invalid switch username')
        if opts.ca_file and opts.cert_sha256:
            raise ValueError('choose CA-file validation or leaf pinning for ConfigAgent, not both')
    except (ValueError,argparse.ArgumentTypeError) as exc:
        p.error(str(exc))
    password = os.getenv('SWITCH_PASSWORD') or None
    if password is None and sys.stdin.isatty():
        password = getpass.getpass('Switch password (blank for SSH key): ') or None
    render(dispatch(cmd,opts,password),opts.json)


if __name__ == '__main__':
    try:
        main()
    except ssl.SSLCertVerificationError:
        sys.exit('TLS identity not verified; use a trusted CA with an IP SAN or independently verified leaf fingerprint')
    except (Unavailable,InvalidReadback) as exc:
        sys.exit(str(exc))
    except (OSError,http.client.HTTPException,ValueError,EOFError) as exc:
        sys.exit(f'Command did not complete ({type(exc).__name__}); no automatic retry')
    except KeyboardInterrupt:
        sys.exit('Interrupted; if a write was in progress, read back before retrying')
