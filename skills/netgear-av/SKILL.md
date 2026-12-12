---
name: netgear-av
description: >-
  Work with NETGEAR AV Line switches and the Engage Controller: identify the right managed switch, compare port layouts, configure AV profiles, VLANs, trunks, LAGs and PoE, and diagnose blocking ports, multicast/IGMP, firmware or Engage connectivity. Use for M4250, M4300, M4350 and M4500 questions or operations; check model and firmware before choosing an interface. Not for NETGEAR consumer routers, Insight cloud administration, or generic Wi-Fi setup.
---

# NETGEAR AV

For a how-to, design question or saved capture, work offline. Require explicit authorization for the exact live target and effect, including any disruption or save. For a live task, identify the **site, owned switch and requested operation**. An Engage site can show someone else's switches; “mine only” is a real scope limit. Address a switch by its **current literal management IP**. Don't resolve a name, number or alias from an inventory; ask for the IP if it isn't specified. Confirm model, serial where available, firmware and role in the readback. A familiar IP, DHCP server, picture, port label or old port map is not proof of identity. If the target is offline, report it separately; don't substitute another switch.

## Choose access per operation

| Preference | When to use it |
|---|---|
| **1. REST API** | Use the supported API that owns the requested state. Switch **ConfigAgent** reads hardware, VLAN membership, PVID and PoE. For an **Engage profile**, use a profile-aware API that returns the state needed to verify the assignment. A successful ConfigAgent VLAN write is not a profile change. |
| **2. SSH** | Use the switch CLI for unsupported REST operations or an unreliable API readback, e.g. operational queriers, interface counters or per-VLAN spanning tree. Verify the host key and the exact model's CLI syntax. CLI still does not own Engage profile metadata. |
| **3. Direct HTTP(S)** | If needed, use the verified direct AV UI or controller web request with normal authorized access. These app-specific HTTP routes are not a stable REST contract merely because they return JSON. Prefer HTTPS; never send credentials over plaintext. |
| **4. Computer use: Engage** | If the higher interfaces failed or cannot do this task, use the authorized signed-in Engage app: select the correct site, confirm the device, act, then read back. Site export/onboarding may genuinely need this surface. If you cannot access the app, request operator assistance. |

Skip a rung when it cannot do the *requested operation*, not for convenience. Record the specific limitation and use the highest capable rung for each subsequent operation. Wrong identity, lack of permission, a changed certificate or host key are **stop conditions**, not reasons to route around access controls. A timeout after a write is an unknown result: reread before retrying or switching interfaces.

## Use the CLI

Use Python 3.9+ on macOS. Set `skill` to the absolute directory containing this SKILL.md. Define this shorthand in the same shell as the commands; no PATH installation is assumed:

```bash
netgear-av() { python3 "${skill:?}/scripts/netgear_av.py" "$@"; }
netgear-av --help
```

Use `netgear-av show|configure|run switch <IP> …` in Bash or zsh. For example, `netgear-av show switch 192.0.2.10 ports` lists ports on that IP. `configure` changes the named setting; `run` performs an explicit action such as backup or save. New switch models and firmware default to the shared command format. Decide support from the requested operation's readback, not a firmware allowlist. Do not run example writes to discover capabilities. No host lookup or fleet scan.

Before any connection, read the [command reference](references/commands.md) for supported operations, authentication, TLS, model limits and the separate startup save. The [capture helper](references/access.md) remains available for raw selected port/VLAN snapshots and offline comparisons.

## Route the job

- **Change ports, profiles, PoE, uplinks, routing or management addresses:** [change procedure](references/changes.md). Translate intent into a port map; capture affected and protected state; check profile, switch membership **and PVID**; handle persistence explicitly.
- **Engage says “refused” or “waiting”, a port blocks, a VLAN disappears, Dante networks seem mixed, sACN/NDI or AP clients drop:** [diagnostic cases](references/diagnostics.md). Start with the symptom and the observation that distinguishes its likely causes.
- **Onboarding, compatibility, product/manual questions or an unfamiliar API operation:** [access and sources](references/access.md#model-and-source-lookup). Don't generalize an M4250 example to another family. Consult current vendor documentation for missing evidence.

Report a change in operational terms: which identified devices/ports changed, what the readback establishes, whether it survives reboot, and anything unreachable or still unproved. Switch-side forwarding is not a test of the show endpoint.
