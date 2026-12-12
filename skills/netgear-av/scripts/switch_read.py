#!/usr/bin/env python3
"""Read one named switch using the M4250 ConfigAgent contract; no configuration writes."""
import argparse
import datetime
import getpass
import hashlib
import hmac
import http.client
import ipaddress
import json
import os
from pathlib import Path
import re
import ssl
import sys
from urllib.parse import urlencode

from command_formats import CommandFormats
from readback import InvalidReadback, check_status, field, identity, output_json, positive, validated_profiles


class PeerConnection(http.client.HTTPSConnection):
    """http.client calls connect before sending HTTP, including on a reconnect."""
    def __init__(self, host, ca_file, pin, port=8443):
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        self.pin = pin
        if pin:
            # Authenticate the exact DER leaf instead of the CA chain/DNS name.
            # No trust-on-first-use: the caller must already know the correct pin.
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
        elif ca_file:
            ctx.load_verify_locations(cafile=ca_file)
        else:
            ctx.load_default_certs()
        super().__init__(host, port, timeout=8, context=ctx)

    def connect(self):
        super().connect()
        if self.pin and not hmac.compare_digest(hashlib.sha256(self.sock.getpeercert(binary_form=True)).hexdigest(), self.pin):
            self.close()
            raise InvalidReadback('TLS leaf fingerprint mismatch; no HTTP request sent')


class HTTPFailure(InvalidReadback):
    def __init__(self, path, status):
        self.status = status
        super().__init__(f'{path}: HTTP {status} (body withheld)')


def request(conn, path, token=None, data=None, query=None, *, av_session=None):
    headers = {'Accept': 'application/json', 'Content-Type': 'application/json'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    elif av_session:
        headers['Session'] = av_session
    target = '/api/v1/' + path + ('?' + urlencode(query) if query else '')
    body = None if data is None else json.dumps(data).encode()
    # Direct TLS only; http.client neither follows redirects nor consults HTTP proxies.
    conn.request('GET' if body is None else 'POST', target, body, headers)
    with conn.getresponse() as response:
        if response.status != 200:
            raise HTTPFailure(path, response.status)
        raw = response.read(8_388_609)
    if len(raw) > 8_388_608:
        raise InvalidReadback(path + ': response too large')
    try:
        obj = json.loads(raw)
        check_status(obj)
    except ValueError as exc:
        raise InvalidReadback(path + ': invalid JSON or unsuccessful API response') from exc
    return obj


def session_value(obj, key):
    token = obj.get(key)
    if not isinstance(token, str) or not re.fullmatch(r'[!-~]+', token):
        raise InvalidReadback('login returned no usable session')
    return token


def logout(conn, **auth):
    try:
        if 'resp' not in request(conn, 'logout', data={}, **auth):
            raise InvalidReadback('unconfirmed logout')
    except (OSError, http.client.HTTPException, ValueError):
        print('Warning: logout not confirmed; the switch session may still be active.', file=sys.stderr)


def capture_profiles(conn, user, password, info=None):
    """Normal AV UI login to the explicitly selected, separately pinned service."""
    reply = request(conn, 'login', data={'user': {'name': user, 'password': password}})
    session = session_value(field(reply, 'user'), 'session')
    try:
        formats = CommandFormats(info['model'], info['swVer']) if info else CommandFormats()
        av = formats.bind('av', lambda path, **kw: request(conn, path, av_session=session, **kw))
        rows = validated_profiles(av('profile/list_ex'))
        return {'profileList': [{k: row[k] for k in ('vlanId', 'tagged', 'untagged', 'name', 'profileType') if k in row} for row in rows]}
    finally:
        logout(conn, av_session=session)


def capture(conn, args, password):
    login = field(request(conn, 'login', data={'login': {'username': args.user, 'password': password}}), 'login')
    token = session_value(login, 'token')
    try:
        info = identity(request(conn, 'device_info', token))
        if args.expect_serial and args.expect_serial != info['serialNumber']:
            raise InvalidReadback('wrong serial number; no port or VLAN reads attempted')
        rest = CommandFormats(info['model'], info['swVer']).bind('rest', lambda path, **kw: request(conn, path, token, **kw))
        snap = {'host': args.host, 'scanned_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
                'device_info': {'deviceInfo': info}, 'ports': {}, 'vlan_memberships': {}}
        for n in sorted(set(args.port)):
            q = {'portid': n}
            port = field(rest('swcfg_port', query=q), 'switchPortConfig')
            if positive(port.get('ID'), 'port ID') != n:
                raise InvalidReadback(f'port {n}: device returned a different port')
            positive(port.get('portVlanId'), 'PVID')
            row = {'port': {'switchPortConfig': port}}
            if args.poe:
                poe = field(rest('swcfg_poe', query=q), 'poePortConfig')
                if positive(poe.get('portid'), 'PoE port') != n or type(poe.get('enable')) is not bool:
                    raise InvalidReadback(f'port {n}: inconsistent PoE readback')
                row['poe'] = {'poePortConfig': poe}
            snap['ports'][str(n)] = row
        for vid in sorted(set(args.vlan)):
            m = field(rest('swcfg_vlan_membership', query={'vlanid': vid}), 'vlanMembership')
            if positive(m.get('vlanid'), 'VLAN ID') != vid or not isinstance(m.get('portMembers'), list):
                raise InvalidReadback(f'VLAN {vid}: inconsistent membership readback')
            snap['vlan_memberships'][str(vid)] = {'vlanMembership': m}
        if args.lldp:
            snap['neighbors'] = {'lldp_remote_devices': field(rest('lldp_remote_devices'), 'lldp_remote_devices', list)}
        return snap
    finally:
        logout(conn, token=token)


def fingerprint(text):
    pin = text.replace(':', '').lower()
    if not re.fullmatch(r'[0-9a-f]{64}', pin):
        raise argparse.ArgumentTypeError('invalid SHA-256 fingerprint')
    return pin


def management_ip(text):
    try:
        ip = ipaddress.ip_address(text)
        if ip.is_multicast or ip.is_unspecified or '%' in text or str(ip) == '255.255.255.255':
            raise ValueError
        return str(ip)
    except ValueError:
        raise argparse.ArgumentTypeError('expected one literal unicast management IP; no names, URLs, or ranges') from None


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('host', metavar='IP', type=management_ip)
    p.add_argument('--user', required=True, help='authorized switch account; password via SWITCH_PASSWORD or hidden terminal prompt')
    trust = p.add_mutually_exclusive_group()
    trust.add_argument('--ca-file', help='trusted PEM CA/certificate matching the switch IP')
    trust.add_argument('--cert-sha256', type=fingerprint, metavar='HEX', help='independently verified SHA-256 fingerprint of the ConfigAgent leaf certificate')
    p.add_argument('--expect-serial', help='stop after identity if the hardware serial differs')
    p.add_argument('--av-profile-pin', type=fingerprint, metavar='HEX', help='also read AV UI profiles using the independently trusted :4443 leaf and the same authorized device account')
    p.add_argument('--port', type=int, action='append', default=[], help='physical port ID (repeatable)')
    p.add_argument('--vlan', type=int, action='append', default=[], help='VLAN ID to include; repeat to cover all relevant VLANs')
    p.add_argument('--poe', action='store_true', help='also read PoE on the named PoE-capable ports')
    p.add_argument('--lldp', action='store_true', help='include the switch LLDP neighbor table')
    p.add_argument('--out', type=Path, help='write private JSON to a new file instead of stdout')
    a = p.parse_args()
    if a.expect_serial is not None and not a.expect_serial.strip():
        p.error('--expect-serial cannot be empty')
    if any(n < 1 for n in a.port) or any(not 1 <= n <= 4093 for n in a.vlan) or (a.poe and not a.port):
        p.error('use positive port IDs, VLANs 1–4093, and --poe only with --port')
    if a.av_profile_pin and not a.expect_serial:
        p.error('--av-profile-pin also requires --expect-serial')
    if a.out and os.path.lexists(a.out):
        p.error('--out must be a new file')
    password = os.getenv('SWITCH_PASSWORD')
    if not password:
        if not sys.stdin.isatty():
            p.error('no injected SWITCH_PASSWORD; run in a terminal for a hidden prompt')
        password = getpass.getpass('Switch password: ')
    if not password:
        p.error('no switch password supplied')
    conn = PeerConnection(a.host, a.ca_file, a.cert_sha256)
    try:
        result = capture(conn, a, password)
    finally:
        conn.close()
    if a.av_profile_pin:
        info = identity(result['device_info'])
        av = PeerConnection(a.host, None, a.av_profile_pin, port=4443)
        try:
            result['profile/list_ex'] = capture_profiles(av, a.user, password, info)
        finally:
            av.close()
    output_json(result, a.out)


if __name__ == '__main__':
    try:
        main()
    except InvalidReadback as exc:
        sys.exit(str(exc))
    except ssl.SSLCertVerificationError:
        sys.exit('TLS verification failed; verify switch identity/trust before authenticating')
    except (OSError, http.client.HTTPException, ValueError, EOFError) as exc:
        sys.exit(f'Could not complete read or save output ({type(exc).__name__}); no automatic retry')
