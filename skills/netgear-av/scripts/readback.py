"""Shared checks for NETGEAR ConfigAgent and AV readbacks. No device I/O."""
import json
import os
import sys


class InvalidReadback(ValueError):
    pass


class Unavailable(InvalidReadback):
    """An unavailable capability/format, never an identity, TLS or authentication failure."""


def check_status(obj):
    if not isinstance(obj, dict) or 'error' in obj:
        raise InvalidReadback('missing/failed JSON response')
    if 'resp' in obj:  # Some documented GETs omit the response envelope.
        r = obj['resp']
        if not isinstance(r, dict) or not ('respCode' in r or 'status' in r):
            raise InvalidReadback('unrecognized API status')
        if 'respCode' in r and (type(r['respCode']) is not int or r['respCode'] != 0):
            raise InvalidReadback('nonzero or invalid API result')
        if r.get('status', 'success') != 'success':
            raise InvalidReadback('unsuccessful API status')


def field(obj, names, kind=dict):
    check_status(obj)
    for name in names.split('|'):
        if name in obj and isinstance(obj[name], kind):
            return obj[name]
    raise InvalidReadback('missing or malformed ' + names)


def positive(value, label):
    if type(value) is not int or value < 1:
        raise InvalidReadback('expected positive integer: ' + label)
    return value


def validated_profiles(reply):
    """Accept additive fields; require unambiguous VLAN and physical membership data."""
    check_status(reply)
    rows = reply.get('profileList')
    if not isinstance(rows, list):
        raise Unavailable('AV service did not return a recognized profile list')
    vids = set()
    for row in rows:
        if not isinstance(row, dict) or not all(isinstance(row.get(k), list) for k in ('tagged', 'untagged')) or 'vlanId' not in row:
            raise Unavailable('AV profile format lacks VLAN ID or tagged/untagged port lists')
        vid = positive(row['vlanId'], 'AV VLAN')
        if vid in vids:
            raise InvalidReadback(f'VLAN {vid}: ambiguous duplicate profiles')
        vids.add(vid)
        members = [positive(n, 'AV port') for k in ('tagged', 'untagged') for n in row[k]]
        if len(set(members)) != len(members):
            raise InvalidReadback(f'VLAN {vid}: duplicate or conflicting AV port membership')
    return rows


def identity(obj):
    info = field(obj, 'deviceInfo|device_info')  # Field name varies across observed firmware/spec.
    if not all(isinstance(info.get(k), str) and info[k].strip() for k in ('model', 'serialNumber', 'swVer')):
        raise InvalidReadback('model, serial number or firmware missing from device_info')
    return {k: info[k] for k in ('model', 'serialNumber', 'swVer')}


def output_json(obj, path=None):
    encoded = json.dumps(obj, ensure_ascii=True, indent=2, allow_nan=False) + '\n'
    if path is None:
        sys.stdout.write(encoded)
    else:
        # Never replace an existing file (or follow a symlink at the destination).
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, 'w', encoding='utf-8') as f:
            f.write(encoded)
