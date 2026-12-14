---
name: grandma3-timing
description: Diagnose grandMA3 cue duration, per-attribute Fade/Delay, tracking and delay fans; distinguish a stored timing edit from programmer timing, a playback override or a master change. Not grandMA2 or a phaser authoring guide.
disable-model-invocation: true
---

# Cue timing and individual timing

Use this when a cue takes longer than expected, a timing marker survives an edit, or someone asks to change a fade, delay or timing master. Load the [base skill](../../SKILL.md) if it is not already in context.

## Find what owns the time

| If the question is about… | Inspect… |
|---|---|
| **When a cue starts** | The incoming cue's trigger. **Time** counts from the previous cue's trigger; **Follow** waits for its transition to finish, including individual timing, plus any positive follow wait. |
| **How its parameters transition** | The exact cue **part**. In Fade/Delay applies to rising intensity and other changing non-snap attributes; Out applies to falling intensity. An out time can follow the in time rather than being an independent number. Snap has its own delay. |
| **One feature changing together** | That part's feature-group Fade/Delay, then any individual overrides. Dimmer Fade does not replace Cue Out Fade for falling intensity. |
| **Fixtures or attributes changing at different times** | The individual **Fade** and **Delay** layers on the actual attributes, including subfixtures. Under **Default**, individual times take priority. Under **Normalized**, the general time supplies the maximum for the corresponding individual range. |
| **Something else firing later** | The part's **Command Delay**, Command Enabled and sequence-level command setting; follow the stored command to its target. A delayed macro call isn't a delayed fixture fade, and a configured call isn't proof it ran. |

On the 2.5 family, `List Sequence <sequence> Cue <cue> Part Thru` is a useful read when a cue-only listing shows identity and trigger but not times. Use the part number instead if known. In the Sequence Sheet expand parts; turn off **Condensed Timing** when separate in/out values matter. `CueTiming` is a reference to the applicable cue timing, not a literal zero.

**Duration** is the displayed complete transition time, not an editable time or a measurement of physical motion. **Indiv Fade** and **Indiv Delay** are maxima, not a list of affected attributes; **Indiv Duration** summarizes individual fade plus delay. Do not add column maxima from different attributes or parts. In a saved 2.5.1.0 cue, Part 0 displayed **11m40**, with a **6m40** in fade and a **5m** individual-delay maximum; a separate mark part displayed **7m10**. That answered *which part*, not *which fixture used that fade after that delay*.

## Read the stored layer, then the move

1. For “which parameters have delay?”, inspect the **Delay** layer in the Sequence Sheet's **Track Sheet** at the requested parts. Distinguish **absent**, **present zero**, and **positive**. A zero maximum does not prove absence: a saved 2.5.1.0 read returned `delay=0` on 8,100 channel records while the part displayed `IndivDelay 0.00`. A returned field alone does not decode an individual/active mask. A missing export field or unavailable getter is not an explicit zero. Use the [native inspection guide](../../references/inspection.md) for direct content and [version notes](../../references/versions.md) before using a cue-part accessor.
2. For “why is it colored?”, identify the **sheet, cell, layer and kind of mark**. In the default theme, a green timing marker means individual Fade, orange means individual Delay. In the Track Sheet a bar indicates newly stored data and a thin line indicates tracked data. On the additional timing layers, white text on the layer color denotes programmer data; layer-colored text on gray denotes selected-sequence cue data. Green absolute **text** for a falling dimmer isn't a green Fade **marker**. A spoken color alone doesn't identify the source or the number of seconds.
3. For “does anything actually change?”, find the predecessor **in sequence order**, not cue number minus one. Compare the same fixture/subfixture and attribute at both ends, following earlier tracking sources, references, parts and steps as necessary. Retained state in a tracking sequence does not by itself start a fresh delay countdown in each cue. In one 2.5.1.0 comparison, all **309** delayed channels had predecessor records; only **151** had a different *first-step absolute* value. That was a programmed-value comparison, not a phaser, priority, DMX or visibility test. State whether the proposed transition assumes a normal Go or a jump/assert.

## Edit the layer the operator means

- **General time on an existing part:** edit the named in/out property, not fixture data. In the 2.5 `CueFade`/`CueDelay` syntax a single number without a slash sets in and links out to in. Use the one-sided form when preserving a distinct other side matters: `3/` changes in only; `/3` changes out only. When matching cues, compare corresponding named properties and parts (including OffCue when relevant); transfer only the difference, not the whole sequence. A historical `PL` on CueZero described a position lock, not a demonstrated bar to changing Part 0's fade. Stop on an actual lock or denial.
- **Remove discrete delay:** removing an override so other timing can apply is different from setting an explicit zero. Don't zero the part's general delay, remove the whole attribute, or touch individual Fade. For a Track Sheet edit choose the **Delay** layer, highlight the intended cells, and check **Destination Attribute(s) → Selection**, **Apply to → Selected Part(s)**, and **Cue Only** versus tracking. See [calculator scope and staging safeguards](../../references/console-operations.md#track-sheet-edits-check-both-scope-controls). A special **Remove value merged into the intended layer** is not the **Store `/Remove` option**. Neither forum syntax nor an accepted Store proves a bulk operation preserved other layers.
- **When checking a consequential cleanup**, read the same parts and attribute records before and after; distinguish positive times removed from *all fields* removed, and check the values/references that must survive. After one 2.5.1.0 edit both parts had no positive individual delays, yet Part 1 still had a **3.50 s general delay** and **one numeric zero**. Part 0's reported channel count also changed without explanation. Do not teach that batch merge as a lossless recipe or change the remaining general time without a request.
- **Audition immediately but preserve the fan:** turning down Program Time, entering zero delay, knocking delay out of the programmer, and changing stored timing are different operations. A single Color-group delay loses per-channel variation. **Cue Only** protects the following look for the edited/stored scope; it can write compensating data in a following cue/part. It is not a documented default for *only Fade/Delay* while all color values continue tracking. The saved audition case established no timing-preserving bypass; don't substitute a shared Preview session.

## Diagnose a delay fan

Identify the source first: a recipe with MAtricks, individual times in the programmer, or stored part data. Inspect the selection's actual grid coordinates and the attribute that is meant to change. Compare delay **by coordinate and fixture/attribute**, not just minimum, maximum or FID order. When finding an existing fan to re-delay, inspect eligible programmer/active-cue sources without requiring a preselection; group attributes only if their fixture-to-delay patterns agree. Ask which source or pattern to use only if the choices differ. Reading a pattern is not permission to replace the selection or retime the cue.

In one 2.5.1.0 ring group, X columns already represented rings. Setting MAtricks From/To and applying Full left the stored dimmers without delay fields. Explicit individual delay entry produced one delay per X column, with the stored delay counts matching the column populations. The two intended cues had timing data, but removing surplus cues was denied; the resulting sequence was **not playback-ready**. This does not prove From/To is always insufficient, or that independent X/Y ranges add into a diagonal. In the XY case the operator reported the proposed fan did not work; no corrected diagonal was demonstrated.

## Playback overrides and masters

For **one timed jump**, the documented `Goto Cue <cue> Fade <duration>` crossfades to the cue in the selected sequence. Resolve the sequence explicitly if ambiguous. It changes playback, not the stored cue time, and **duration is not an elapsed-time seek**. Normal Go+ advances; Goto can also assert tracked values and produce a different look. Neither is an inspection command. Typing `Fade` avoids a key-entry ambiguity: the physical **Time** key depends on both the user profile's Time Key Target and the existing command line. Leading `Fade` targets individual programmer timing, not the duration of a jump.

| Control | What it changes in the archived 2.5 manual |
|---|---|
| **Timing master** | A reference instead of a fixed duration for cue in/out or feature-group fade/delay, a playback timing preference, or a playback command. MA documents **50 masters, 0–10 seconds**. For a stored reference, the value is taken at trigger; moving it mid-fade does not retime that transition. Check other consumers before changing a shared master. |
| **Rate** | Speeds or slows the running transition dynamically without rewriting stored times. This is the distinction to make when asked for a fader that works *during* the fade. |
| **Executor Time** | An enabled playback override for participating sequences (**Use Executor Time**). The specific 2.5 **Time Control** topic says basic timing changes, individual times and Follow/Time triggers remain as stored. The older **Cue Timing** body describes the override more broadly; check the target rather than promising it cancels every delay. |
| **Program Time** | Adds time to programmer changes, except encoder/wheel movements; recalled presets with individual timing retain it. The exception is about the *master's fade*, not a bypass for individual Delay. |
| **Speed master** | For phaser speed this sets tempo, not a cue fade in seconds. The BPM master (16 in 2.5) follows audio; moving it is not disabling detection. For manual tempo use an ordinary speed master. The 2.5 Masters Window says a CLI master value change ignores a supplied fade time; a stored plugin call is not a verified BPM ramp. |

A request to hold a running phaser at its current phase is a different task from stopping a cue fade. Playback Pause can halt fades, delays **and** phasers; a master can have multiple consumers. **Hold** is a closed-dimmer MIB instruction; **Capture** takes a static numeric snapshot, losing preset references and activating relative zero. Neither is a cue-time phase freeze. No same-sequence phase-hold recipe was verified in the reviewed case.

[Evidence, official topics and case decisions](references/evidence.md)
