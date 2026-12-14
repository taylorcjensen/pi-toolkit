---
name: grandma3
description: Work with grandMA3 consoles and onPC—inspect live shows through gma3-mcp or MA Terminal, set requested fixture levels, diagnose patch/programmer/output issues, write Lua plugins, and create plot-based layouts or magic sheets. Basic connection and commands are here; task-specific topics cover programming, playback, patch, networks, plugins, layouts and recovery, loading only when needed. Not grandMA2. Use mvr separately for MVR/GDTF archive work.
---

# grandMA3

This is the common operating contract for all grandMA3 work. Bundled paths are relative to `~/.pi/agent/skills/grandma3/`. Load only the topic needed for the task; if entering a topic directly, load this page once first. Reuse instructions already in context. Do not search the notebook merely because chat history is missing.

## Choose the task and target

- General how-to and concept questions need documentation, not a console connection. Offline artwork or plugin authoring also needs no connection.
- **Questions about a particular cue, fixture or other show object assume current live state**, even when phrased as “explain”, “what” or “are”. Inspect the actual show data. An attached screenshot can locate a symptom or target; it does not replace reading the cue or object. Use a historical/export-only scope only when explicitly requested.
- Default live work to the active local station unless a remote device is specified. If several local onPC instances are running, ask which one. If none is running, directly target a remote instance only when it is known and expected in this context; otherwise ask for the endpoint. Do not launch onPC or choose an unrelated show as a fallback.
- If there is no objective in the conversation, ask what the operator needs; do not connect or invent a test.

## Examples and manual lookup

**Use an example or procedure already explained in this skill, a loaded topic, or documentation already read without rereading the manual.** Substitute the requested IDs and values within its stated scope and version. Examples are not startup scripts, current show facts, or permission to replay historical actions.

**Anything not explained requires confirmation in the manual before use.** This includes new commands, options, flags, selectors, argument combinations, object types, API calls, return interpretations, or a different use of a familiar command. Never assume how it will work or infer behavior from a similar command. A version change or conflicting result also requires checking the affected behavior.

For that lookup:

1. Read [the lookup guide](references/manual.md) when needed, then retrieve the complete relevant command, object or API topics—not search snippets. Check syntax, target resolution, effects, return shape and meaning. The guide itself is not the manual.
2. Match the actual target's release. The default local archive is **2.5**, not universal documentation; select the matching branch with `manual.py --version` or use the matching official site. Reuse known station/version context. See [version discipline](references/versions.md) for provenance and observed discrepancies.
3. If an extraction omits a detail, read the original archived HTML or matching official web page. Use the archived OCR for straightforward screenshot text. Read the original image when layout, colors, icons, or ambiguous text or cell alignment matters. Resolve client/API gaps with the matching Terminal's help or the target's `HelpLua`/API Description. Do not experiment with command variants to discover their effects or treat an incomplete lookup as proof a capability is unavailable.
4. Cite official URLs for manual claims and actual live evidence for show claims. If the behavior remains unconfirmed, state the specific gap rather than guessing.

To refresh or add a version of the offline manual, follow the [archive builder and installation guide](scripts/manual-archive/README.md). Build and inspect a fresh candidate before replacing the matching branch in `data/manual/`. Ordinary lookups never refresh the archive.

## Scope and target

The Terminal can change real stage output and shared show data. Act only on the requested station, user, fixtures, and effects.

- **Inspection is not permission to edit show content.** The specific setup exception is installing and starting our MCP bridge in a writable show as described below. Use an explicit inspection function; an object's bare command can run or select it. Lua is not inherently read-only. Temporary command-line navigation is permitted for inspection, but restore the starting destination. Do not execute stored commands, macros or plugin bodies encountered as data.
- Reuse verified station/user/target context. For a newly connected local session and an authorized single-fixture level request, a connected prompt and `List Fixture <ID>` establish sufficient target context. Don't rediscover the show name or list ownership on every command. Resolve a specifically requested show/station or conflicting live evidence before acting.
- Keep unrelated programmer values. An intensity request does not authorize `Clear`, `ClearAll`, cue playback, color/shutter/position changes, parking, patch edits, or saving the show. “Turn on” means the scoped Full command, not permission to rebuild a look.
- Stop on locks or access conflicts. Do not use `DropOwnership`, direct Lua writes, or another route to bypass them. Before patch/property mutations, read the ownership procedure in [console diagnostics](references/console-diagnostics.md#patch-mutations-ownership-scope-verification).
- For authorized commands that support `/NC` (`/NoConfirmation`), include it on the command itself on the first attempt to avoid headless confirmation dialogs. It does not authorize a broader effect, override cancellation or resolve a material choice. Don't append it to `List` or `Lua`. Read [console operations](references/console-operations.md#temporary-programmer-staging) before temporary staging.

- **Bind fixed targets in stored commands by handle unless the operator specifies otherwise.** For example, a cue assigned to run a particular macro should follow that macro if it moves or is renamed, not follow its old slot. Resolve and verify the handle in the destination show using [Macros and stored commands](topics/grandma3-macros-commands/SKILL.md#bind-fixed-targets-by-handle). Preserve deliberately dynamic targets and use native object assignments where the property already stores a reference.

## Inspect and report

**Use MCP first for structured inspection on our local onPC.** This includes stored cue values, cue diffs, preset usage, patch inventory, programmer values and granted output. If the bridge is missing or stopped in a writable show we administer, [install or start it](#install-the-bridge-plugin) and continue without asking for separate approval. In a strict read-only or guest environment, do not install or start it; use the native inspection that the environment permits.

Discover `gma3` with `describeNamespace('gma3')` in `codemode`. Call `gma3_status` to verify the live show, onPC version and bridge before reading data. If the target does not match, stop and resolve it. For `gma3_cue_contents`, verify the active DataPool separately: the sequence selector does not select a pool. For example, `{sequence: 11, cue: "110.1", fixtures: "1101"}` narrows the read to stored values for that fixture. Check each part's `storedValuesRead` and any limitations before treating missing rows as absent. The read includes stored instructions and cooked recipe data, not tracked state or granted output. A tracking-leak result is a candidate, not proof of playback output.

Keep MA Terminal for simple commands, authorized show/output changes, remote or physical targets without a supported local bridge, and [native inspection](topics/grandma3-native-inspection/SKILL.md) when MCP cannot supply the required fields or coverage. Do not export XML by default when the structured read answers the question. Load the relevant topic for the object's semantics. Answer with the decisive evidence and its scope. Preserve useful raw evidence and any exports in task artifacts.

### Install the bridge plugin

The Node MCP server runs on the Mac; the Lua plugin runs in the current onPC show. The Mac's server and library setup is in [dotfiles README: grandMA3 MCP](../../../../../README.md#grandma3-mcp). If needed, build the reviewed checkout and run `sh scripts/install-plugin.sh` in `~/Code/gma3-mcp` to stage the XML and its Lua components in the MA user library. This does not import them into the show.

1. Verify the intended local onPC, version, show, and active DataPool. This procedure was verified on 2.5.1.1. Use an Admin or Setup login you are authorized to use. If onPC is joined to a shared show, the import can change the shared Plugin Pool; do not install there unless you have authority to change that show. Do not bypass guest restrictions or locks.
2. Inspect the Plugin Pool. If `gma3_mcp_bridge` is already present, skip the import. Otherwise choose a free slot and run `Import Plugin Library "gma3_mcp_bridge.xml" At Plugin <slot>` through the matching MA Terminal or onPC command line. Do not overwrite another plugin.
3. If the bridge is not running, run `Plugin "gma3_mcp_bridge"`. Check for `MCP Bridge: listening on 127.0.0.1:9800`, then confirm the target with `gma3_status`. If the port is in use or a module failed to load, resolve the conflict or use native inspection; do not assume any listener on that port is the intended show.

Import changes the open show. Do not save the show just to persist the bridge unless retaining the plugin is in scope. A saved plugin still needs to be started after a show load. To stop it, run `Plugin "gma3_mcp_bridge" "stop"`. Keep the listener on loopback with Lua execution, input injection and OSC fallback off. Pi exposes inspection tools only; the unauthenticated listener itself is not read-only. Do not forward the port.

## Connect or reuse

Use one serialized Terminal connection for native inspection and authorized changes. Reuse it across related commands; do not open competing readers, run a benchmark alongside it, or reconnect for each property.

Use MA Lighting's version-matched Terminal app with `exec_command` and `write_stdin`. The 2.5.1.1 client's `help` documents `CMDLINE [ip]`; the recipe below uses that connection mode. On an unfamiliar client, consult its unconnected `help` and the `onpc_terminal_app` manual topic.

On this Mac the executable is `/Applications/grandMA3 Terminal <version>.app/Contents/MacOS/app_terminal`. Use the directory for the verified running onPC/console version, not simply the newest installed app. Inspect installed/running versions once when unknown, then reuse that context.

Reuse an existing connected `session_id` when valid. `list_sessions` reports only terminals managed by this Pi run; an empty result does **not** mean onPC or another session's Terminal is absent. Check the actual OS process list for the running onPC binary/version when needed, and do not treat an empty or malformed search as proof it is stopped. Otherwise, if the station is verified running 2.5.1.1:

```text
exec_command({cmd:"'/Applications/grandMA3 Terminal 2.5.1.1.app/Contents/MacOS/app_terminal'",tty:true,yield_time_ms:500})
write_stdin({session_id:<returned id>,chars:"cmdline 127.0.0.1\r",yield_time_ms:500})
```

Wait for a connected prompt such as `Admin[Fixture]>`, rather than `Unconnected>`. A startup `Console.dat` warning alone isn't a failure if connection succeeds. Connecting to localhost controls that station's shared show even when local onPC has joined a larger MA-Net session. Direct remote connection requires the verified endpoint and a compatible client; don't guess, scan, or assume routed/VPN access. Local onPC need not join the remote station's session for the Terminal to attach directly.

Send each command with a trailing `\r`. Use short yields and inspect its matching response before sending dependent commands. If the terminal tools are unavailable, ask for a reload/restart after valuable managed processes are closed; don't substitute blind piping or reload another session.

## Basic commands

These routine forms are explained here; use them under the example and lookup policy above.

| Need | Command | Effect |
|---|---|---|
| Software version, when needed | `Version` | Reports the MA software version. |
| Inspect one fixture | `List Fixture 102` | Reads patch properties; not its programmer dimmer value. |
| Inspect a known fixture range | `List Fixture 2043 Thru 2044` | Reads that range's patch properties. |
| Set the requested fixture to full | `Fixture 102 At Full` | Applies Full in the current user's programmer. |
| Set an explicit level | `Fixture 102 At 50` | Applies the numeric level using the user profile's dimmer readout. |
| Set a requested range | `Fixture 101 Thru 119 At Full` | Applies Full to that explicit range; do not infer ranges from past shows. |

`At` changes programmer values live. Bare `At 50` acts on the current selection; prefer explicit fixture targeting so an old selection is not accidentally changed. Numeric values follow the profile's readout; don't assume a percentage when the profile is unknown, and avoid single-digit shorthand because the Single Digit Input setting changes its meaning. [MA At keyword](https://help.malighting.com/grandMA3/2.5/HTML/keyword_at.html).

Example of an authorized Full request, with target context already established:

```text
write_stdin({session_id:<connected id>,chars:"Fixture 102 At Full\r",yield_time_ms:500})
```

Read the matching `OK: Fixture 102 At Full` or error in the returned output. A known, scoped command's success response is enough: report completion without an extra Lua, List, or DMX query. An echo or prompt alone is not success; collect the unfinished response. Read the complete status: `OK,Not implemented` is not a successful requested effect. Stop on an error, and don't blindly resend a command that might have partly applied.

Command acceptance is not a measurement of physical light. Use additional readback only when the user asks for a value or a concrete discrepancy needs diagnosis. The deeper guide distinguishes programmer values, granted DMX bytes, and visible output.

Keep the connection for ongoing console work. End an isolated one-off connection with `exit\r`, inspect its exit result, and use `kill_session` only if it will not close. Never clear the programmer as connection cleanup.

## Load deeper instructions only for the actual task

For a routine fixture level, stay on this page. Otherwise load the matching topic below; load another only when the task crosses that boundary. These are parts of this skill and inherit the common contract above. They link to examples, implementation guides and source evidence as needed—do not load the whole collection or all evidence ledgers at startup.

| Task | Topic |
|---|---|
| Find authoritative syntax, resolve a missing article or match a software release | [Manual research and version discipline](topics/grandma3-manual-research/SKILL.md) |
| Inspect live objects, direct stored data, references or incomplete native results | [Native inspection](topics/grandma3-native-inspection/SKILL.md) |
| Fixture/subfixture selection, Groups, MAtricks or Selection Grid geometry | [Selection and grids](topics/grandma3-selection-grid/SKILL.md) |
| Preset coverage, embedded links, store/update scope or pool moves | [Preset content and references](topics/grandma3-preset-content/SKILL.md) |
| Default/Home, Highlight/Lowlight, type inheritance or effective defaults | [Defaults and Home](topics/grandma3-defaults-home/SKILL.md) |
| Cue-part data, tracking, Remove/Release, Cue Only or native cue copying | [Cue data](topics/grandma3-cue-data/SKILL.md) |
| Phaser steps/distribution, recipes, cooking, Stomp or MIB | [Phasers and recipes](topics/grandma3-phasers-recipes/SKILL.md) |
| Cue/attribute Fade and Delay, delay fans, timing masters or overrides | [Timing](topics/grandma3-timing/SKILL.md) |
| Executor assignments, playback priorities, masters, next cue or loops | [Playback and executors](topics/grandma3-playback-executors/SKILL.md) |
| Macro rows, cue commands, waits, caller context or stored-command audits | [Macros and commands](topics/grandma3-macros-commands/SKILL.md) |
| Patch identity, multipatch/cells, fixture-type changes, clone or MVR import scope | [Patch and profiles](topics/grandma3-patch-profiles/SKILL.md) |
| Attribute ownership, channel functions, granted DMX or physical-response discrepancies | [Attributes and output](topics/grandma3-attributes-output/SKILL.md) |
| MA-Net roles, failure capacity, Ethernet-DMX mapping/priority or physical network paths | [Networking](topics/grandma3-network/SKILL.md) |
| Requested OSC links, external triggers or receiver-side diagnosis | [OSC integration](topics/grandma3-osc-integration/SKILL.md) |
| Lua plugins, dialogs, callbacks, packaging or stale imported components | [Plugins](topics/grandma3-plugins/SKILL.md) |
| Power, wake, restart, rejoin, station disagreement or crash recovery | [Station lifecycle](topics/grandma3-station-lifecycle/SKILL.md) |
| Artwork, Image Pool media, Appearance tint/background or identity-preserving revisions | [Images and Appearances](topics/grandma3-appearances-images/SKILL.md) |
| Registered plot backgrounds, native controls, geometry or layout readouts | [Layouts and magic sheets](topics/grandma3-layouts/SKILL.md) |
| User/profile/screen ownership, Views, sheet masks or Store filters | [Views and filters](topics/grandma3-views-filters/SKILL.md) |
| Show revisions, portable media, backups, failed loads or selective transfer | [Show files and recovery](topics/grandma3-showfiles-recovery/SKILL.md) |
| Shared programmer, uncertain mutation scope, locks, cancellation or partial writes | [Safe operations](topics/grandma3-safe-operations/SKILL.md) |
| Library paths, local media conversion, asset delivery or archival files | [Local tooling](topics/grandma3-local-tooling/SKILL.md) |
| Maintain `/ma`, construct an answer key or interpret model comparisons | [Skill maintenance and evaluation](topics/grandma3-skill-benchmarks/SKILL.md) |
| Empty or unfinished `/ma` invocation with no objective in context | [Missing task](topics/grandma3-no-substantive-task/SKILL.md) |

The [native field guide](references/inspection.md), [console operations](references/console-operations.md), [diagnostics](references/console-diagnostics.md), [plugin implementation guide](plugins/README.md) and [layout tools](layouts/README.md) remain supporting references. The topics choose the relevant section rather than duplicating those implementations. Each topic's evidence map links its underlying sources and case decisions.

For MVR/GDTF archives load `mvr`; for fixture hardware behavior consult `production-reference` and the actual DMX map. Do not pull either in for a routine console level command.
