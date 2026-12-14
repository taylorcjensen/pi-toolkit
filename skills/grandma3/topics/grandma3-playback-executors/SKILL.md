---
name: grandma3-playback-executors
description: Resolve executor assignments, key and encoder behavior, sequence and group master levels, playback priorities, running sequences, cue jumps and automatic loops. Not fixture programming or permission to fire playback.
disable-model-invocation: true
---

# Playback, executors and masters

Use this when the question is **what a control operates, what will trigger next, or why a playback does not own the output**. Load the [base skill](../../SKILL.md) if it is not already in context. Configuring a key does not authorize pressing it.

## Find the object behind the control

An executor is a handle on a page, not a sequence pool number. A sequence can run without an executor. Resolve the DataPool, page and assigned object before interpreting a key. **Selected, displayed and running are different:** a Sequence Sheet may be linked to a fixed sequence, the selected sequence, or LastGo for that user profile. Bare `Executor`, `Sequence` and `Cue` addresses have selection effects; inspect with an explicit function instead.

- **Is it running?** Record the starting command-line destination. `ChangeDestination RunningPlayback` then `List` lists the contents; restore the starting destination afterward. Listing the container alone can return its own row, not the playbacks. Active status does not identify which attributes a sequence currently controls.
- **Where is it used?** `ListReference Sequence <id>` reports tracked references and dependencies. “No references” answers that question, not “no macro text, cue command, plugin or external caller can trigger it.” Inspect those paths only to the extent needed. Don't run a command to resolve its target.
- **Unassign or delete?** Removing the executor assignment on the verified page leaves its pool object intact. Deleting the sequence itself is a different request. Removing a Group Master's executor handle does **not** lift the group's limit; deleting the pool group can empty its executor and remove a recipe selection. Empty membership alone is not evidence of no consumers.

## Configure a key without changing its neighbors

Distinguish **the assigned object**, **the function on a physical control**, and **the reusable executor configuration**. An empty executor takes the default for the assigned object *type*. Replacing an object on an occupied executor does not recall that default. The reviewed 2.5 topics document no per-sequence executor default that travels with a particular sequence. Load a configuration onto the specific executor when that's the intent; recasting a shared configuration changes other consumers.

1. For a block of keys, inspect the owner, its footprint, and the physical slots it occupies. On 2.5.1.1, expanded sequence executors included `Proxy` slots pointing to a sequence-holding `Executor`. Use the owner to identify the block; use the **specific physical key** for the function. Do not infer other pages' addresses from an old offset or fill gaps in an ambiguous range.
2. Inspect press, release (unpress), custom commands and MA-modified functions that could be displaced. `Assign <function> At Page <page>.<key>` assigns a function; the bare function would perform playback. **The assignment manual warns that CLI function assignment removes a configured unpress function; changing the press function in the Assign Menu does not.** If unpress must survive, don't issue the destructive form. Do not infer preservation from a case where unpress was empty.
3. Match the gesture. `Go+` advances; `Go-` goes back. The fast arrows `<<<` / `>>>` skip stored cue timing, use playback preference timing, and do not trigger subsequent Follow/Time cues. `Toggle` switches active/inactive. Rotation has its own function and per-click step size, including a separate MA-modified resolution. For “Toggle on press, Master on turn,” preserve an already correct Master assignment. In a 2.5.1.1 case, changing `KeyPress` and `EncoderResolutionNormal` yielded `Toggle | Master | 3.00` in the stored rows. That was configuration readback, not a physical knob test or a universal preferred step.
4. For independent custom buttons, keep each intended Group or Sequence assigned and configure its specific trigger. Use **Add Executor** for an intentional caller-relative command; don't append the caller again to an already page-qualified target. Inspect the resulting command and **Use Custom Command** state; don't press the key to check them. Different key/encoder triggers can use different property identifiers. In one stored command, Add Executor appended `Page 1.426`; disabling it removed that suffix without a playback test. Source: [Assign executors](https://help.malighting.com/grandMA3/2.5/HTML/executor_assign.html).

## Choose the master by what should change

| Operator's intent | Control and consequence |
|---|---|
| Set one sequence's intensity master to full | `FaderMaster Sequence <id> At 100` sets its master, not fixture programmer data. Check Auto Start/Stop if crossing zero matters. |
| Inhibit several sequences together | A shared **Playback Master** inhibits dimmer contribution from its assigned sequences. It doesn't send Go. For joint Go, look at a **Tag with Forward Commands** instead; check its actual references and Kill settings before recommending a trigger. |
| Master fixtures irrespective of which list supplies them | A native **Group Master** operates on one assigned Group. For one control over a combined fixture set, consider a combined group; that does not link the existing groups' faders. For independent control, keep separate groups. Inspect mode: Positive/Negative limit differently where membership overlaps; Scaling multiplies; Additive contributes intensity. Equal membership does not imply equal playback behavior. |
| Set a group master to zero, or fade it | A directional set is not a toggle that might turn it back on. Full/Zero set levels; Flash/Black are momentary. In the 2.5 `FaderMaster` documentation only Sequence and Preset honor the command's fade time; Group masters snap. A stored custom command calling a fade plugin is not proof of a timed move. |

**Direction matters.** Auto Stop turns playback off when its master moves to zero; it doesn't establish that an external Off drives the fader to zero. A Temp fader controls playback *as the operator moves it*. Ask whether “go down” means the virtual level or physical travel and what stopped the playback. Stomp acts on a phaser; Off when Overridden can turn a sequence off when another sequence has taken over **all** its attributes. Neither is evidence of an automatic motor reset. The reviewed cases did not establish such a reset.

## Resolve competing output at the right layer

Start with the **same fixture and attribute** in the relevant active sources. A stored record is not evidence of current control. Sequence priority is a property of the sequence: HTP uses the highest intensity (other parameters use LTP); LTP resolves competing values by recency within the applicable priority. Soft LTP concerns a master-driven handoff between active sequences at the same LTP priority, not a promise that a Go or Goto will produce a smooth move.

- **Programmer versus cue:** Freeze gives the programmer priority over ordinary playbacks; Super playback still outranks it. Freeze is not user isolation or an automatic staging step.
- **Solo versus a sequence:** Solo suppresses unselected fixture intensities, even over Super playback. Swap Protect and Kill Protect are not Solo protection. The reviewed sequence settings document no sequence-only Solo exemption. Fixture **Master React = None** also excludes the fixture from group masters and the grand master; that is a patch-wide change for those fixtures, *not* a way to protect only one sequence. Don't substitute a patch change or park.
- **“Will it be visible?”** Consider the starting and returning playbacks, current or tracked position and dimmer, cue/OffCue timing, and whether dark preparation actually occurs on this entry. A pickup or a reordered startup may skip that preparation. Report conditional movement risk, not physical output; see [native inspection](../../references/inspection.md#sequences-and-tracking).

## Trace the next cue without playing it

First decide whether the operator wants to **prepare**, **trigger**, or **repeat**. Qualify the sequence if it is not intentionally the selected one.

- `Load` prepares a specific next-Go destination. Taylor reported that loading a Follow cue did **not** start it. For a direct jump, `Goto Sequence <sequence> Cue <cue>` triggers now and asserts tracked values; the result can differ from normal Go. The playback chapter also documents a **specified-cue Go+** which permits subsequent Follow/Time cues. For “the cue before a numbered cue,” resolve its actual predecessor from the intended list, including gaps and decimals. “Previous” is relative to the current cue. Playing the anchor first and backing up can change output or execute its cue command; it is not a lookup.
- **Whole list or section?** Follow waits for the previous transition, including individual timing, plus any Follow wait. Time counts from the previous trigger. Wrap Around permits returning to the first cue; it is not by itself a repeating trigger. Inspect the first cue, the last cue and the OffCue: assigning an OffCue trigger disables Wrap Around. Restart Mode governs a restart after Off, not the last-to-first link. For a loop *within* a list, look for a cue/part command that actually triggers the return target, and identify an explicit exit outside that path. A proposed return/exit command is not a tested loop.
- Read enabled flags, command delay, sequence-level Cue Command override and any called macro rows. Temp fader/crossfader actions do not execute cue commands even with Force Yes. A row named “Off” or a matching final look does not prove a shutdown or the order in which fixtures light up. `Off Sequence <id>` stops that sequence; don't substitute an all-playback stop.
- **One-shot acceptance:** if an edit was intended to leave only a short chain and deleting obsolete cues failed, report the surviving reachable cues and warn against playback. An inactive sequence, or success storing its first cues, does not mean the chain is safe to run.

[Evidence and versioned manual topics](references/evidence.md)
