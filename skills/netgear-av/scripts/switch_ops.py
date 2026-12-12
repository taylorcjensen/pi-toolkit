"""Operations on one already selected NETGEAR switch. No discovery or name mapping."""
import copy
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
import re
import sys

from command_formats import CommandFormats
from port_layers import layers, membership
from readback import InvalidReadback, Unavailable, field, output_json, positive, validated_profiles
from switch_read import HTTPFailure, PeerConnection, logout, request, session_value


@contextmanager
def session(ip, opts, password, *, av=False):
    conn = PeerConnection(ip, opts.ca_file if not av else None,
                          opts.av_profile_pin if av else opts.cert_sha256, port=4443 if av else 8443)
    auth = {}
    try:
        body = {'user': {'name': opts.user, 'password': password}} if av else {'login': {'username': opts.user, 'password': password}}
        reply = request(conn, 'login', data=body)
        auth = ({'av_session': session_value(field(reply, 'user'), 'session')} if av else
                {'token': session_value(field(reply, 'login'), 'token')})
        yield lambda path, **kw: request(conn, path, **auth, **kw)
    finally:
        if auth:
            logout(conn, **auth)
        conn.close()


def indexed(rows, key):
    if not isinstance(rows, list):
        raise InvalidReadback('expected a list of device records')
    result = {}
    for row in rows:
        if not isinstance(row, dict):
            raise InvalidReadback('malformed device record')
        n = positive(row.get(key), key)
        if n in result:
            raise InvalidReadback('duplicate device record: ' + key)
        result[n] = row
    return result


def toggle(v):
    return v == 'on'


def joined(rows, key):
    return sorted({positive(n, key) for row in rows for n in field(row, key, list)})


def without(obj, keys):
    return {k: v for k, v in obj.items() if k not in keys}


def config_text(call, kind):
    doc = field(call('device_config', query={'file': kind + '-config'}), 'Device-Config')
    value = doc.get(kind.title() + '-Config', doc.get('Device-config'))
    if isinstance(value, list) and all(isinstance(s, str) for s in value):
        value = '\n'.join(value)
    if not isinstance(value, str) or not value.strip():
        raise InvalidReadback('missing ' + kind + ' configuration')
    if not settings(value):
        raise InvalidReadback('incomplete ' + kind + ' configuration')
    return value


def settings(text):
    # Export headers/timestamps and CLI comments aren't configuration statements.
    return [s.rstrip() for s in text.splitlines() if s.strip() and not s.lstrip().startswith('!')]


def vlan_catalog(config):
    """Configured VLAN IDs, including empty VLANs; don't enumerate VLANs by guessing IDs."""
    ids, inside, seen = {1}, False, False
    for line in config.splitlines():
        s = line.strip()
        if s == 'vlan database':
            inside = seen = True
        elif inside and s in ('exit', 'end'):
            inside = False
        elif inside and s.startswith('vlan '):
            spec = s[5:].strip()
            attr = re.match(r'(?:name|routing)\s+(\d+)(?:\s|$)',spec)
            if attr:  # VLAN Config mode also emits `vlan name VID ...` and `vlan routing VID ...`.
                spec = attr[1]
            if not re.fullmatch(r'[\d,-]+', spec):
                raise Unavailable('unrecognized VLAN database format')
            for component in spec.split(','):
                a, sep, b = component.partition('-')
                if not a.isdigit() or (sep and not b.isdigit()):
                    raise InvalidReadback('invalid VLAN range in device config')
                first, last = int(a), int(b or a)
                if not 1 <= first <= last <= 4094:
                    raise InvalidReadback('invalid VLAN range in device config')
                ids.update(range(first, last + 1))
    if not seen or inside:
        raise Unavailable('device does not export a recognizable complete VLAN database')
    return ids


class Switch:
    def __init__(self, call, ip, opts, password):
        self.ip, self.opts, self.password = ip, opts, password
        self.attempts = []
        self.before_image = None
        self.info = field(call('device_info'), 'deviceInfo|device_info')
        if not all(isinstance(self.info.get(k), str) and self.info[k] for k in ('model', 'swVer')):
            raise InvalidReadback('model/firmware missing from identity readback')
        if opts.expect_serial and self.info.get('serialNumber') != opts.expect_serial:
            raise InvalidReadback('serial mismatch or unavailable')
        self.formats = CommandFormats(self.info['model'], self.info['swVer'])
        self.call = self.formats.bind('rest', call)

    def read(self, path, key, kind=dict, **query):
        return field(self.call(path, query=query or None), key, kind)

    def post(self, path, body, label, *, call=None, **query):
        reply = (call or self.call)(path, query=query or None, data=body,
                                    on_send=lambda: self.attempts.append(label))
        if 'resp' not in reply:
            raise InvalidReadback('write acknowledgement missing')

    def require_identity(self):
        i = self.info
        serial = i.get('serialNumber')
        if not (isinstance(serial, str) and serial.strip()) and not (isinstance(i.get('macAddr'), str) and re.fullmatch(r'(?:[0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}', i['macAddr'])):
            raise InvalidReadback('device did not supply a stable hardware identity; no write')

    @contextmanager
    def av(self):
        if not self.opts.av_profile_pin:
            raise Unavailable('AV profile access needs the independently verified :4443 leaf (NETGEAR_AV_CERT_SHA256)')
        with session(self.ip, self.opts, self.password, av=True) as call:
            yield self.formats.bind('av', call)

    def stats(self):
        result = self.read('sw_portstats', 'switchStatsPort', (list, dict), portid='ALL')
        return indexed(result if isinstance(result, list) else [result], 'portId')

    def port_cfg(self, n):
        row = self.read('swcfg_port', 'switchPortConfig', portid=n)
        if positive(row.get('ID'), 'port') != n:
            raise InvalidReadback('wrong port returned')
        return row

    def poe(self, n):
        row = self.read('swcfg_poe', 'poePortConfig', portid=n)
        if positive(row.get('portid'), 'PoE port') != n or type(row.get('enable')) is not bool:
            raise InvalidReadback('invalid PoE port readback')
        return row

    def member(self, vid):
        row = self.read('swcfg_vlan_membership', 'vlanMembership', vlanid=vid)
        if positive(row.get('vlanid'), 'VLAN ID') != vid:
            raise InvalidReadback('wrong VLAN membership returned')
        return row

    def profile_rows(self, av):
        return validated_profiles(av('profile/list_ex'))

    def port_table(self, selected, prop):
        stats = self.stats()
        nums = list(stats) if selected is None else selected
        if not set(nums) <= stats.keys():
            raise InvalidReadback('requested port not present in port statistics')
        if prop == 'speed' and any(stats[n].get('status') == 0 and not isinstance(stats[n].get('speed'),str) for n in nums):
            raise Unavailable('REST reports only firmware-specific speed codes; use CLI operational speed')
        profiles = None
        if prop == 'profile' or (prop is None and self.opts.av_profile_pin):
            try:
                with self.av() as av:
                    profiles = self.profile_rows(av)
            except (Unavailable, HTTPFailure, ConnectionRefusedError, TimeoutError) as exc:
                if prop == 'profile' or isinstance(exc, HTTPFailure) and exc.status not in (404, 405, 501):
                    raise
                print(f'AV profiles unavailable ({str(exc) or type(exc).__name__}); reporting switch-side data only.', file=sys.stderr)
        need_members = prop in (None, 'tagged', 'untagged')
        key = 'profile/list_ex'
        snap = {key: {'profileList': profiles}} if profiles is not None else {}
        # A single membership read per observed VLAN; absent vlan observations are unknown, not an empty set.
        vids = joined(stats.values(), 'vlans') if need_members and all(isinstance(r.get('vlans'), list) for r in stats.values()) else []
        snap['vlan_memberships'] = {str(v): {'vlanMembership': self.member(v)} for v in vids}
        switch, av_layers = layers(snap)
        names = {r['vlanId']: r.get('name') for r in profiles or []}
        result = []
        for n in nums:
            r = stats[n]
            m = membership(switch, n) or {}; av_m = membership(av_layers, n)
            peer = r.get('neighborInfo')
            row = {'port': n, 'label': r.get('myDesc'), 'link': {0: 'up', 1: 'down'}.get(r.get('status')),
                   'speed': self.speed(r), 'neighbor': peer.get('name') or None if isinstance(peer, dict) else None,
                   'profile': [names[v] or str(v) for v in av_m['untagged']] if av_m else None,
                   'pvid': self.port_cfg(n).get('portVlanId') if prop in (None, 'pvid') else None,
                   'untagged': m.get('untagged'), 'tagged': m.get('tagged'),
                   'poe': {-1:'n/a', 0:'disabled', 1:'searching', 2:'delivering', 3:'test', 4:'fault', 5:'other fault', 6:'requesting', 7:'overload'}.get(r.get('poeStatus'))}
            if prop == 'counters':
                row = {'port': n, **{k: r.get(k) for k in ('rxMbps', 'txMbps', 'crcErrorsRx', 'errorsRxTx', 'dropsRxTx')}}
            elif prop:
                row = {'port': n, prop: row[prop]}
            result.append(row)
        return result

    @staticmethod
    def speed(row):
        # Firmware enum assignments differ. Never label an undocumented code as a negotiated bit rate.
        if row.get('status') == 1:
            return None
        s = row.get('speed')
        return s if isinstance(s, str) else f'code {s}' if type(s) is int else None

    def show(self, cmd):
        what = cmd.what
        if what == 'port':
            return self.port_table(cmd.ports, cmd.prop)
        if what == 'profiles':
            with self.av() as av:
                return [{k: r.get(k) for k in ('vlanId','name','profileType','untagged','tagged')} for r in self.profile_rows(av)]
        if what in ('summary','name','location'):
            name = self.read('device_name', 'deviceName')
            if what != 'summary':
                return {what: name.get(what)}
            return {'ip': self.ip, 'name': name.get('name'), 'model': self.info['model'], 'firmware': self.info['swVer'],
                    'serial': self.info.get('serialNumber'), 'mac': self.info.get('macAddr'), 'ports': self.info.get('numOfPorts'), 'uptime': self.info.get('upTime')}
        if what == 'ip':
            return {'connected_ip': self.ip, 'vlan_interfaces': self.read('vlan_ip', 'vlan_ip', list)}
        if what == 'neighbors':
            return [{'ifIndex': r.get('ifIndex'), 'neighbor': r.get('remoteSysName'), 'remote_port': r.get('remotePortId'),
                     'description': r.get('remotePortDesc')} for r in self.read('lldp_remote_devices', 'lldp_remote_devices', list)]
        if what == 'vlan':
            return self.member(cmd.vid)
        if what == 'vlans':
            ids = vlan_catalog(config_text(self.call, 'running'))
            return [{'vlan': v, 'name': self.vlan(v).get('name')} for v in sorted(ids)]
        if what == 'querier':
            return self.read('snooping_queriers', 'snooping_queriers', (dict,list), family='igmp', vlanid=cmd.vid)
        if what == 'lags':
            return self.read('sw_lag_cfg', 'switchConfigLagGroup', (dict,list), lag_group='ALL')
        if what == 'stp':
            return self.read('stp', 'spanningTree', (dict,list))
        if what == 'poe':
            return self.read('poe_config', 'poeConfig|poe_config', (dict,list))
        if what == 'logs':
            logs = self.read('device_log_reader','logReader|log_reader',num_logs=cmd.count)
            return field(logs, 'logs', list)
        if what == 'saved':
            return {'running_matches_startup': self.saved()}
        raise Unavailable('unsupported REST read')

    def vlan(self, vid):
        row = self.read('swcfg_vlan', 'switchConfigVlan', vlanid=vid)
        if positive(row.get('vlanId'), 'VLAN ID') != vid:
            raise InvalidReadback('wrong VLAN returned')
        return row

    def saved(self):
        return settings(config_text(self.call, 'running')) == settings(config_text(self.call, 'startup'))

    def backup(self, destination=None, *, extra=None):
        stamp = datetime.now(timezone.utc)
        if destination is None:
            directory = Path.home() / 'Library/Application Support/NETGEAR AV/backups'
            directory.mkdir(mode=0o700, parents=True, exist_ok=True)
            destination = directory / (self.ip.replace(':','_') + '-' + stamp.strftime('%Y%m%dT%H%M%S%fZ') + '.json')
        obj = {'format': 'netgear-av-switch-config-v1', 'captured': stamp.isoformat(), 'ip': self.ip,
               'model': self.info['model'], 'serial': self.info.get('serialNumber'),
               'running': config_text(self.call, 'running'), 'startup': config_text(self.call, 'startup')}
        if extra:
            obj.update(extra)
        output_json(obj, destination)
        return {'backup': str(destination), 'scope': 'switch running and startup configs; not an Engage site or full AV UI backup'}

    def edit_record(self, reader, key, wanted, path, wrapper, label, *, query=None, ignore=()):
        before = reader()
        if key not in before:
            raise InvalidReadback('required field missing; no write')
        if callable(wanted):
            wanted = wanted(before[key])
        if before[key] == wanted:
            return {'target':label, 'before':before[key], 'after':wanted, 'result':'unchanged'}
        baseline = without(before, ignore)
        if without(reader(), ignore) != baseline:
            raise InvalidReadback('settings changed since initial read; no write')
        changed = dict(baseline, **{key: wanted})
        self.post(path, {wrapper:changed}, label, **(query or {}))
        if without(reader(), ignore) != changed:
            raise InvalidReadback('readback differs from requested setting or unrelated fields changed')
        return {'target':label, 'before':before[key], 'after':wanted, 'result':'verified in running config'}

    def configure(self, cmd):
        self.require_identity()
        if cmd.what in ('name','location'):
            return self.edit_record(lambda:self.read('device_name','deviceName'), cmd.what, cmd.value, 'device_name','deviceName',cmd.what)
        if cmd.what == 'port' and cmd.prop == 'profile':
            return self.assign_profile(cmd)
        if cmd.what == 'port':
            # Preflight every requested port before the first write; no implicit ALL on mutation.
            if cmd.prop == 'poe':
                reader, key, wanted = self.poe, 'enable', toggle(cmd.value)
                path, wrapper, ignore = 'swcfg_poe', 'poePortConfig', ('status', 'currentPower', 'reset')
                required = ('enable', 'powerLimitMode', 'classification', 'powerLimit')
            else:
                reader, key, wanted = self.port_cfg, 'description', cmd.value
                path, wrapper, ignore = 'swcfg_port', 'switchPortConfig', ('linkStatus',)
                required = ('description','portType','adminMode','isPoE','txRate','rtlimitUcast','rtlimitMcast','rtlimitBcast','portVlanId','defVlanPrio')
            for n in cmd.ports:
                row = reader(n)
                if not all(k in row for k in required):
                    raise InvalidReadback('incomplete port configuration; no write')
                if cmd.prop == 'poe' and row.get('reset') not in (None, False):
                    raise InvalidReadback('unexpected PoE reset state; no write')
                if row[key] != wanted:
                    payload = dict(without(row, ignore), **{key: wanted})
                    self.formats.prepare('rest', path, {'portid': n}, {wrapper: payload})
            return [self.edit_record(lambda: reader(n), key, wanted, path, wrapper, f'port {n} {cmd.prop}',
                                     query={'portid': n}, ignore=ignore) for n in cmd.ports]
        if cmd.what == 'vlan':
            vid = cmd.vid; label = f'VLAN {vid}'
            if cmd.prop == 'create':
                ids = vlan_catalog(config_text(self.call, 'running'))
                if vid in ids:
                    existing = self.vlan(vid)
                    if existing.get('name') == cmd.value:
                        return {'target':label, 'result':'already exists'}
                    raise InvalidReadback('VLAN already exists with another name; no write')
                if vlan_catalog(config_text(self.call, 'running')) != ids:
                    raise InvalidReadback('VLAN database changed; no write')
                data = {'vlanId':vid,'name':cmd.value,'igmpConfig':{'igmpState':False}}
                self.post('swcfg_vlan', {'switchConfigVlan':data}, label, vlanid=vid)
                if self.vlan(vid).get('name') != cmd.value or vlan_catalog(config_text(self.call, 'running')) != ids|{vid}:
                    raise InvalidReadback('VLAN creation not verified')
                return {'target':label, 'name':cmd.value, 'result':'created switch VLAN (not an AV profile); running only'}
            if cmd.prop == 'igmp':
                def value(conf):
                    if not isinstance(conf,dict) or type(conf.get('igmpState')) is not bool:
                        raise InvalidReadback('unrecognized per-VLAN IGMP settings')
                    return dict(conf, igmpState=toggle(cmd.value))
                key = 'igmpConfig'
            else:
                value, key = cmd.value, 'name'
            return self.edit_record(lambda:self.vlan(vid),key,value,'swcfg_vlan','switchConfigVlan',label,query={'vlanid':vid})
        raise Unavailable('no supported ConfigAgent management-interface setter; use SSH, not an arbitrary VLAN IP')

    def profile_state(self, av, ports):
        profiles = self.profile_rows(av)
        by_vid = indexed(profiles,'vlanId')
        stats = self.stats()
        if not set(ports) <= stats.keys():
            raise InvalidReadback('unknown physical port')
        vids = set(by_vid) | set(joined(stats.values(), 'vlans')) | vlan_catalog(config_text(self.call, 'running'))
        raw = {str(v): {'vlanMembership':self.member(v)} for v in sorted(vids)}
        sw, avl = layers({'profile/list_ex':{'profileList':profiles}, 'vlan_memberships':raw})
        lag = field(av('sw_lag_cfg_ex', query={'lag_group':'all'}),'switchConfigLagGroup',list)
        for group in lag:
            if not isinstance(group,dict) or not isinstance(group.get('members'),list):
                raise InvalidReadback('unknown LAG membership')
            if set(ports).intersection(positive(n,'LAG member') for n in group['members']):
                raise InvalidReadback('requested port is a LAG member; use an explicit uplink change procedure')
        pvids, port_settings = {}, {}
        for n in ports:
            cfg = self.port_cfg(n)
            if cfg.get('portType') not in (1,2):
                raise InvalidReadback(f'port {n} is not a general/access port')
            peer = stats[n].get('neighborInfo')
            if not isinstance(peer,dict) or not isinstance(peer.get('capabilities'), str):
                raise InvalidReadback(f'port {n}: missing neighbor capability readback')
            if (peer.get('chassisId') or peer.get('name')) and not re.fullmatch(r'station(?: only)?|telephone',peer['capabilities'],re.I):
                raise InvalidReadback(f'port {n} leads to a network device; refusing access-profile reassignment')
            pvids[n] = positive(cfg.get('portVlanId'),'PVID')
            port_settings[n] = without(cfg, ('portVlanId','linkStatus'))
        protected = {'lag_members':{v:field(r['vlanMembership'],'lagMembers',list) for v,r in raw.items()},
                     'port_settings':port_settings,
                     'profile_settings':{v:without(r,('tagged','untagged','assignedPort')) for v,r in by_vid.items()}}
        metadata = {v:(r.get('name'), r.get('profileType')) for v,r in by_vid.items()}
        return sw,avl,pvids,protected,metadata

    def assign_profile(self, cmd):
        with self.av() as av:
            before = self.profile_state(av, cmd.ports)
            sw, avl, pvids, _, meta = before
            matches = [vid for vid,(name,_) in meta.items() if isinstance(name,str) and name.casefold() == cmd.value.casefold()]
            if len(matches) != 1 or not isinstance(meta[matches[0]][1],str) or not meta[matches[0]][1]:
                raise InvalidReadback('profile name absent, ambiguous or missing profileType; no write')
            vid = matches[0]; todo = []
            expected = copy.deepcopy(before)
            for n in cmd.ports:
                if membership(sw,n) != {'tagged':[],'untagged':[pvids[n]]} or membership(avl,n) != membership(sw,n):
                    raise InvalidReadback(f'port {n} has tags, multiple native VLANs, or layer disagreement; no write')
                if pvids[n] == vid:
                    continue
                todo.append(n)
                for table in expected[:2]:
                    del table[pvids[n]][n]; table[vid][n] = 'untagged'
                expected[2][n] = vid
            if todo:
                body = {'portToProfile': {'vlanId': vid, 'profileType': meta[vid][1], 'Untaged': todo}}
                self.formats.prepare('av', 'profile/port', data=body)
                self.before_image = self.backup(extra={'port_profile_before':before})['backup']
                if before != self.profile_state(av, cmd.ports):
                    raise InvalidReadback('port/profile state changed; no write')
                self.post('profile/port', body, 'AV profile assignment', call=av)
                if self.profile_state(av, cmd.ports) != expected:
                    raise InvalidReadback('AV/switch membership, PVID, or protected state differs; no compensating write or save')
            result = {'ports':cmd.ports,'profile':meta[vid][0],'vlan':vid,'result':'verified in running config' if todo else 'unchanged'}
            if self.before_image:
                result['before_image'] = self.before_image
            return result

    def run(self, cmd):
        if cmd.what == 'backup':
            return self.backup(cmd.value)
        self.require_identity()
        if cmd.what == 'save':
            before = settings(config_text(self.call,'running'))
            if before == settings(config_text(self.call,'startup')):
                return {'result':'already saved'}
            if before != settings(config_text(self.call,'running')):
                raise InvalidReadback('running config changed during save preflight')
            self.post('config_copy',{},'save running to startup',directive='rtos')
            if any(settings(config_text(self.call,k)) != before for k in ('startup','running')):
                raise InvalidReadback('running/startup save not verified')
            return {'result':'entire running configuration verified in startup'}
        if cmd.what == 'reboot':
            if not self.saved():
                raise InvalidReadback('unsaved changes; not rebooting')
            self.post('device_reboot',{'deviceReboot':{'afterSecs':2}},'reboot')
            return {'result':'reboot accepted; device return not verified'}
        n = cmd.ports[0]; row = self.poe(n)
        if not row['enable'] or not all(k in row for k in ('classification','powerLimitMode','powerLimit')):
            raise InvalidReadback('PoE disabled or incomplete settings; no cycle')
        data = dict(without(row,('currentPower','status')), reset=True)
        self.post('swcfg_poe',{'poePortConfig':data},f'cycle PoE on port {n}',portid=n)
        return {'port':n,'result':'PoE cycle accepted; endpoint recovery not verified','poe_enabled':self.poe(n)['enable']}
