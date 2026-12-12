---
name: disguise
description: >-
  Work with Disguise Designer (d3) media servers and shows. Use to find the
  Director or Solo instance, connect to d3 over the network, inspect session
  roles, server health, tracks, cues, set lists or transports, troubleshoot
  Designer OSC input and output, or make authorized show edits with the
  Designer HTTP/Python APIs. Not for Disguise Cloud account management.
---

# Disguise Designer (d3)

Use authorized HTTP GETs to identify and inspect the running show. Use the project's configured OSC path for external cueing. For editing, prefer a purpose-built API endpoint or Designer's UI; use Designer Python only when the task needs the project object model.

## Find and verify the target

1. Use the operator-provided endpoint if known. If the named show's address or OSC wiring is missing, ask the operator for the current setup and authorization before discovery. Do not reuse another show's IPs, ports, or cue numbers as defaults.
2. With permission on the trusted show network, browse DNS-SD on macOS. Resolve the instance for the intended show, then resolve the returned hostname. These commands keep running; stop each once you have the result.

   ```bash
   dns-sd -B _d3director._tcp local.
   dns-sd -L 'INSTANCE_FROM_BROWSE' _d3director._tcp local.
   dns-sd -G v4 'HOSTNAME_FROM_LOOKUP.local.'
   ```

   `_d3director._tcp` advertises sessions; `_d3host._tcp` advertises machines running d3service and does not identify the current Director. Use the resolved port (HTTP usually uses TCP `80`). With multiple advertised IPs, choose the one on the intended show subnet/NIC. No mDNS reply is not proof the server is down: check the Mac's route/VLAN, ask for the address, or use the known show endpoint instead of sweeping the subnet.
3. With Bash, curl and jq, use the [HTTP read helper](references/designer-api.md#read-the-session) for `session/status/session` and `session/status/project`. Match the Director hostname (or `isRunningSolo` on the intended machine), project, and Designer version before acting. Session behavior may have changed after a failover. If only a machine-level endpoint works, verify Designer is running and that you reached the right instance.

## Choose the interface

| Task | Procedure |
|---|---|
| Inspect roles, health, tracks, annotations, engaged transports or current playback | [Designer HTTP API](references/designer-api.md). A set list is not proof of what's loaded. |
| Edit a note, inspect a project object, or change Designer configuration | [API writes and in-Designer Python](references/designer-api.md#write-only-the-requested-change); check the installed build's capabilities first. |
| Send/receive OSC, diagnose a cue or build a return test | [OSC cueing and round trips](references/osc.md). Use an authorized OSC client and the receiving device's manual. If available, consult the `osc` or `grandma3` skill as applicable. |
| Product behavior outside these workflows | Consult the [Designer User Guide](https://help.disguise.one/designer/) and the docs for the installed build. |

Use **d3Manager → Help → Open API Documentation** for the installed API reference; the HTTP root may be Plugin Launcher, not Swagger. Use authorized access only. Never expose Designer APIs or show-control OSC outside the trusted network.

## On a show

- Inspect first. Connectivity is not permission to send a cue, arm a transport, change the active group, edit or save the show, or change an output. Confirm the exact target and effect when the request hasn't made them unambiguous.
- For consequential edits, prefer a show copy and keep a recoverable pre-edit project backup. Preserve unrelated tracks, shared devices, and transports. Before a live edit, recheck the current project, resource identity, and expected state. If an essential change goes outside the authorized scope, stop at that boundary.
- After an authorized change, read back the specific object or effect. If a write or cue send times out or returns an unclear result, inspect what landed before retrying; do not blindly replay it.
