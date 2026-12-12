---
name: qlab
description: Inspect and cautiously edit QLab workspaces and cues over OSC. Use for QLab remote workspace inventory, cue creation, naming, timing, targets, ordering, deletion, saving, or playback requests; verify the running version and authorization before acting.
---

# QLab remote workspace work

Read [references/osc-workflow.md](references/osc-workflow.md) before sending any OSC message. If available, use the `osc` skill for shared daemon behavior. QLab's [v5 OSC dictionary](https://qlab.app/docs/v5/scripting/osc-dictionary-v5/) and [v4 dictionary](https://qlab.app/docs/v4/scripting/osc-dictionary-v4/) are authoritative; check the dictionary for the **discovered** major version and each method's access table before a write. Do not infer methods from another version.

## Access and boundaries

- Use an operator-approved OSC client that supports the required framing, argument types and replies. Do not build a replacement transport. Coordinate ownership before using, connecting, disconnecting or stopping a shared client. Never replace another user's connection. QLab uses TCP double-END SLIP on port **53000**; TCP avoids oversized UDP inventory replies. UDP replies go to **53001** by default, not the generic OSC skill's port 8000.
- `/version` and `/workspaces` are read-only discovery. Rediscover the workspace UUID every session. Then explicitly prefix every workspace/cue request with `/workspace/{workspace_uuid}` and address cues by `/cue_id/{cue_uuid}`. Never use implicit workspace routing, display names, cue numbers, `selected`, `active`, `playhead`, or wildcards for changes. QLab 5 broadcasts unprefixed messages to *all* listening workspaces.
- OSC enabled without a passcode does **not** prove edit permission. For a future approved edit, verify the workspace's OSC Access permissions, the selected method's edit permission, and any required `/workspace/{uuid}/connect` authorization; `denied` and `badpass` are stops, not prompts to guess passcodes. Request access through the operator's secure credential workflow; never put passcodes in commands, logs or transcripts if needed.
- Inspecting is distinct from editing. Creation, property changes, reordering, deletion, and saving each require an explicit request for that exact workspace and change. Destructive deletion needs an unambiguous cue UUID and separate explicit approval. Playback or show-control actions (`go`, `start`, `preview`, `pause`, `stop`, `panic`, `reset`, etc.) require separate, explicit authorization; never use them to test connectivity. Do not execute OSC Script cues or arbitrary scripts as a shortcut.

## Safe sequence

1. Coordinate with the client owner. On an available connection, use the read-only examples in the reference to discover version and workspace UUID; check that replies match the requested addresses, parse the JSON string, inspect `status`, `workspace_id`, and `data`, and stop on missing, `error`, or `denied` responses. The CLI's “sent” result is not a QLab acknowledgment.
2. Inspect `/workspace/{uuid}/cueLists` (nested cue dictionaries with `uniqueID`; use `/cueLists/shallow` or `/cueLists/uniqueIDs` for smaller replies). Read `/workspace/{uuid}/cue_id/{cue_uuid}/...` properties and its `/parent` or `/children/uniqueIDs/shallow` as appropriate. Capture before-state and sibling order for any proposed change; verify IDs and types, not just names/numbers.
3. Confirm the intended change and approval; re-read the affected cues/parents immediately before acting. For an approved write, establish the client-scoped acknowledgment policy with `/alwaysReply` as described in the reference. Make one documented change at a time, match the exact `/reply/...` address and JSON `status: ok`, then independently read back the value or parent/child order. Stop on mismatch or concurrent edits; do not blindly retry non-idempotent operations. Save only if explicitly requested, after complete readback.
4. Preserve before-state and replies privately; exclude credentials. Property restoration may be possible using captured values; a reverse move may be possible after confirming current positions. Creation and deletion are not automatically reversible; workspace undo is global and can undo another user's action. Never promise rollback or issue global undo without explicit approval.

File targets are paths resolved on the **remote QLab Mac**, not files on this Mac. OSC can set a documented path but cannot upload assets, inspect the remote filesystem, or guarantee a media file exists. Ask for remote-file access (for example authorized SSH or local operator help) only when the requested change actually needs it; AppleScript is another interface, not a substitute for filesystem access or explicit authorization.
