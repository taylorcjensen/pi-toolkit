# Programming and playback

Apply [grandma3](../SKILL.md) first. Start with the operator's question: direct instructions, inherited status, programmer values, running playback and granted output are different. Do not play a cue to find out what it contains.

## Resolve a cue and trace tracking

1. Identify DataPool, sequence, displayed cue number and part(s). Keep decimal cue numbers intact. Inventory actual playable cues in sequence order. Do not subtract one from the number, count special children as ordinary cues, or assume **Previous Cue** means the numbered predecessor after a jump. A bare cue command is not inspection.
2. In the Content Sheet check the sequence link, Manual cue, displayed parts, masks and layer. **Show Tracked** off isolates stored values in that displayed scope; on includes incoming values. For XML use the [direct branch](inspection.md). A part's child count does not describe its parameter data.
3. Follow each fixture, subfixture, attribute and layer back through the sequence. Absolute, relative and timing instructions may come from different cues. Account for releases, tracking breaks, distance limits and parts. A stored block can equal the incoming value and stop an upstream edit without producing a visible move. Preserve special flags, units, steps and references. Do not flatten `Absolute` and `AbsolutePhys` into one numeric field.
4. Compare the effective endpoints and the transition between them. An individual delay on an unchanged attribute does not establish a visible move. To explain visibility check intensity, other playbacks, programmer and [output](output.md).

## Choose the intended edit

| Result | Distinction |
|---|---|
| No instruction here | Remove the specific stored instruction. Removing a Release can expose earlier tracking. A relative zero is still an instruction. |
| Stop carrying this value in this sequence | Release the specific attribute and layer. Another source or default may supply a value. Release is not blackout. |
| Store darkness in this sequence | Hard dimmer zero, not Release. This does not release color or position. |
| Stop playback or take a parameter out of the programmer | Off, not deletion from the cue. |
| Replace a running phaser with static data | Stomp uses the last single-step absolute value or default and a relative zero. It does not sample the current phase or rewrite a cue. |

For a Track Sheet cell edit, confirm the layer and marked cells. Check **Destination Attribute(s) = Selection** (highlighted cells, not programmer selection) and **Apply to = Selected Part(s)**. A broader destination can change unrelated attributes. Decide separately whether to allow propagation. **Cue Only** can protect the next look by storing additional data elsewhere. Inspect the affected parts and next look after an approved edit.

For [native cue copies](https://help.malighting.com/grandMA3/2.5/HTML/cue_copy.html), settle four choices before writing:

1. **Source:** Content copies direct changes; Status includes incoming tracking. Look includes attribute status for fixtures above zero dimmer status and only dimmer status at zero. A Content range can lack its starting look.
2. **Destination data:** merge or overwrite. Do not delete first.
3. **Tracking into the destination:** keep, release or default earlier values as intended.
4. **Tracking out:** allow propagation or protect the next look. Check retained dialog options. Validate references and specials, not just first-step values.

## Preset coverage and recipes

- Selective records apply to specific fixtures. A Global holder can represent a fixture type; check for Selective overrides. Universal data requires corresponding attributes. Do not count holder FIDs as coverage or infer actual use from a pool appearance. Trace a cue's link to the exact preset per attribute and layer.
- For missing stored data check source (programmer or output), active versus selected scope, effective input filter and Update mode separately. Original Content Only cannot add missing attributes. Add New Content does not bypass the filter. Recast can add or remove attributes across eligible absolute-linked uses; it is not a one-cue fix.
- Identify conventional data versus recipe ingredients and cooked results. Inventory each line's selection, value source, grid, MAtricks, timing and target part. Inspect shared consumers before changing a Group or preset. Do not cook to inspect; compare the requested result with both the ingredients and actual stored data before choosing the source to edit.

## Timing and distribution

- **Start:** Time counts from the preceding trigger. Follow waits for completion including individual timing, plus any positive follow delay. Check command delay and command enablement separately.
- **Transition:** check part In timing for rising intensity and other changing non-snap attributes, Out for falling intensity, feature-group timing and individual Fade/Delay layers. An explicit zero differs from no override. Verify playback overrides, masters and the actual move.
- **Loop:** inspect absolute base and relative offset in each step. Width describes the interval in beats as a percentage; Transition controls how much of it is spent changing. Speed is beat rate, not necessarily loop rate; check Measure and master links.
- **Order:** inspect actual selected subfixtures and grid coordinates, not just FID order. Identify which axis separates the desired groups and where gaps or duplicate coordinates matter. Phase distributes positions within a cycle; individual delays stagger entry. A single cue delay shifts the start together. Check Delay To Phase before predicting where a delayed fixture enters the cycle.

## Trace the caller without operating it

Resolve station, active page, physical slot, expanded executor owner and proxies, assigned object and press/release or modified functions. Removing an assignment is not deleting the object. Identify the running sequence, current cue, next transition, any loop, jump, follow, time trigger and enabled commands. Separate an intensity master from programmer values, rate and speed. Check auto start/stop before crossing zero. Trace [stored commands](plugins.md) and external callers separately from native references. Report branches that depend on runtime input; never press the key as a diagnostic.
