# Console diagnostics and patch changes

Use the connection, scope, and completion rules in [the main skill](../SKILL.md). These are targeted recipes, not steps to run after every successful command. Load only the section needed for an actual missing value, error, or requested patch change.

## Programmer dimmer readback: discovery only

Use this only when the task needs programmer-value information not returned by the command; do not run it after a routine successful level change. The underlying lookup was verified on onPC 2.5.0.3 after `Fixture 102 At Full`; the first step's absolute Dimmer value returned `100.0`. This guarded form handles absent selection/attribute data:

```text
Lua "local selected=SelectionFirst(); local attribute=GetAttributeIndex('Dimmer'); local index=selected and attribute and GetUIChannelIndex(selected,attribute); local data=index and GetProgPhaser(index); Printf('First selected programmer Dimmer=%s',data and data[1] and tostring(data[1].absolute) or 'unavailable')"
```

`SelectionFirst()` supplies a selection/patch index, **not a fixture ID**. `GetAttributeIndex('Dimmer')` resolves the attribute; `GetUIChannelIndex` resolves its UI channel; `GetProgPhaser(index)[1].absolute` supplies the first programmer step's absolute value. The selection/attribute guards avoid calling the channel lookup when either is absent.

Use this immediately after an explicit single-fixture selection, with no intervening selection changes. It reads **only the first selected fixture and first step**: do not label it as a different FID, use it to certify a range, or treat it as a complete phaser/playback/output readback. If selection is uncertain, verify it before attributing the value. `List Fixture` reads patch properties; it is not a dimmer-level check.

| Evidence | What it establishes |
|---|---|
| Matching `OK` | MA3 accepted the command |
| Programmer Dimmer readback | Requested value is present in the checked programmer step |
| Granted DMX readback | Channel byte values at MA3's output |
| Operator/camera observation | Actual visible light output |

Do not substitute one layer for another. A Full programmer value can coexist with a closed shutter, black RGB, a child/master level, or other output restrictions. Diagnose those only when needed and authorized. Fixture 102's prior MAC One Ludicrous pixel-only look deliberately had its beam subfixture Off; see `~/Code/notes/tiddlers/MAC One Ludicrous Pixel Control Diagnostic.tid` before altering child levels or colors. Those notes are history, not a current state or a preset to apply automatically.

References: [GetUIChannelIndex](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_getuichannelindex.html), [GetAttributeIndex](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_getattributeindex.html), and MA's [programmer-value readback example](https://forum.malighting.com/forum/thread/69582-get-attributes-in-lua/).

## Inspect live state

```text
List Fixture 2043 Thru 2044
ListOwnership
Lua "Printf('Hello from MA3')"
```

`List Fixture` prints the live patch properties, including fixture type, mode, patch, position, and `GELCOLOR`. Its output wraps across several terminal lines; read the header and corresponding row carefully. `ListOwnership` identifies temporarily locked objects. `Lua "..."` executes Lua directly in the command line; a plugin is unnecessary for one-off queries. Keep inline Lua short; do not write show data or change stage output while diagnosing unless requested. See the official [Lua keyword](https://help.malighting.com/grandMA3/2.5/HTML/keyword_lua.html) and [List keyword](https://help.malighting.com/grandMA3/2.5/HTML/keyword_list.html).

For granted DMX output, `GetDMXValue(address, universe, false)` reads a channel in byte values. Assign its result to a local variable before formatting: in a no-output case it may return no Lua values, so `tostring(GetDMXValue(...))` can itself throw. Example:

```text
Lua "local value=GetDMXValue(8,363,false); Printf('363.8=%s',value==nil and 'unavailable' or tostring(value))"
```

A `nil` or absent value can mean the universe is not granted. grandMA3 onPC can still visualize fixtures in its internal 3D viewer without unlocked DMX output; do not equate unavailable `GetDMXValue` with dark 3D. Read [GetDMXValue](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_getdmxvalue.html) and [Parameters](https://help.malighting.com/grandMA3/2.5/HTML/system_parameter.html) for the distinction. `ObjectList('Fixture Thru')` enumerates FID-addressable fixtures, not necessarily un-ID'd patch objects. Subfixture handles may expose no `GelColor` value through `:Get('GelColor')`; `List Fixture` worked for the live patch in this case.

## Patch mutations: ownership, scope, verification

1. Confirm explicit permission for a live change. Prefer a single-fixture test, inspect its returned success/error response, then apply approved ranges. Additional readback follows the completion policy above, not an automatic extra check. Never infer fixture ranges from another show.
2. Before a patch/property mutation, run `ListOwnership` first. If `ShowData.LivePatch` is owned by the onPC station and a Set command returns `Multi user access conflict`, stop. Ask the operator to close Patch on the owning station, allowing them to finish or discard pending edits. Recheck ownership. **Do not use `DropOwnership`, direct Lua property mutation, or another route to bypass a lock.**
3. For a known target and desired neutral patch gel, the verified syntax on 2.5.0.3 is:

```text
Set Fixture 2043 Property "GelColor" "1,1,1,1"
```

A contiguous FID range uses `Set Fixture 101 Thru 119 Property "GelColor" "1,1,1,1"`. Check each returned `OK`/error response; do not automatically send a representative `List Fixture` afterward. Use that readback only if the task requires the stored property value. `1,1,1,1` previously read back as white RGBA. Command acceptance is not proof that every fixture visibly renders; actual-output inspection belongs to a task that requires that information. This changes the live patch and may immediately change stage output. Do not save the show or issue other mutations without authorization; ask the operator to inspect and save when satisfied. For MA command syntax see [Set keyword](https://help.malighting.com/grandMA3/2.5/HTML/keyword_set.html).

## Fixture-type changes can be programming migrations

When a replacement changes which parent/subfixture owns an attribute, the same FID and DMX footprint do **not** prove existing programming will survive. In a 2.5.1.1 X4 Bar conversion, a valid single-geometry profile exposed RGBW on the parent but the earlier child RGBW cue records did not carry over.

Before broad replacement, preserve the donor show and relevant exports. In an authorized preserved/disposable show copy, compare one representative fixture's actual cue and preset data before and after—not only patch shape or GDTF validity. Include references, integrated phaser data and timing. Do not replace the live show just to perform this comparison. Use the `mvr` skill for archive/profile construction.

If newer work exists after a loss, recover only the missing scoped attributes into the current show rather than reverting the whole show. Equal numeric values are not proof of equivalent preset-driven programming: an intermediate reconstruction reached Store successfully and then failed a preset-link check. That was not the final outcome: the later scoped recovery reported a successful native verifier for mapped color records across 10 cue parts and 141 presets, followed by `OK: SaveShow`. This supports the checked recovery, not whole-show or physical equivalence; see the [mapped-color recovery evidence](../topics/grandma3-attributes-output/references/evidence.md). Prefer native reference-preserving operations to assuming a getter table can be written back losslessly; verify the stored result within the recovery's scope.

## Defaults: compare reference, content and effective value

For a default-following complaint, inspect the assigned **Default Preset**, its actual referenced/embedded value, and the **effective RT default** separately. A present reference or an updated Home preset is not proof that clearing the programmer will return the new value. Do not clear the programmer merely to diagnose this.

On 2.5.1.1, an embedded source update reached Home while a fixture's effective Pan default stayed at its previous value; a fresh read after the operator reported rebooting showed the mismatch again. This is one historical discrepancy, not a universal nested-preset bug or proof of a particular repair. Do not delete references or re-store defaults merely to force the values to agree.

Sources: [Parameter List](https://help.malighting.com/grandMA3/2.5/HTML/patch_parameter_list.html), [GetRTChannel](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_getrtchannel.html), [GetRTChannels](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_getrtchannels.html). Check the current target's signatures and return shapes.

## Profile calculations and physical calibration

Separate the actual requirements: **encoder visibility, a valid channel function/relation, parameter use, and eligibility for storing cue data** are not the same thing. Hiding an attribute or omitting its feature assignment is not proof that it cannot be stored. A November 2026 fan investigation had a saved Override/Dummy/curve configuration but still returned an off enable byte with full speed. The operator subsequently reported Multiply worked with a real follower, not Dummy/empty. This is evidence for that setup, not a universal statement about every relation or MA version. The later featureless-attribute experiment did not establish exclusion from stored cues.

Read the manufacturer map and current profile, then check the intended output mechanism rather than its configured label alone. Before an authorized fix can enable a suppressed motor/fan, arrange a safe state with the operator: its speed may already be high. Do not substitute a per-sequence filter-maintenance scheme for a request to change the fixture's programming interface. [Attribute Definitions](https://help.malighting.com/grandMA3/2.5/HTML/patch_attribute_definitions.html) documents interface hiding separately from DMX behavior.

For rig-wide Pan/Tilt alignment derived from plot geometry, establish the heading convention against operator-confirmed reference fixtures with representative mounting orientations before broad application. Numeric readback validates written targets, not the coordinate model or physical direction. If the observed heading contradicts the model, stop repeating the bulk calculation and recalibrate; do not disable inversion checks just because an old session did. Movement solely for verification still needs authorization.

## MIB: test the explanation against the actual hierarchy

Compare stored dimmer layers, current cue and the source of the affected position/zoom channels. Neither the parent dimmer alone, a “Closed” label, nor one successful all-zero test establishes a universal eligibility rule.

A historical MAC One Ludicrous investigation on 2.5.1.0 found position/zoom sourced from a future cue while the current cue stored its backlight master at Full and its pixels at zero. This contradicted the earlier blanket advice to zero **every** dimmer. The reads were not an atomic capture and did not isolate the original zoom-snap cause; do not turn them into a replacement universal MIB rule. Keep read-only diagnosis separate from cue/profile edits and preserve programmed data and fixture capabilities. Use the matching MIB, cue and fixture-hierarchy documentation for the actual case.

## Parked state versus a sheet mask

For an empty Parked filter, check two independent facts: whether the intended station reports parked **DMX channels**, and whether the actual sheet has the intended dynamic Parked rule **enabled as its mask**. Patch exports are not live parking evidence.

Native DMXUniverse dumps on 2.5.1.1 exposed read-only `PARKEDCOUNT` separately from `TESTERCOUNT`. Discover available properties on the current target; require complete, available counts for the claimed scope before reporting zero. A nonzero count alone cannot identify the parked fixtures. Do not unpark or change tester values just to diagnose the mask.

Sources: [Park](https://help.malighting.com/grandMA3/2.5/HTML/keyword_park.html), [Filter Rules and masking](https://help.malighting.com/grandMA3/2.5/HTML/worldfilter_filter_rules.html).

## When stations disagree after an accepted change

If another station cannot see an accepted change, stop repeating the write. Compare the exact object/address and DataPool at the intended endpoints, plus user/environment and Page/Wing/Fix context where relevant. Connected status and a shared show name do not establish that those objects agree: 2.5.1.1 incidents showed different stored executor assignments and cue notes on participating stations.

Distinguish display mapping from different stored properties. Preserve both sides before any resync. Choosing a winning show, merging, or writing separately to several stations can discard or compound valid edits; resolve that choice with the operator, not a guessed reconnect recipe. The [session-join manual](https://help.malighting.com/grandMA3/2.5/HTML/network_session_join.html) describes a merge limitation that can yield different executor assignments; it does not establish the cause of these particular incidents. This is discrepancy diagnosis, not a mandatory cross-station check after routine commands.

## OSC, failover and crash questions

**Requested OSC integration:** use the `osc` skill for its transport, not as a replacement for the normal Terminal workflow. Inspect station/network state and selected interface, global Enable Input/Output, then the relevant row's protocol, port, prefix/destination and Receive/Send versus Receive Command/Send Command. **Send=Yes does not enable SendOSC**: Send covers data, while Send Command is independent. An OK is not a captured packet or receiver action; a loopback capture is not proof of VLAN delivery or a device waking. Don't join another session or alter unrelated rows to make a test pass. Sources: [OSC](https://help.malighting.com/grandMA3/2.5/HTML/remote_inputs_osc.html), [SendOSC](https://help.malighting.com/grandMA3/2.5/HTML/keyword_sendosc.html).

**Backup/failover design:** distinguish cold-start onPC licensing, retention in an already-running console session, calculation load and surviving output hardware. [MA's official June 2024 forum example](https://forum.malighting.com/forum/thread/67883-can-i-use-a-ma-processing-unit-as-an-independent-backup/) says onPC retains the current session parameter count until restarted; restart returns to normal available-hardware licensing. Verify that historical guidance for the actual target release/system. It is not proof a laptop can sustain any show size or that a proposed OSC handoff is lossless. An ungranted universe and overloaded/slow-refresh output are separate diagnoses; inspect Request/Granted and the actual bottleneck. [DMX Universes](https://help.malighting.com/grandMA3/2.5/HTML/patch_dmx_universe.html).

**macOS crash while joining/loading:** inspect the matching crash report and MA log before blaming show synchronization. A 2.5.1.0/2.5.1.1 incident faulted in `ndir:video` / `libndi.dylib` while discovered NDI sources started. That identifies a diagnostic direction, not a universal cause or permission to disable shared feeds. A discovery filter was tried historically. The later [station-lifecycle evidence](../topics/grandma3-station-lifecycle/references/evidence.md#crash-diagnosis) records a process-local finder test and one short intended rejoin; it does not certify a general repair or long-term stability. Verify current NDI use and obtain authority for launch/network/show changes; do not delete show data or rewrite settings on the crash signature alone.

These diagnostic lessons are historical and source-bounded; see [review provenance](versions.md#historical-review-provenance). None was re-tested on a live rig by the retrospective.

## MVR black-gel trap

An MVR `<Fixture><Color>` may become MA3's live `GelColor` even if the operator never assigned a gel in the show. In a 2026-09-23 import, a full plot had 373 explicit black MVR colors and Maverick FID 2044 green; its five-fixture test export used white. Both Maverick 2043 and 2044 shared the same GDTF, but `List Fixture 2043 Thru 2044` showed black versus green `GelColor`, matching dark versus green output with dimmer at Max. Replacing GDTFs alone does not replace per-fixture MVR colors. Before adjusting shutter, beam geometry, profiles, or patch, compare MVR `Color` and live `GELCOLOR`. Fix only confirmed unwanted colors; preserve deliberate gels. The show-specific findings and FID ranges are in `~/Code/notes/tiddlers/grandMA3 MVR Black Gel Color Import Trap.tid`. Load the `mvr` skill for archive handling.

Read [MA3 Gel Color](https://help.malighting.com/grandMA3/2.5/HTML/patch_add_fixtures.html), [Object Ownership](https://help.malighting.com/grandMA3/2.5/HTML/user_ownership.html), and the [Terminal app manual](https://help.malighting.com/grandMA3/2.5/HTML/onpc_terminal_app.html) when behavior or syntax differs by version.
