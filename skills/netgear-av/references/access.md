# Access and captures

## Direct switch REST

The locally supplied **M4250 ConfigAgent 2.0.0.112** contract uses HTTPS on `:8443/api/v1`. A normal switch login is `POST /login` with a `login` object containing `username` and `password`; subsequent requests use the bearer token from `login.token`. End with `POST /logout`. Keep the token in process memory. HTTP 200 alone isn't success: check the device `resp` status/code when present and validate the expected object and identifiers. An actual switch returned `deviceInfo` where the schema said `device_info`.

`switch_read.py` consolidates the read-only portion of the prior scan/apply clients. By default it makes one ConfigAgent login to one explicit device, reads identity before other data, and does not change configuration. Start with identity only. For an identified switch, this example checks physical port 4 against VLANs 1 and 3, retrieves PoE and LLDP, and saves a private snapshot. Substitute the actual port/VLANs; omit `--poe` for a non-PoE port. `--out` requires a new path in an existing private job directory.

```sh
skill="$HOME/.pi/agent/skills/netgear-av"
python3 "$skill/scripts/switch_read.py" "$SWITCH_IP" --user "$SWITCH_USER" \
  --expect-serial "$SWITCH_SERIAL" --port 4 --vlan 1 --vlan 3 --poe --lldp \
  --out "$JOB_DIR/switch-before.json"
python3 "$skill/scripts/port_layers.py" "$JOB_DIR/switch-before.json" --port 4
```

- **Trust:** system CA validation against the literal IP is the default (`$SWITCH_IP` must be an address, not a name). For a known private CA or matching self-signed certificate, use `--ca-file /path/to/trusted.pem`. For a factory certificate without a usable DNS/IP name, `--cert-sha256 HEX` pins the exact leaf on **every** connection before sending HTTP. Obtain its SHA-256 fingerprint independently (e.g. a known, trusted provisioning record); a fingerprint from the same unverified connection proves nothing. Stop on an unexpected change. No `-k`, automatic enrollment or redirects.
- **Credentials:** use the authorized *device* account, not an assumed controller login. `SWITCH_PASSWORD` is an optional runtime input, not a preinstalled secret. Without it, run interactively for a hidden prompt. Never put a password or bearer token on the command line, log it, or recover one from an Engage ZIP. An authorized operator can supply a new credential through the normal secrets workflow.
- **Scope:** both `--port` and `--vlan` are repeatable. Listing two VLANs does not establish that a port belongs to no others. A read failure aborts rather than emitting a successful-looking partial snapshot. If logout can't be confirmed it warns; don't repeatedly log in. If a model omits the serial in `device_info` (seen on an M4300 capture), the helper refuses to infer it; obtain identity and the needed state via a capable rung.

Other useful **GETs** in the reference below are relative to `/api/v1/`. These aren't all issued by the helper. Match parameter names, response fields and supported methods to the target's contract.

| Question | Read |
|---|---|
| What is connected, and where? | `device_info`, `device_name`, `lldp_remote_devices`; `swcfg_port?portid=N` for port configuration/PVID |
| What is tagged on VLAN V? | `swcfg_vlan_membership?vlanid=V` (`portMembers` vs `lagMembers`); `dot1q_sw_port_config?interface=N` for port mode/native/allowed lists. An allowed range is not a list of actually assigned VLANs. |
| Is a port up, erroring or powered? | `sw_portstats?portid=N`, `swcfg_poe?portid=N`; `device_log_reader?num_logs=N` for a bounded log window |
| What do the saved settings prove? | `config_file_compare?directive=rtos` compares running/startup. `device_config?file=running-config` and `file=startup-config` are config-layer exports, **not** full AV profile backups. Treat contents as sensitive. |

## Profile and controller access

Three things used in past jobs were called “the API.” Distinguish them:

- **ConfigAgent** on the switch, above. Good for actual port/VLAN/PoE state. The supplied spec has no Engage profile objects.
- **Switch AV UI/profile service.** On the November FOH units, a separate HTTPS service on `:4443` returned `profile/list_ex` with `profileList[].vlanId`, `tagged`, `untagged`. This is historical read evidence, not a public contract for every switch. Its authentication and identifiers are not interchangeable with ConfigAgent's. Confirm support and authority for the exact operation; the [vendor's AVUI backup guidance](https://community.netgear.com/discussions/en-business-pro-av-over-ip-switches/m4350---avui-download-config-vs-mainui-maintenance--export/2387280) is not documentation for arbitrary profile writes.
- **Engage controller-local HTTP.** In a separate job the frontend sent requests to the controller, which in turn contacted the switches. Confirm the local service, site, device and live/snapshot provenance; don't treat a cached device list or a site template as the switch's current state. Without a supported REST contract this is the **HTTP rung**, not a reason to skip SSH when SSH can do the job. Use only normal authenticated requests verified for that installed version; don't replay historical writes or assume a stable local port. If a required app-only action has no verified request, use Engage computer use instead.

**Optional live profile read:** the November captures on an M4250-26G4XF-PoE+ running 13.0.6.8 are evidence for the common format, not a support limit. For the standalone capture, keep `--expect-serial` and add `--av-profile-pin "$AV_LEAF_SHA256"` when the task needs the AV layer. Verify the device-specific `:4443` leaf independently and use an account authorized on that service. After checking the REST identity, the helper opens a separate AV session, validates the returned VLAN and tagged/untagged port lists, and logs out. It doesn't forward the bearer, search for other endpoints or make profile writes. Both the CLI and capture helper use the same [command-format rules](commands.md#command-compatibility). An unavailable or unrecognized requested profile read is reported as such; it is not an empty profile list.

## Compare saved port layers

`port_layers.py` has **no network path**. Feed it `switch_read.py` JSON or the historical `netgear-foh-live-comparison-2026-11-09/live-scan.json` array. In a multi-device capture, `--serial` selects actual hardware; without it each device is reported separately. It compares **physical** ports, not LAG interfaces.

```sh
python3 "$skill/scripts/port_layers.py" "$CAPTURE" --serial "$SWITCH_SERIAL" --port 29
```

Read `pvid` as ingress classification, `switch` as egress membership on the VLANs read, and `av` as the captured AV profile's assignment. `mismatch_vlans` compares only `cross_checked_vlans`: `[]` means equal **on that set**; `null` means not comparable. `pvid_egress: null` means the PVID's membership wasn't captured. A direct-only snapshot therefore cannot establish AV agreement. If the legacy array has identity-only peers they're labeled, not reported as inspected ports. Mismatches are observations to investigate, not repair instructions.

## Model and source lookup

- **Switch REST schemas:** `~/Downloads/M4250 REST-API Documentation/m4250_swagger.yaml` (ConfigAgent 2.0.0.112) and `~/Downloads/M4300 REST-API Documentation/m4300_configagent_2_0_0_59.yaml` (2.0.0.59). Compare the operation in `paths` and `components/schemas`, then check actual readback. Our North M4300 served config exports absent from the older spec; omission isn't a reason to disable a command. These vendor files aren't runtime dependencies.
- **[Engage Controller User Manual](https://www.downloads.netgear.com/files/GDC/NETGEAR_Engage/Engage_Controller_UM.pdf)** (March 2026, 202-12623-11): discovery/onboarding pp. 22 onward; device backups p. 73; profile assignment pp. 118, 133–142; Auto-Trunk/LAG pp. 157–159; VLAN Routing Planner p. 172; logs p. 217; site export p. 231. Local copy: `~/Code/notes/resources/netgear/Engage_Controller_UM.pdf`.
- **Initial access:** use DHCP leases/known management addresses or the identified OOB interface. Regular VLAN 1 and OOB/service ports are different; a console jack is not OOB. For a factory-fresh unit see the [NETGEAR IP guide](https://kb.netgear.com/000068389/How-How-do-I-find-the-IP-address-of-my-NETGEAR-fully-managed-switch) and local **Netgear AV Switch Quickstart** for DHCP timeouts, fallback addresses and the M4500 exception. Verify SKU/firmware before applying defaults; don't factory-reset an already configured switch to discover it. Onboarding can install firmware/reboot; enabling controller DHCP on a live site is not a discovery step.
- **[ProAV Configuration Example Guide](https://www.downloads.netgear.com/files/ProAV/Configuration_Example_Guide_ProAV_Installations.pdf):** network profiles/limits pp. 11–14, routing pp. 24–38, LAG/stack redundancy p. 53 onward, multicast/queriers pp. 65–74. Local text: `~/Code/notes/tiddlers/ref/netgear-proav-config-guide.md`. For support/commands consult the exact [M4250 AV manual](https://www.downloads.netgear.com/files/GDC/M4250/M4250_AV_UM_EN.pdf), [M4250 CLI](https://www.downloads.netgear.com/files/GDC/M4250/M4250_CLI_EN.pdf) or [M4300 CLI](https://www.downloads.netgear.com/files/GDC/M4300/M4300-M4300-96X_CLI_EN.pdf), not another family's syntax. Notebook **Netgear AV Switch Lines** and **Netgear AV PDFs** index model/guide questions; use `production-reference` for the current authoritative manual when needed.
