---
name: grandma3-phasers-recipes
description: Diagnose or edit grandMA3 phaser steps, phase distribution, cascade entrances, recipe cooking, Stomp and Move In Black. Use for the source and behavior of an effect, not generic cue or fixture changes.
disable-model-invocation: true
---

# Phasers, recipes and Move In Black

Use this when an effect has the wrong shape, starts at the wrong time, will not appear in the editor, or seems to move before its cue. Load the [base skill](../../SKILL.md) if it is not already in context. For a show-specific answer, identify the fixture **and attribute**, the source (programmer, preset, recipe or cue part), and whether the operator wants to change that source or just one use of it.

## Build the loop

Start with one fixture's intended cycle before spreading it across the rig. In a two-step dimmer example, the two levels define the endpoints; the transition and curve determine how it gets between them. A record called *Phaser*, or several steps with identical levels, is not evidence of a visible pulse.

| If the issue is… | Inspect or adjust… |
|---|---|
| Wrong path, color or intensity | The **Absolute** and **Relative** value in each step, including any preset reference. A relative move is an offset around a base; do not replace the base position when only the movement is requested. Both layers can exist in a step. |
| Wrong travel or dwell time | **Width** is the time from one step to the next, expressed as a percentage of a beat. **Transition** is the portion of that width spent changing to the new value. Accel/Decel shape the change. Check selected steps and enabled attributes in the editor before adjusting them. |
| Right shape, wrong tempo | **Speed** sets the beat rate; **Measure**, when set, specifies beats per loop. Seconds in the Speed readout are seconds per *beat*, not necessarily per loop. Check the speed master if the stored speed does not explain playback. |
| Right shape and tempo, wrong fixture leading | **Phase** is the fixture attribute's offset *within* the repeating cycle. Change the distribution, not the step levels. |

For a fly-out, establish which leg of the position move should be visible, where the dimmer should open/close relative to that move, and whether the return should be dark. Those are within-fixture decisions; spreading phase between fixtures cannot fix the wrong return stroke. There is no verified fly-out step table in the assigned case. For a documented starting exercise see [Create a Sinus Dimmer Phaser](https://help.malighting.com/grandMA3/2.5/HTML/phaser_create_dimmer.html) and [Phasers](https://help.malighting.com/grandMA3/2.5/HTML/phaser.html).

## Distribute it across fixtures

**Reusing a stored phaser on a different grid:** first check that the preset is valid for the intended fixtures and attributes. In normal Selective recall, it applies to the stored fixtures; a different order is not a different membership. Select the intended grid, recall the applicable preset, then apply the intended MAtricks and set the **Phase** range on the affected attribute in the programmer. Recall can bring back stored Phase even when the preset contains *neither* a recipe *nor* MAtricks. Merely reordering fixtures is not a recalculation of those offsets. A full-cycle spread is one example, not the required endpoint for every look. This changes the working distribution, not automatically the source preset; don't promise that a later store preserves every link.

**Center-out:** decide what counts as a ring. A row, a mirrored pair and an equal-distance band around a center are different orderings. For a radial design, give members of a band the same phase and advance the phase from center to edge. One possible representation is to keep X/Y and encode band order on Z, then distribute along Z. That is a design, not a verified one-command radial transform: the historical no-plugin case stored a stacked group, not a radial phaser. Do not replace the operator's group or assume X/Y wings calculate distance.

**Random or just scattered?** [MAtricks Blocks](https://help.malighting.com/grandMA3/2.5/HTML/matricks_block.html) treat adjacent grid positions in fixed-size blocks. They don't attach a random draw to a named Group. A fixed Shuffle on the same selection repeats an order. The [Random Generator](https://help.malighting.com/grandMA3/2.5/HTML/generator.html) varies absolute attributes per fixture. A fresh choice *per cycle shared by all members of each Group* was not established by those controls. Don't substitute a repeating shuffled phaser, or promise a built-in group lock or a tested plugin.

## Control how fixtures enter

An Eos-style cascade request often means **first ring rises alone, then the next joins, until the regular wave is full**. A phase spread alone puts all rings at different points on the wave at Go. It doesn't hold late rings at their preceding level. Establish the starting look as well as the repeating wave.

- Use **individual attribute delays** distributed on the grid axis that separates the rings; members of a ring should have the same delay. A single cue delay postpones the start rather than staggering the rings. For *N* equally spaced entrances over one loop, the design interval is one effective loop duration divided by *N*, starting the first ring at zero delay. Count rings, not fixtures. This is timing arithmetic, not an automatic phase-to-delay conversion.
- Decide what a delayed ring should do **when admitted**. With **Delay To Phase off**, phase advances from the trigger and the ring joins the running phase when its delay ends. With it **on**, phase calculation for that attribute starts at the end of its delay. Neither setting creates the delays or guarantees entry at the bottom: the step values and stored phase at entry still matter. Don't stagger a clock and add an offset a second time unintentionally.
- For tempo changes, distinguish cue timing (**Rate**) from phaser beat rate (**Speed**). **Speed from Rate** links sequence speed to rate. Check actual Measure or step widths, cue-part Sync, master assignments and scales before suggesting a delay in seconds. A higher-priority assignment or common timeline changes the prediction. The historical offset-only change didn't solve the entrance; the tempo-linked design was never demonstrated on that rig.

See [Presets: Delay To Phase](https://help.malighting.com/grandMA3/2.5/HTML/presets.html), [Sequence Sheet](https://help.malighting.com/grandMA3/2.5/HTML/cue_sequence_sheet.html) and [Sequence Settings](https://help.malighting.com/grandMA3/2.5/HTML/cue_sequence_settings.html).

## Choose the source to edit

Opening the [Phaser Editor](https://help.malighting.com/grandMA3/2.5/HTML/phaser_editor.html) does **not** pull a running playback's steps into the programmer. If the steps are already there, inspect the selected fixtures, enabled attributes, Absolute/Relative view and Step Bar. The 1D view shows attribute curves; the sheet shows step/layer data. For an empty editor with active playback:

- **Shared preset really is the target:** [Edit, then tap the preset](https://help.malighting.com/grandMA3/2.5/HTML/presets_edit.html) brings its values in active and selects fixtures. Edit the steps and Update that preset only if its consumers should receive the change. This can affect output. Entering Blind with an occupied programmer can itself change output; follow [isolated staging](../../references/console-operations.md#temporary-programmer-staging), not a blind toggle or clear as a precaution.
- **Only this cue should differ:** identify the sequence, cue part and direct or tracked source. Inspect steps and references with the [native inspection guide](../../references/inspection.md#sequences-and-tracking) or Show Steps in Track Sheet. If the source is a recipe, work on the intended line, not a shared ingredient by accident. Bare `Cue` selects fixtures; Update writes active values; Extract can discard preset links. None is a generic, reference-preserving recall of a hard cue phaser. The historical preset procedure does not settle that direct-cue workflow.

## Read a recipe before cooking

Find the owning **preset, cue part or programmer part**, then the line. A Standard Recipe supplies selection and values (often a preset); a Phaser Recipe describes steps/value sources and can reference a Shape. Follow the actual selection, compatible attributes, filters, MAtricks ranges and local overrides. Check whether child fixtures receive values (Normal vs Strict). A local step override and a shared Shape edit have different reach. For exact line/step addressing use the target's [Recipe Editor](https://help.malighting.com/grandMA3/2.5/HTML/recipe-sheet.html) and the [ACT syntax reference](https://support.actentertainment.com/knowledgeBase/34108761), not a guessed dotted cue number.

A recipe line is the instruction; **cooked data** is its result at a destination. Hard data can coexist there. A pot icon is not proof that the expected fixture attribute was cooked or is on stage. For a preset, distinguish these [three recall behaviors](https://help.malighting.com/grandMA3/2.5/HTML/presets_recipes.html):

- With a selection and **Template off**, values cook in the preset; applicable fixtures can reference that preset.
- Without a selection and **Template off**, the ingredients cook onto the programmer selection; a hard ingredient yields hard values, a referenced preset can yield a link to that ingredient.
- With **Template on**, the lines themselves load into the programmer part; supply a selection if missing before expecting a cooked result.

For a [cue recipe](https://help.malighting.com/grandMA3/2.5/HTML/cue_recipe.html), line edits normally auto-cook at low priority; the topic explicitly excepts lines without a group. If data didn't change, check selection, applicability, enabled lines, competing lines and existing non-cooked values before considering another cook. **MergeLowPriority** replaces cooked data without overwriting non-cooked data. Ordinary **Merge** can replace values at matching destinations. **Overwrite** can discard even values outside the recipe ingredients; **Remove** removes eligible cooked data, not a particular unwanted step. Resolve the exact destination, mode and intended effect first. Do not cook a whole sequence to diagnose one line.

## Stop only the intended phaser

[Stomp](https://help.malighting.com/grandMA3/2.5/HTML/keyword_stomp.html) resolves affected running attributes to a static **programmer** step: last single-step absolute (default if none), relative zero. It is not “freeze at the instantaneous output,” and does not by itself remove stored cue steps. Park holds DMX channels; it is neither a phase-preserving pause nor a stored repair.

For a cue-local exception, trace the affected subfixture/attribute and the preceding tracking source. **No stored dimmer instruction is not the same as a stored static zero**: removing the instruction can let an earlier phaser track through. Preserve the shared source preset and non-target fixtures; resolve downstream tracking scope separately. If using the Track Sheet, check [both calculator scope controls](../../references/console-operations.md#track-sheet-edits-check-both-scope-controls).

In one 2.5.1.0 repair, Stomp-and-Merge left the stored two-step beam dimmers intact. A later scoped removal succeeded, but an active-only merge still did not store the desired zero: the programmer held zero **deactivated**. Restaging only the intended Dimmer as active and merging in the identified part produced a single stored zero without the old preset reference. That readback answered the specific failed edit, not what every other fixture was outputting. Do not replay the historical removal sequence, broaden a denied delete, or clear a shared programmer to obtain that state.

## Diagnose a move in black

[MIB](https://help.malighting.com/grandMA3/2.5/HTML/cue_mib.html) looks ahead in a tracking sequence to preposition attributes while dark for a later rise from zero. An early position or zoom is not by itself backward tracking. Identify the affected attribute's source, the **future cue part** that needs it, any manual premark, and the actual intervening dimmer state at the relevant parent and children. An MIB color indicator tells you about prepositioning, not which dimmer or cue caused it.

Check sequence MIB (Enabled follows cue parts; Never or Force overrides them), part eligibility and the future part's MIB mode/timing. An ineligible part's mode isn't editable. **MIB MultiStep** controls whether an already prepositioned phaser runs while dark or waits for the dimmer; it does not turn a varying Dimmer into a static dark interval. In the beam repair, the parent stored zero while the child still had a pulsing Dimmer. Removing that child pulse proved a stored-content change, **not** successful automatic MIB. Don't prescribe “zero every dimmer,” change the MIB mode, or remove a manual mark just to test a theory. See [MIB and the actual hierarchy](../../references/console-diagnostics.md#mib-test-the-explanation-against-the-actual-hierarchy).

[Evidence, versions and limits](references/evidence.md)
