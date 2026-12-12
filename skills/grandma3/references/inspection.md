# Native inspection

Apply the target and permission checks in [grandma3](../SKILL.md) first. Use the least invasive source that answers the question. Properties, child tables, direct stored content, effective tracking and granted output are different reads.

## Offline XML (Python 3.9+, standard library)

Use a trusted fresh native XML export of the exact object. Record its show, version, active DataPool, object class, number and GUID at export time. Don't infer a slot from a filename or the first nested `No`. For example, a cue number is not a sequence number.

```bash
python3 "$skill/scripts/inspect-data.py" xml "$export_file" --id 7 --id-type 0
```

Omit both filters for the full projection. Multiple files or a directory of `.xml` files are accepted. Filters are exact serialized IDs; `0` denotes ordinary fixture ID type in the 2.5 exports this workflow targets. Check the actual representation for other ID types and subfixtures.

The JSON groups Phaser records and retains MacroLine attributes outside `DependencyExport`. Inspect the source XML for steps, values and links. In particular, follow `Sequence → Cue → Part → PresetData → Phaser` directly. Copied dependencies can contain many unrelated fixtures. Empty projection does **not** prove absence of recipes, other node kinds, tracking or output. Do not execute macro lines.

## Local onPC helper (optional)

`read-live.py` uses Python 3.9+ on macOS, a PTY, the vendor's standard `/Applications` paths, exactly one running local onPC and its matching MA Terminal. It checks the client's connection help. It does not launch onPC, support remote stations or prove which show or login is intended. Confirm independently that only the intended instance is running, the active user and pool are correct, and no other Terminal operation is in progress. Process matching can miss nonstandard installs. Otherwise use a native view or an operator-supplied export.

Start offline. These examples print only the query plan and the documentation topics to verify:

```bash
python3 "$skill/scripts/read-live.py" properties 'Fixture 7' No Name --plan
python3 "$skill/scripts/read-live.py" children 'Macro 2' --plan
python3 "$skill/scripts/read-live.py" export 'Sequence 3' --plan
```

**Only for an authorized read**, replace `--plan` on the required command with `--live --artifact-dir "$private_dir"` after confirming the plan, permissions and version. Use trusted local paths without quotes, control characters or backslashes. The helper executes [bundled property Lua](../scripts/read-properties.lua) and, for child lists and exports, [bundled command Lua](../scripts/read-commands.lua) on the target via `loadfile`. Do not use if that is prohibited, those files are untrusted or the target cannot read them. It writes private logs, plans, results and any exports in a new `read-…` directory. Use narrow numeric selectors and documented property identifiers only.

- **properties**: returns raw and display getter values. `null` is a nil getter, not a zero. `--unique` collapses identical rows; do not use it for identity joins. Reconcile the selected objects, returned rows and active pool. A fixture count may include organizational parents.
- **children**: only for one numeric object. Requires permission for temporary navigation and a verified starting destination of Root. Attempts to restore Root; verify after interruption or error. The native table is display text, not a lossless encoding. Use individual property reads for long or ambiguous fields.
- **export**: obtain permission to write the selected show data locally. The reader reconciles XML GUIDs and counts with the queried inventory. Feed only the resulting export files to the offline reader. This is not a transactional snapshot; reject results if context changed.

On timeouts, missing chunks, conflicting identities or incomplete output, preserve the partial evidence. Do not treat a failed read as an empty selection or retry a possibly completed export blindly. Report exactly which pool, objects, layers and time the evidence covers.
