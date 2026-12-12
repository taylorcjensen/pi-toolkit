"""Operation-local wire formats. No discovery, I/O, external configuration or retries."""
from copy import deepcopy
from dataclasses import dataclass
import re
from typing import Callable, Optional

from readback import InvalidReadback, Unavailable, check_status


def _trim(parts):
    while len(parts) > 1 and parts[-1] == 0:
        parts = parts[:-1]
    return parts


@dataclass(frozen=True)
class Wire:
    """Translate a relative endpoint, (query, body), or successful GET reply, not the transport."""
    path: Optional[str] = None
    encode: Optional[Callable] = None
    decode: Optional[Callable] = None


@dataclass(frozen=True)
class Variant:
    # use=None means there is affirmative evidence this operation is unsupported.
    use: object
    family: str = ''
    model: str = ''
    since: tuple = ()   # inclusive numeric switch firmware, NOT ConfigAgent version
    before: tuple = ()  # exclusive; omit for inheritance by newer firmware

    def __post_init__(self):
        for bound in (self.since, self.before):
            if not isinstance(bound, tuple) or any(type(n) is not int or n < 0 for n in bound):
                raise ValueError('firmware bounds must be tuples of nonnegative integers')
        if (self.since or self.before) and not (self.model or self.family):
            raise ValueError('scope switch firmware bounds to a model or family')
        if self.since and self.before and _trim(self.since) >= _trim(self.before):
            raise ValueError('empty firmware range')


# Enter exceptions here ONLY with documentation or captured evidence. REST and AV
# currently share their respective defaults across models; no API allowlist is needed.
# These existing SSH exceptions have no safe generic spelling (stack port / in-band move).
_MOVE = 'ip management vlan {vid} {address} {mask}'
VARIANTS = {
    ('ssh', 'SHOW', 'physical-port'): (Variant('show interfaces status 0/{port}', family='M4250'),),
    ('ssh', 'CONFIGURE', 'management-ip'): (Variant(_MOVE, family='M4250'), Variant(_MOVE, family='M4350')),
}
_COMMON = Wire()

# Only commands that construct a POST by copying a GET record need this check.
# Fields match the M4250/M4300 ConfigAgent schemas, excluding read-only/action fields
# stripped by the caller. Don't echo a future field or erase it by omission.
_RECORDS = {
    'device_name': ('deviceName', 'name location'),
    'swcfg_port': ('switchPortConfig', 'ID description portType adminMode portSpeed duplexMode linkTrap maxFrameSize isPoE txRate rtlimitUcast rtlimitMcast rtlimitBcast portVlanId defVlanPrio scheduleName'),
    'swcfg_poe': ('poePortConfig', 'portid enable powerLimitMode classification powerLimit reset'),
    'swcfg_vlan': ('switchConfigVlan', 'vlanId name voiceVlanState autoVoipState autoVideoState igmpConfig'),
}
_CHILDREN = {**dict.fromkeys(('rtlimitUcast', 'rtlimitMcast', 'rtlimitBcast'), ('status', 'threshold')),
             'igmpConfig': ('igmpState',)}


def _check_record(path, data):
    if path not in _RECORDS:
        return
    wrapper, keys = _RECORDS[path]
    row = data.get(wrapper) if isinstance(data, dict) else None
    if not isinstance(row, dict) or set(data) != {wrapper} or row.keys() - keys.split():
        raise Unavailable(f'{path}: unrecognized full-record settings; refusing to send or discard them')
    for key, value in row.items():
        if key in _CHILDREN:
            if isinstance(value, dict) and not (value.keys() - _CHILDREN[key]) and not any(isinstance(v, (list, dict)) for v in value.values()):
                continue
        elif not isinstance(value, (list, dict)):
            continue
        raise Unavailable(f'{path}: unrecognized {key} settings; refusing full-record write')


class CommandFormats:
    def __init__(self, model='', firmware='', *, description=''):
        self.model = model.strip().casefold()
        series = re.search(r'(?<![a-z0-9])m[0-9]{4}(?![a-z0-9])', self.model + ' ' + description.casefold())
        self.family = series[0] if series else ''
        v = re.fullmatch(r'[vV]?([0-9]{1,9}(?:\.[0-9]{1,9}){0,7})', firmware.strip())
        # A future or vendor-suffixed spelling is not evidence for a numeric-range exception.
        self.release = _trim(tuple(map(int, v[1].split('.')))) if v else None

    def select(self, operation, default):
        matches = []
        for v in VARIANTS.get(operation, ()):
            if (v.model and v.model.casefold() != self.model) or (v.family and v.family.casefold() != self.family):
                continue
            if v.since and (self.release is None or self.release < _trim(v.since)):
                continue
            if v.before and (self.release is None or self.release >= _trim(v.before)):
                continue
            rank = (2 if v.model else 1 if v.family else 0, bool(v.since or v.before))
            matches.append((rank, v.use))
        if not matches:
            return default
        best = max(rank for rank, _ in matches)
        chosen = [use for rank, use in matches if rank == best]
        if len(chosen) != 1:
            raise InvalidReadback('overlapping command format rules: ' + ' '.join(operation))
        if chosen[0] is None:
            raise Unavailable('unsupported command format for this device: ' + ' '.join(operation))
        return chosen[0]

    def prepare(self, surface, path, query=None, data=None):
        """Select and validate without I/O; also usable for multi-port preflight."""
        method = 'GET' if data is None else 'POST'
        wire = self.select((surface, method, path), _COMMON)
        if not isinstance(wire, Wire):
            raise InvalidReadback('API command variant must supply a Wire format')
        if wire.encode:
            try:
                query, data = wire.encode(deepcopy(query), deepcopy(data))
            except (KeyError, IndexError, TypeError) as exc:
                raise Unavailable(f'{path}: inputs do not match the selected command format') from exc
        elif surface == 'rest' and method == 'POST':
            _check_record(path, data)
        if (data is None) != (method == 'GET') or (wire.decode and method != 'GET'):
            raise InvalidReadback('a command format cannot change the HTTP method or replace a write acknowledgement')
        endpoint = wire.path or path
        if not re.fullmatch(r'[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*', endpoint):
            raise InvalidReadback('expected a relative API endpoint, not a URL or query')
        kwargs = {}
        if query is not None:
            kwargs['query'] = query
        if data is not None:
            kwargs['data'] = data
        return endpoint, kwargs, wire.decode

    def bind(self, surface, send):
        """Bind AFTER authenticated identification. A call sends at most one request."""
        def call(path, *, query=None, data=None, on_send=None):
            endpoint, kwargs, decode = self.prepare(surface, path, query, data)
            if on_send is not None:
                on_send()  # Only now might a write have reached the switch.
            reply = send(endpoint, **kwargs)
            check_status(reply)  # Never turn an auth/device error into a compatible read.
            if decode:
                try:
                    reply = decode(reply)
                except (KeyError, IndexError, TypeError) as exc:
                    raise Unavailable(f'{path}: reply does not match the selected command format') from exc
                check_status(reply)
            return reply
        return call
