# Designer HTTP and Python APIs

- [Read the session](#read-the-session)
- [Write only the requested change](#write-only-the-requested-change)
- [Read or edit Designer objects with Python](#read-or-edit-designer-objects-with-python)

Use the installed API docs in **d3Manager → Help → Open API Documentation** to settle version differences. Public references: [API overview](https://developer.disguise.one/api/introduction/), [DNS-SD discovery](https://developer.disguise.one/api/discovery/), [Session Status](https://developer.disguise.one/api/session/status/), and [Transport](https://developer.disguise.one/api/session/transport/).

## Read the session

`/api/service/...` is served by d3service and can work when Designer is closed. `/api/session/...` needs a running Designer session; use the confirmed Director or the intended Solo instance for show work. Set `D3_URL` explicitly to the verified HTTP origin, including the port if non-default. This Bash helper takes a path relative to `/api/`; define and use it in the same shell.

```bash
d3_get() (
  set -o pipefail
  : "${D3_URL:?Set D3_URL to the verified Designer HTTP origin}"
  curl --noproxy '*' --connect-timeout 3 --max-time 8 -fsS "${D3_URL%/}/api/$1" |
    jq -e 'if .status.code == 0 then . else error(.status.message // "Missing Designer API status") end'
)

d3_get session/status/session
d3_get session/status/project
```

Check the HTTP result **and** JSON `.status.code` (`0` is success). A timeout may be the route/NIC/port; an HTML page or a missing route is not a valid response. If the machine is reachable but a Session request fails, check the advertised port, running project, and installed docs before trying other methods. These GETs are snapshots, not a polling loop; see the vendor's [Live Update recommendation](https://developer.disguise.one/api/introduction/#recommended-use-live-update-instead-of-polling-rest-apis) for continuous monitoring.

| GET path after `/api/` | What to inspect |
|---|---|
| `session/status/session` | `.result`: `director.hostname`, `actors`, `understudies`, `isRunningSolo`, `isDirectorDedicated`. |
| `session/status/project` | `.result.projectPath` and `.result.version` for the running project and build. |
| `session/status/health`, `session/status/notifications` | `.result[]` per machine; check health and alerts, not just HTTP reachability. |
| `session/transport/activetransport` | `.result[]` for selected transport, or members of the selected MultiTransport. Read `engaged`, `playmode`, `currentTrack`, `setList`, and `receivingTimecode`. |
| `session/transport/transports` | `.transports[]` and `.multitransports[]` at the top level, **not** `.result`. Useful for seeing which managers are assigned to each group and what is actually loaded. |
| `session/transport/tracks`, `session/transport/setlists` | `.result[]` for names/UIDs and set-list membership. An assigned track can differ from `currentTrack`. |
| `session/transport/annotations?uid=TRACK_UID` | `.result.annotations`: tags (including cues), track notes, and sections. |

Keep UIDs as strings (they are 64-bit and may lose precision as JSON numbers in clients). Get the UID from the running project; do not build it from a name. API object names may be lowercased or differ from the operator's label.

## Write only the requested change

For an existing **named note resource** (not a timeline annotation), check the installed Notes schema before proceeding. Don't make a production write just to test access.

1. List `GET /api/session/notes`, select an unambiguous resource, then `GET /api/session/note?uid=NOTE_UID`. Capture `.result.note` (UID and name) and `.result.text` exactly, including an empty string.
2. If authorized, send JSON `{"note":{"uid":"NOTE_UID","name":"EXISTING_NAME"},"text":"NEW_TEXT"}` to `POST /api/session/note` with `Content-Type: application/json`. Build JSON with an encoder. See the [Notes schema in the session spec](https://developer.disguise.one/specs/session.swagger.json).
3. Check HTTP and API status, then repeat the GET by UID. For an explicitly temporary change, restore the captured text only if the note still contains what you wrote; verify the restore with another GET. If someone else changed it, don't overwrite them.

For transport actions, consult the installed action schema: some expect a list of locators, others wrap the locator with action-specific fields. Confirm the exact manager, cue or frame, play mode, group membership, and resulting output before issuing an authorized action. Do not substitute a MultiTransport for a single manager. Check the resulting state of that manager rather than assuming a successful response proves a cue ran.

## Read or edit Designer objects with Python

Use during programming, on a show copy when practical. The documented [`POST /api/session/python/execute`](https://developer.disguise.one/python-api/execution-api/) runs on Designer's main thread in embedded **Python 2.7** on builds with that runtime, not the client's Python. Verify the runtime first. Do not use it during a performance, as a poll, or as a recurring OSC bridge. Use only reviewed Designer scripts on the authorized session. `d3` types and globals (`state`, `resourceManager`, etc.) are injected into the one-shot script's function scope; don't add `from d3 import *` there.

Example: inspect inbound OSC bindings for **one** Transport Manager when GETs don't expose the binding. Put this code in a local file, replacing `TARGET_UID` with the UID from `session/transport/transports`.

```python
target_uid = "TARGET_UID"
manager = next((m for m in resourceManager.allResources(TransportManager)
                if str(m.uid) == target_uid), None)
if manager is None:
    raise ValueError("Expected Transport Manager not found")

for event in manager.remote_transports:
    if isinstance(event, EventTransportOSC):
        device = event.osc_device
        print("{}: {} (receive port {})".format(
            event.description, event.cue, device.receivePort if device else "not bound"))
```

Set `D3_SCRIPT` to the path of the reviewed file. Expected output is one line per matching binding in `pythonLog`; no lines means no `EventTransportOSC` in that manager’s `remote_transports`, not proof that the show has no OSC.

```bash
(
  set -o pipefail
  : "${D3_URL:?Set D3_URL to the verified Designer HTTP origin}"
  jq -nc --rawfile script "${D3_SCRIPT:?Set D3_SCRIPT to the reviewed script path}" '{script: $script}' |
    curl --noproxy '*' --connect-timeout 3 --max-time 12 -fsS -H 'Content-Type: application/json' \
      --data-binary @- "${D3_URL%/}/api/session/python/execute" |
    jq -er 'if .status.code == 0 then .pythonLog else error(.status.message // "Missing Designer API status") end'
)
```

- For returning structured data, use JSON-serializable values and decode `returnValue` as JSON; `pythonLog` contains prints, and `d3Log` may include unrelated app messages. For outbound timeline OSC, inspect the target track's `getLeafLayers(OscControlModule)` and read its `command`, `osc device`, and `auto resend` sequences on the installed build.
- For an authorized edit, guard on the expected project, object UID/path, and current value in the script. Read the [resource guide](https://developer.disguise.one/python-api/guides/resources/): `markDirty(resource)` before mutation, then, only if saving is authorized, use the documented save method (typically `saveOnDelete()` on the named resource or nearest named parent). Use the [track and sequencing guide](https://developer.disguise.one/python-api/guides/track-and-sequencing/) and [transports guide](https://developer.disguise.one/python-api/guides/transports/) instead of copying numeric enum values or resource paths from another build.
- Don't assume undo covered a timed-out or partially saved operation. Inspect with a separate read before retrying or applying a rollback. If the version lacks the needed API, use Designer's UI with the operator or ask for an appropriate show copy; don't experiment on the running show.
