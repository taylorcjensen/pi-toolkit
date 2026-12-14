---
name: grandma3-cue-data
description: Inspect or change stored grandMA3 cue-part values, trace preset references and tracking, scope Remove or Cue Only edits, and choose Content, Status or Look when copying cues. Not playback control or a measurement of stage output.
disable-model-invocation: true
---

# Cue data and tracking

Use this when the question is **what a cue stores, what it inherits, or what should change in this and later cues**. Load the [base skill](../../SKILL.md) if it is not already in context.

## Resolve the cue

Identify the DataPool, sequence, **displayed cue number** and intended part(s). A bare cue uses the selected sequence and selects fixtures; it is not an inspection. Preserve decimal cue numbers. Use native cue addressing rather than comparing display numbers to a raw `No` field or guessing a child index. For “previous,” find the actual preceding numbered cue. The Content Sheet's **Previous Cue** instead means *last active*, which can differ after a jump.

For “all cues,” inventory actual cues and parts, not a presumed integer series. Distinguish playable cues from Cue Zero and OffCue; don't edit a special cue unless it's in scope. A child count isn't a playable-cue count. If a name search misses, say which names and pool you searched; a number or neighbor can identify a cue with a different label.

## Read the stored instruction

- **At the desk:** the [Content Sheet](https://help.malighting.com/grandMA3/2.5/HTML/cue_content_sheet.html) can show a specific cue in Manual mode without playing it. Check the sequence link, displayed parts, masks and layer. **Show Tracked off** isolates stored values in the displayed scope; turn it on to include incoming values. A cue-name marker, colored value text and the cell's Appearance are different evidence. Identify the element before diagnosing the color.
- **On our local onPC:** use the [MCP inspection workflow](../../SKILL.md#inspect-and-report) first. `gma3_cue_contents` returns cue parts, recipes, and structured stored values. It does not reconstruct tracking. Install the bridge if needed in a writable show; use native inspection for guest work or details MCP cannot read.
- **Native fallback:** use the [native inspection guide](../../references/inspection.md#native-export-inspect-stored-content-when-a-displayaccessor-is-insufficient). A part's property listing or zero children isn't an inventory of its parameter data. In a native sequence export, inspect the **direct** `Sequence → Cue → Part → PresetData → Phaser` branch, not all descendant Phasers: `DependencyExport` can contain other fixtures. Inspect every relevant part, ID type, subfixture, attribute, layer and step. Preserve specials, units and preset links. `Absolute` and `AbsolutePhys` are different fields; do not strip prefixes or infer their units. A recipe child describes ingredients, not proof of what cooked; distinguish conventional data from recipe-derived data before changing either.
- **“Which fixture uses this preset in this cue?”** Resolve the exact preset object; find its reference on the cue records, by fixture, attribute and layer. A fixture present in the preset need not reference it here. Follow that link to the preset only when its values are needed. Example: a historical 2.5.1.1 export included many fixture records in copied dependencies, yet the numbered cue directly programmed just one fixture, with a hard dimmer and separate color and aim/beam links. The red pool Appearance described the interface; neither it nor the dependency's color established physical output.
- **Timing:** a part's general delay, its individual timing summary and the presence of an individual attribute delay answer different questions. An explicit zero override is not an absent override. A delay on an unchanged value isn't evidence of a delayed visible move.

## Follow tracking, not just records

In a tracking sequence, no new instruction here may mean an earlier instruction continues. A **block** is a stored value equal to the incoming value: it can stop an upstream edit from propagating without producing a new level. Inspect the actual layer and effective sequence status from the appropriate starting point; account for releases, breaks, tracking distance and relevant parts. Do not emulate tracking by taking the last whole fixture record: an absolute value, relative offset and timing need not originate in the same cue.

For “what moves?”, distinguish an unblocked move instruction, a changed endpoint and movement visible during a transition. On one 2.5.1.0 show a blocked, repeated dimmer value also carried an up-going flag. That flag alone was not a new intensity move. Cue-part reads with `GetPresetData` worked on particular historical builds; its published contract describes **preset handles**, not a portable resolved-cue API. Prefer a supported native view or export over relying on undocumented flag layouts. Two stored steps (even two equal zeros), a preset name or a last-activated cue do not establish a running effect. A claim about visibility also needs the relevant dimmer, transition timing and playback/output context.

## Remove, release or replace

| Intended result | What to change |
|---|---|
| No local instruction on this layer | **Remove** that stored instruction. Removing a Release can expose earlier tracking again. A numeric relative zero is still a relative instruction. |
| Stop this sequence carrying an earlier value | Store **Release** for the specific attribute/layer. This hands off control; another playback or the programmer may supply a value, otherwise the default may return. Release is not a blackout. Don't use the whole cue's Release setting to release one light's non-dimmers. |
| Keep the dimmer dark in this sequence | Store a hard dimmer zero, not a Release. It doesn't release position or color. If another source might bring the light up, don't promise an invisible handoff when the dimmer itself releases. |
| Stop playback or knock a parameter out of the programmer | **Off**, not deletion of stored data. |
| Replace a phaser with a static value | **Stomp** knocks in the last single-step absolute value (default if none) and zero on the relative layer; it does not sample the instantaneous phase or rewrite the cue. Change only the relevant fixtures/subfixtures in the specified cue, not a shared source preset. |

**For a cell edit**, select the intended layer and cells in the Track Sheet. Check **Destination Attribute(s) = Selection** (highlighted cells, not programmer fixture selection) and **Apply to = Selected Part(s)**. Then choose **Cue Only** deliberately: off allows the change to track forward; on protects the following look and may write blocking data in another cue part. For a relative Release that should be absent, edit the **Relative** layer, confirm those scopes, then choose **Specials → Remove**. *Selected Part(s) alone does not isolate the later look.* In a historical Zoom cleanup the operator reported losing dimmers and confirmed Destination Attribute(s) was All Fixtures; that setting expands even a single-cell edit to all attributes of all fixtures in the part. The alternative **Apply to = All Cues/Parts** spans all parts of all cues in the sequence. Source: [Track Sheet calculator](https://help.malighting.com/grandMA3/2.5/HTML/ws_calculator.html); its archived body is labeled 2.3.

**For a fixture-wide removal**, a native filtered Delete can avoid programmer staging. For example, on 2.5.1.1 the following form removed one fixture's direct data from one cue while retaining other cue data. Use it **only** if all of that fixture's data in the cue is the target and normal forward tracking is wanted:

```text
Delete Sequence <sequence> Cue <cue> If Fixture <FID> /CueOnly "Off" /NC
```

It is not a layer-only edit. If two sequences store the same fixture values, establish how each cue is reached before calling one copy redundant: an independent start may need the value even if a startup macro supplies it from the other sequence. Likewise **Store Remove** uses active programmer attributes to determine what to remove; it does not mean “erase only the current layer because it reads zero.” Removing cue records is not deleting the cue, resetting its recipes/timings, or guaranteeing that an executor stays mapped after every cue is deleted.

If an authorized replacement needs the programmer, use [isolated staging](../../references/console-operations.md#temporary-programmer-staging). When an active-only merge fails to produce the requested stored change, check whether the intended value is **active**, not merely readable. In a 2.5.1.0 repair the programmer still read zero after removal, but the merge left the beam dimmer absent. Reactivating just that dimmer and merging produced a single zero with no preset reference. That is a diagnostic for a mismatch, not a reason to repeat every successful Store or clear someone else's programmer.

## Copy a cue without rebuilding it

For a requested cue copy, use native [Copy Cues](https://help.malighting.com/grandMA3/2.5/HTML/cue_copy.html). Keep four choices separate:

1. **Source** — *Content* copies direct stored changes only. *Status* includes incoming tracked values. *Look* copies attribute status for fixtures whose source dimmer status is above zero; at zero it copies only dimmer status. Copying a range's Content into a fresh sequence can omit the starting state inherited from before the range. Look is not a still frame or a filter that strips effects.
2. **Existing destination data** — merge with it or replace it. An overwrite-copy need not be preceded by deleting the cue.
3. **Tracking into the destination** — decide whether previous destination values should remain, release or become defaults. Overwrite alone does not express that decision.
4. **Tracking out of the destination** — decide whether to track forward or preserve the next look with Cue Only. Review dimmer-only protection or tracking shield when relevant; don't assume the copy dialog's retained options match the request.

Don't reconstruct a native copy by loading numerical first steps into the programmer. On 2.5.1.0 a value carrying an absolute Release flag became Full when flattened to a number. On 2.5.1.1 a reconstruction stored color values but lost their preset links on the first pass. If restoration really is the task, compare the **identified source and destination records** for the required special values, steps, links (including integrated step references), relative data and timing, not merely equal levels. Report exactly what survived. If the operator separately requests effect cleanup, scope that edit separately; preserve intentional variations.

[Evidence, manual topics and limits](references/evidence.md)
