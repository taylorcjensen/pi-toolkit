#!/usr/bin/env python3
"""Compare physical-port PVID, switch VLAN membership and captured AV profiles. Offline only."""
import argparse
import json
from pathlib import Path
import sys

from readback import InvalidReadback, field, identity, output_json, positive, validated_profiles


def id_map(obj, label):
    if not isinstance(obj, dict):
        raise InvalidReadback('missing or malformed ' + label)
    result = {}
    for key, value in obj.items():
        if not isinstance(key, str) or not key.isascii() or not key.isdigit() or int(key) < 1 or str(int(key)) != key:
            raise InvalidReadback('invalid numeric key in ' + label)
        result[int(key)] = value
    return result


def mark(table, port, tagged):
    positive(port, 'physical port')
    if type(tagged) is not bool or port in table:
        raise InvalidReadback('invalid tag flag or duplicate port within a VLAN')
    table[port] = 'tagged' if tagged else 'untagged'


def layers(snapshot):
    switch = {}
    for vid, response in id_map(snapshot.get('vlan_memberships', {}), 'vlan_memberships').items():
        vlan = field(response, 'vlanMembership')
        if positive(vlan.get('vlanid'), 'VLAN') != vid or not isinstance(vlan.get('portMembers'), list):
            raise InvalidReadback(f'VLAN {vid}: wrong/missing physical membership table')
        switch[vid] = {}
        for row in vlan['portMembers']:
            if not isinstance(row, dict):
                raise InvalidReadback('malformed physical VLAN member')
            mark(switch[vid], row.get('port'), row.get('tagged'))  # lagMembers is a different namespace.
    av = {}
    if 'profile/list_ex' in snapshot:
        for profile in validated_profiles(snapshot['profile/list_ex']):
            av[profile['vlanId']] = {n: mode for mode in ('untagged', 'tagged') for n in profile[mode]}
    return switch, av


def membership(table, n):
    if not table:
        return None  # No VLAN observations, NOT proof that the port has no VLANs.
    return {mode: sorted(vid for vid, members in table.items() if members.get(n) == mode)
            for mode in ('untagged', 'tagged')}


def inspect(snapshot, info, requested):
    ports = id_map(snapshot.get('ports', {}), 'ports')
    report = {'device': info, 'captured_at': snapshot.get('scanned_at'), 'ports': []}
    if 'error' in snapshot:
        raise InvalidReadback('capture recorded a device-level error; obtain a fresh capture')
    if not ports:
        report['coverage'] = 'identity only; no physical ports captured'
        return report
    missing = sorted(requested - ports.keys())
    if missing:
        raise InvalidReadback(f'requested port(s) not captured: {missing}; select a device or capture those ports')
    switch, av = layers(snapshot)
    common = sorted(switch.keys() & av.keys())
    report.update(switch_vlans_read=sorted(switch), av_vlans_read=sorted(av) if 'profile/list_ex' in snapshot else None,
                  cross_checked_vlans=common)
    for n in sorted(requested or ports.keys()):
        record = ports[n]
        if not isinstance(record, dict):
            raise InvalidReadback(f'malformed record for port {n}')
        config = field(record.get('port'), 'switchPortConfig')
        if positive(config.get('ID'), 'physical port') != n:
            raise InvalidReadback(f'port {n}: readback identifies another port')
        pvid = positive(config.get('portVlanId'), 'port PVID')
        poe = None
        if 'poe' in record:
            po = field(record['poe'], 'poePortConfig')
            if positive(po.get('portid'), 'PoE port') != n or type(po.get('enable')) is not bool:
                raise InvalidReadback(f'port {n}: inconsistent PoE readback')
            poe = po['enable']
        report['ports'].append({'port': n, 'pvid': pvid, 'poe_enabled': poe,
                                'switch': membership(switch, n), 'av': membership(av, n),
                                'pvid_egress': switch[pvid].get(n, 'excluded') if pvid in switch else None,
                                'mismatch_vlans': [vid for vid in common if switch[vid].get(n) != av[vid].get(n)] if common else None})
    return report


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('capture', type=Path, help='switch_read JSON object or the historical FOH live-scan.json array')
    p.add_argument('--serial', help='inspect only the named hardware serial in a multi-device capture')
    p.add_argument('--port', action='append', type=int, default=[], help='physical port ID (repeatable); defaults to captured ports')
    p.add_argument('--out', type=Path, help='write JSON to a new, private file')
    a = p.parse_args()
    if any(n < 1 for n in a.port):
        p.error('port must be positive')
    with a.capture.open(encoding='utf-8') as f:
        data = json.load(f)
    reports = []
    for snapshot in data if isinstance(data, list) else [data]:
        if not isinstance(snapshot, dict):
            raise InvalidReadback('expected a device capture object')
        info = identity(snapshot.get('device_info'))
        if not a.serial or info['serialNumber'] == a.serial:
            reports.append(inspect(snapshot, info, set(a.port)))
    if not reports:
        raise InvalidReadback('no matching device in capture')
    output_json(reports, a.out)
    if not any(r['ports'] for r in reports):
        sys.exit('no port readbacks; nothing to compare')


if __name__ == '__main__':
    try:
        main()
    except InvalidReadback as exc:
        sys.exit(str(exc))
    except (OSError, ValueError, RecursionError) as exc:
        sys.exit(f'Could not read capture or write output ({type(exc).__name__})')
