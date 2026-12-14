---
name: grandma3-preset-content
description: Inspect grandMA3 preset values, fixture-type coverage and embedded references; choose store/update scope, recast scope, or a safe pool move. Not for measuring output or designing phasers.
disable-model-invocation: true
---

# Preset content, applicability and references

Use this when the question is what a preset stores, who can use it, or what will change if it is edited, moved or deleted. Load the [base skill](../../SKILL.md) if it is not already in context. Do not recall, edit or clear to find out what is stored: even bare `Preset` with an address selects fixtures, and editing a preset pulls values into the programmer.

## Which fixtures can use it?

First distinguish **fixture types** from **feature groups**. An **All** pool accepts attributes from any feature group by default; it says nothing about the types represented, or even which attributes were stored. For a feature-group question, the preset's feature-group indicator distinguishes stored, absent and currently inaccessible groups; inaccessible is not absent. For a fixture-type question, separate the preset's configured mode from its actual stored data:

| Stored data | What a record represents |
|---|---|
| Selective | Values for the specific stored fixtures. |
| Global | A real patched fixture holds values for its fixture type. Its FID is a representative, **not** the only fixture covered. Different types can have different values; a preset can also carry selective exceptions. |
| Universal | Values usable by fixtures with the corresponding attributes, not a record for every fixture. It does not make an unsupported attribute available. |

Modes can coexist in the data; the mode used to call a preset can also differ. Answer *what is stored* from the records and *what is applicable* from those records, the applicable mode and attribute compatibility. Don't confuse a playback Master for the preset's own intensity with a [Scaling Group Master](https://help.malighting.com/grandMA3/2.5/HTML/group_master.html) for the fixtures. If the preset has no intensity, assigning it to a Master doesn't make it a dimmer for that set.

Use [native inspection](../grandma3-native-inspection/SKILL.md) when the representation is unfamiliar. A preset listing establishes identity and properties; the slot number is not a fixture ID, and zero child objects does not mean zero values. Use the documented preset accessor on the resolved preset handle or read direct native export records. In `GetPresetData`, the optional `by_fixtures` view groups records by fixture ID rather than UI-channel index. Inspect actual keys and records; a missing result isn't an empty preset. Map Global holders to actual fixture types in the **patch**, not to similarly numbered library objects. One confirmed unrepresented patched type disproves “all”; to affirm it, both the stored-data scope and the relevant patched population must be complete. No playback test is needed.

Applicability doesn't specify distribution. A phaser can store Phase even without recipe lines or MAtricks. Reordering a selection is not evidence that stored offsets changed. For a recipe intended to use *whatever is selected*, distinguish a recipe with a fixed selection from one with no selection and **Recipe Template off**: the latter cooks its values on the current selection. Template on loads the lines instead; a selectionless line needs a selection added. Universal mode alone supplies neither shuffle nor phase spread. See [Recipe Presets](https://help.malighting.com/grandMA3/2.5/HTML/presets_recipes.html).

## Why didn't that attribute store or update?

Check three independent choices before widening the operation:

1. **Source and selection.** Programmer and Output are different sources. With the programmer source, **Active** takes active values; **All For Selected** takes all attributes of selected fixtures, not just the active ones. Choose Output only if console output is actually wanted. **Keep Activation** concerns the state *after* storing.
2. **Input filter.** With preset input filtering enabled, the effective filter restricts what can pass. Feature-group pools have a default feature-group filter; All pools don't. Check any custom pool filter and higher-priority preset setting. A Color filter can admit CTO, but does not activate or supply it. All For Selected plus a Color filter is unconditional: it does not mean “expand Color only when a Color value is active.” Dynamic sheet-mask rules aren't preset input filters.
3. **Update mode.** **Original Content Only** changes existing attribute values; **Add New Content** can add eligible new ones. Turning off the input filter doesn't select Add New Content, and Add New Content doesn't bypass a filter. Check the preset mode for this update too: forcing Global or Universal can remove more specific data. Don't force a mode to solve an admission problem.

## Does the cue need the new data too?

Changing the value of an attribute **already linked** in a cue is different from adding an attribute or a new absolute/relative layer to the preset. Cue links are per fixture attribute; don't assume the cue acquired the new content. Identify which cues are intended to change.

- **All eligible uses:** [Recast](https://help.malighting.com/grandMA3/2.5/HTML/keyword_recast.html) can add **or remove** attributes in cues using the preset. The documented limit is an existing **absolute-layer** preset link. Recast isn't cue-local; recooking a recipe is a different operation.
- **One cue or part:** target that cue or part, not a preset-wide Recast. Sequence Update Mode is separate from Preset Update Mode. Add New Content acts on eligible programmer values, not just the new attribute; Original Content Only can target the original source in a previous cue. Check active cue, part, tracking and unrelated programmer values first. Normal preset recall can supply a reference for an eligible attribute; **MAgic recall extracts values** instead. Don't promise a link merely because the numbers match.

## Which reference, and in which direction?

`ListReference Preset <pool>.<slot>` answers an object-level question. **References** are consumers that use this preset (for example cue parts); **dependencies** are objects this preset uses (for example another preset). Follow a dependency to its own content if necessary. A named dependency is not proof that every fixture or attribute uses it. For that, inspect the stored reference for the relevant fixture, attribute, layer or phaser step. A numeric value-only read cannot prove the absence of a link. For a Home/default complaint also compare the [effective default](../../references/console-diagnostics.md#defaults-compare-reference-content-and-effective-value).

If this traversal has disconnected or faulted, or MA has reported recursion for these presets, preserve the partial rows and **do not repeat it on the running station**; use existing saved evidence instead. See the [station crash warning](../grandma3-station-lifecycle/SKILL.md#diagnose-a-crash-before-relaunching). This is a stop condition for the implicated traversal, not a blanket ban or a new preflight for ordinary reference reads.

**Extract is not an in-place unlink.** An ordinary extraction resolves the linked values into the programmer without a reference. `Extract Selection` requires active preset references on the intended fixtures; adding `/Single` descends one level, which may still be a reference. Extracting a named preset instead needs an applicable selection. This bakes the *current source values*, not the color or position implied by a label. Persisting hard values is a separate store decision: identify the affected records and consumers, preserve other modes, types, layers and links, and follow [isolated staging](../../references/console-operations.md#temporary-programmer-staging) if a change is authorized. Don't overwrite a mixed or Global preset from a partial selection to remove one link.

## Moving, naming or deleting pool objects

Resolve the actual source and destination. A **vacant slot**, a **named preset without values**, and a **working preset** are not interchangeable. A missing tile or blank range listing is not proof of vacancy. For a visibility complaint, compare the exact object with the intended window's DataPool, Display Mode and Show Empty; none by itself proves what the operator sees. Don't add arbitrary fixture values to make a header visible. If the operator wants a callable header, identify an existing look by its content and use, not its name alone.

Move the chosen working object rather than recreating it. [Move](https://help.malighting.com/grandMA3/2.5/HTML/keyword_move.html) into an occupied slot shifts occupants; plan around them. When numbers are changing, resolve unique names and use the current mapping. Check direct consumers and, where relevant, literal slot/name references in cue commands and macros; a text search cannot rule out dynamic references. After a partial or disputed batch, reconcile actual source/destination state before continuing. Matching counts are not proof of identical records or reference targets.

**Deleting a preset is not deleting one fixture's data from it.** When a preset used in a cue is deleted, MA documents transfer of its values to the cue as hard values: future changes no longer follow the preset. Don't infer the same outcome for other consumers. For an authorized empty-object cleanup, check actual stored values, recipe children, references and intentional labels/appearance/notes before deleting. For scoped content removal, a `Delete Preset … If Fixture … /NC` has reported `Failed` after removing data. Inspect that preset before considering another write; don't delete the pool object or retry blindly.

[Evidence, manual topics and historical limits](references/evidence.md)
