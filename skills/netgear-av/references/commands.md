# `netgear-av` commands

`netgear-av <show|configure|run> switch <current-management-IP> ...`

The target is **one literal IP**. There are no switch numbers, names, aliases, hostname/DNS lookups, discovery, site mapping or default targets. The name and serial in output describe what answered. If the operator hasn't supplied an unambiguous IP, ask for it. A profile or VLAN *on that device* may still have a name. No REPL or plan file is needed.

```sh
netgear-av show switch 192.0.2.10
netgear-av show switch 192.0.2.10 ports
netgear-av show switch 192.0.2.10 port 8 profile
netgear-av configure switch 192.0.2.10 port 8 profile NDI
netgear-av run switch 192.0.2.10 save
```

These are examples, not instructions to operate a switch. `configure` changes running state after reading the current value; it doesn't save, silently repair another layer, or change an entire site. `run ... save` explicitly commits the **whole** running config, including pending edits. See the [change procedure](changes.md) for production work.

## `show`

| After `show switch IP` | Result |
|---|---|
| *(nothing)*, `name`, `location`, `ip` | Identity, one property, or the connected IP and VLAN interfaces. The latter does not imply every interface is a management interface. |
| `ports`, `port 8`, `ports 1-4,8` | Port table: label, link, speed, neighbor, untagged AV profile, PVID, switch untagged/tagged memberships and PoE status. Narrow it with `label`, `link`, `speed`, `neighbor`, `profile`, `pvid`, `untagged`, `tagged`, `poe`, or `counters`. |
| `vlans`, `vlan 7`, `vlan 7 querier` | Configured VLANs (including empty ones), one VLAN's physical/LAG membership, or its IGMP querier readback. |
| `neighbors`, `profiles`, `lags`, `stp`, `poe`, `logs 30`, `saved` | LLDP neighbors, device AV profiles, aggregations, spanning tree, PoE budget/config, recent logs, or running/startup agreement. |

The REST port table reads per-VLAN membership for VLANs reported by switch port statistics; it does not equate an allowed-list range with actual tagging. Profile is from the separate AV service, **never guessed** from the VLAN name. `unknown` is not “absent.” `—` is a captured empty list. A numeric firmware speed code is labeled as such when the bit rate isn't established. An explicit `ports speed` request then uses SSH operational status rather than guessing the speed from a different firmware's enum. Append `--json` for structured results, including the source when SSH returns a native CLI readback.

## `configure`

| After `configure switch IP` | Effect |
|---|---|
| `name "Main switch"`, `location "Control room"` | Change the device label/location, preserving the other field. Neither becomes a target alias. |
| `port 8 label "NDI camera"`, `ports 8-10 poe on` | Label a port or enable/disable PoE on explicitly selected ports. These are sequential, not atomic, across a range. |
| `port 8 profile NDI` | Assign an existing, unambiguous device AV profile as the untagged access profile. This is not a trunk editor. Refuses LAG members, trunks, known infrastructure peers or disagreeing initial AV/membership/PVID state. Takes a private before-image, checks for drift, then verifies both layers and the PVID. A discrepancy stops the command; no blind repair or save. |
| `vlan 7 create "Show Control"`, `vlan 7 name "Control"`, `vlan 7 igmp on` | Create a **switch-layer** VLAN, rename an existing VLAN, or change its IGMP setting. Creation doesn't create an Engage profile, enable routing or assign any ports. Use a profile-aware workflow when the site owns the VLAN definition. |
| `ip 192.0.2.20/24` | Move the existing static in-band management address, not an arbitrary SVI/OOB address. Supported on the documented M4250/M4350 SSH CLI: same subnet/prefix and same source VLAN only. Checks the old identity and gateway, detects conflicting config references, sends the change once, then verifies the original SSH host key, serial, new IP/mask and retained gateway at the new IP. No startup save. |

For an IP move, independently verify that the new IP is allocated and outside conflicting DHCP pools, and have recovery access. A silent address is not free by proof. DHCP → static, a new prefix/gateway, OOB moves, stacks with ambiguous identities, or edits which also move DHCP/querier services need a separate cutover plan. A dropped connection after the command is not permission to retry. Hardware/CLI variants that don't supply the required evidence stop without guessing.

## `run`

- `backup [NEW_FILE]`: export running and startup switch configurations to a **new** private JSON file. Default: `~/Library/Application Support/NETGEAR AV/backups/`. Configs may contain credentials. Confirm this directory is approved and private before any default backup or profile edit, which also creates a backup. Don't print or commit the file. It is **not** a vendor AV `.cfg`, an Engage site export, or an automatic restore. Keep a current full AV backup for profile changes.
- `save`: copy the entire running config to startup and check it against the pre-save config, ignoring export comments/headers. Already saved is a no-op.
- `port 8 poe-cycle`: explicitly power-cycle one enabled PoE port. An accepted command isn't proof the attached device recovered.
- `reboot`: request a reboot of this one switch only if running and startup agree. Reports acceptance, not a claim the switch came back.

## Access and setup

Use the shell function in [the skill](../SKILL.md#use-the-cli). Requires Python 3.9+ standard library and macOS OpenSSH (`/usr/bin/ssh`); no daemon or pip install. Password-based SSH needs the bundled `scripts/ssh-askpass` executable. Use `netgear-av --help` for grammar and flags.

- Authorized switch account: `SWITCH_USER` (defaults to `admin`) or `--user`; `SWITCH_PASSWORD` injected securely into the process environment, or a hidden terminal prompt. **No password flag.** To use an available SSH key where supported, leave the password blank. `--expect-serial SERIAL` enforces a known identity. Use it once identified, especially for changes. Do not use the CLI unless any automatic SSH fallback is authorized too.
- HTTPS: system trust or `NETGEAR_CA_FILE` / `--ca-file` with an IP subject alternative name, or an independently verified `NETGEAR_CERT_SHA256` / `--cert-sha256`. There is no insecure mode or automatic certificate enrollment.
- AV profiles: supply the independently trusted device-specific `NETGEAR_AV_CERT_SHA256` / `--av-profile-pin` for the separate AV session. New models/builds use the common profile format unless an operation has a documented exception. Missing optional AV data shows as `unknown` in a general port table; an explicit profile request reports the failure. A trust or authentication failure stops the command. ConfigAgent membership is not a substitute for a profile write.
- SSH: on REST unavailability, supported inventory/port/VLAN/neighbor/STP reads can use the verified switch CLI on the same IP. Management renumbering uses SSH because the referenced ConfigAgent schema has no management-interface setter. SSH requires an independently trusted entry in `known_hosts`, and a key/agent or the normal switch password. It doesn't consult host aliases or auto-accept a key. Denied access, identity changes and failed write verification stop the command. If neither higher rung can perform an operation, use a verified, authenticated direct HTTP(S) surface, then the Engage UI per the skill. The CLI does not automate an open GUI or a controller-wide site export.

## Command compatibility

No entry is needed for a new release. After identification, the CLI uses the common format for each requested operation. It accepts extra read fields but won't copy or discard unfamiliar settings in a full-record write. A profile change still checks both membership layers and the PVID; a write with an uncertain outcome is never replayed in another format.

**When a real wire difference is found:** add one entry to `VARIANTS` in [command_formats.py](../scripts/command_formats.py), keyed by surface, verb and canonical operation (e.g. `('av', 'POST', 'profile/port')`). A `Variant` selects a `Wire` with just the changed relative path, pure `(query, body)` encoder, or GET reply decoder; return the normal internal shape so the existing checks still run. For SSH it selects a command template. Use `None` only for a demonstrated unsupported operation; never infer that from an old manual's missing entry.

Scope a rule by family or exact model. Use numeric **switch firmware**, not the ConfigAgent API version, for optional `since` (inclusive) and `before` (exclusive) tuple bounds. An open upper bound inherits forward. Exact model beats family; within that scope a matching version range beats the unbounded rule. An unrecognized firmware string uses the model/family default or common format. Equally specific overlapping exceptions fail before send. Verify each exception offline against synthetic responses. Don't add a driver per switch, a probe run at startup, or a write to discover support.

Sources: see the [access reference](access.md) for model-specific documentation; NETGEAR [M4250/M4350 CLI Command Reference](https://www.downloads.netgear.com/files/GDC/M4350/M4350_CLI_Manual_EN.pdf), `show version`, `show ip management`, `ip management` and `show interfaces status`.
