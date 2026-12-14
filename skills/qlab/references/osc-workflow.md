# QLab OSC: documented operations and local CLI

Sources: [QLab 5 OSC dictionary](https://qlab.app/docs/v5/scripting/osc-dictionary-v5/) ([replies](https://qlab.app/docs/v5/scripting/osc-dictionary-v5/#replies-from-qlab), [workspace messages](https://qlab.app/docs/v5/scripting/osc-dictionary-v5/#workspace-messages), [cue messages](https://qlab.app/docs/v5/scripting/osc-dictionary-v5/#cue-messages)); [QLab 4 OSC dictionary](https://qlab.app/docs/v4/scripting/osc-dictionary-v4/); [QLab 5 OSC Access settings](https://qlab.app/docs/v5/fundamentals/workspace-settings/#the-osc-access-tab). These are method references, **not** evidence that writing was tested. Select the running major version first. In QLab 4, unprefixed workspace methods target the frontmost workspace; in QLab 5, they reach every workspace on the port. Use an explicit UUID prefix in either version.

## Read-only example (only after coordinating use of the shared daemon)

The daemon is already managed by the primary operator; do not start, stop, connect, or disconnect it while another session owns the connection. If a connection is available and its owner authorizes you to establish it, `node /Users/tcj/Code/osc-mcp/dist/cli.js connect tcp-slip QLAB_HOST 53000` selects the documented QLab TCP transport. Otherwise use the established connection. The following commands are reads; replace placeholders with IDs from the replies, never with stale IDs:

```sh
node /Users/tcj/Code/osc-mcp/dist/cli.js send /version
sleep 0.3
node /Users/tcj/Code/osc-mcp/dist/cli.js recv
node /Users/tcj/Code/osc-mcp/dist/cli.js send /workspaces
sleep 0.3
node /Users/tcj/Code/osc-mcp/dist/cli.js recv
node /Users/tcj/Code/osc-mcp/dist/cli.js send /workspace/WORKSPACE_UUID/cueLists
sleep 0.3
node /Users/tcj/Code/osc-mcp/dist/cli.js recv
node /Users/tcj/Code/osc-mcp/dist/cli.js send /workspace/WORKSPACE_UUID/cue_id/CUE_UUID/name
sleep 0.3
node /Users/tcj/Code/osc-mcp/dist/cli.js recv
```

`recv` clears the daemon's shared buffer unless `--no-clear` is used; coordinate consumption, issue one request at a time, and correlate each response. It buffers at most 100 messages. A QLab response is `/reply/{original/address} ["{JSON string}"]`; parse that argument as JSON and require the original `address`, matching workspace ID where present, `status: "ok"`, and expected `data`. `error`, `denied`, no matching reply, ambiguous duplicates, or an unexpected data shape mean stop and investigate. An OSC send succeeding only means it reached the daemon. The v5 status vocabulary includes `ok`, `error`, `denied`. `/workspace/{uuid}/connect` is available if the workspace's permission policy requires it; never guess a passcode.

## Replies for approved mutations

QLab does not reply to every action by default. Before an approved mutation that needs an acknowledgment, read the client-scoped `/alwaysReply` setting, preserve it, and set `/alwaysReply 1` on the same connection; require its matching successful reply. This changes the client's reply policy, not workspace content or playback. Restore the prior policy after the operation if this client still owns the connection. Disabling it with `/alwaysReply 0` may itself produce no reply; verify restoration with a subsequent argument-free `/alwaysReply` query, not by retrying the setter. Check the version's dictionary before using it. See [application messages](https://qlab.app/docs/v5/scripting/osc-dictionary-v5/#application-messages).

An acknowledgment confirms handling, not a transaction or independent proof that a save reached disk. Always verify changed properties or inventory separately. If a save or destructive action has an uncertain outcome, report uncertainty and inspect state instead of blindly retrying.

## Documented v5 methods to check for an approved edit

Every cue property below uses `/workspace/{workspace_uuid}/cue_id/{cue_uuid}/PROPERTY`. QLab documents replacing `/cue/{cue_number}` with `/cue_id/{cue_uuid}` for **all cue messages**. A property called with **no argument** reads; an argument writes only where the version's access table says `read/write` for the client's permission. Read and preserve before-state, confirm the intended type supports the property, perform one write, check reply, and independently read it back.

| Operation | OSC suffix or workspace method | Constraints |
|---|---|---|
| Inventory | `/cueLists`, `/cueLists/shallow`, `/cueLists/uniqueIDs`; cue `/children/uniqueIDs/shallow`, `/parent`, `/uniqueID`, `/type` | Read-only; full cue lists may exceed UDP datagram size. Inspect ordered children of the relevant parent. |
| Create | `/workspace/{uuid}/new {cue_type} [{after_cue_ID} [{cart_row} {cart_column}]]` | Changes selection. Capture returned **new UUID** and use it for all subsequent operations; confirm location with inventory. Cart insertion requires row and column integers. No implicit `selected` follow-up. |
| Name, number, notes | `/name {string}`, `/number {string}`, `/notes {string}` | Check number collision and QLab's string type before changing. Read back by UUID. |
| Timing | `/preWait {number}`, `/postWait {number}`, `/duration {number}` | Duration write only applies when that cue has editable duration. Confirm units and intended cue type. |
| Cue target | `/cueTargetID {cue_uuid}` | Only if cue supports cue targets; target must exist in same workspace. Read current target first. |
| File target | `/fileTarget {remote_path}` | Only if cue supports file targets; read current path first. `none` clears it (do not use casually). Full, tilde, or relative paths are supported; relative paths depend on QLab's working directory. Confirm file existence separately on remote Mac. |
| Reorder or reparent | `/workspace/{uuid}/move/{cue_uuid} {new_index} [{new_parent_uuid}]` | Capture original parent, index and sibling UUID order. Parent argument is a string. Inspect returned `parent_cue_id`/`index`, then re-read both affected parents. A move is not a transactional batch. |
| Delete | `/workspace/{uuid}/delete_id/{cue_uuid}` | Destructive, explicitly approved only. Preserve full target and relevant parent state; verify disappearance from inventory. Never use `/delete/selected`, `/delete/active`, or cue numbers. |
| Save | `/workspace/{uuid}/save` | Persists all pending changes in that workspace, including others' changes. Explicit authorization and final readback first. No automatic save. |

The CLI `send` converts every argument with `Number()` when possible, even a quoted numeric-looking string (`"001"` → number `1`) or empty string (`""` → number `0`). OSC quoting in the shell does **not** force a string type. Do not use this CLI's `send` argument parser for edits that require preserving such strings or sending an empty string. The existing daemon's documented newline-delimited JSON Unix-socket interface preserves JSON string arguments: a `send` request with `params.args: ["102"]` was verified to renumber a cue using the same OSC connection, without a replacement transport. Inspect `~/Code/osc-mcp/src/daemon.ts` before using that interface; log requests and correlate replies. Do not silently alter argument types. UUIDs and ordinary nonnumeric names stay strings. Confirm the value and type in the returned QLab data.

Do not treat `/workspace/{uuid}/undo` as targeted rollback: it undoes the latest action in a shared workspace, possibly someone else's. Creation of this skill was read-only. Subsequently, an explicitly authorized cue-number edit from `101` to `102` succeeded in Lapland USA on QLab 5.6.3 using the existing daemon JSON interface, with UUID-targeted readback. Name and parent remained unchanged; no playback or explicit save was sent. Evidence: `~/chatting/artifacts/qlab-renumber-101-to-102/`. Other write operations remain untested.
