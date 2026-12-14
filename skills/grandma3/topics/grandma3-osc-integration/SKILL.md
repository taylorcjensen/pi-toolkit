---
name: grandma3-osc-integration
description: Configure or diagnose grandMA3 OSC In & Out, per-row receive and command permissions, OSC control macros, cue triggers, and main/backup links. Not a replacement for MA Terminal or the receiving device's control guide.
disable-model-invocation: true
---

# OSC In & Out and external cue triggers

Use this when MA is one end of an OSC link. Load the [base skill](../../SKILL.md) if it is not already in context. For a payload question, give the address, argument type and value; don’t send it to see what happens. Use the [OSC skill](../../../osc/SKILL.md) if a local OSC client is needed, [Disguise](../../../disguise/references/osc.md) for Designer dispatch and timelines, or [QLab](../../../qlab/SKILL.md) for workspace identity, access and receiver methods. A MIDI or DMX Remote is a different input: use its matching [Remote In and Out](https://help.malighting.com/grandMA3/2.5/HTML/remote_inputs.html) topic, not an OSC address.

## Read the route in the direction of travel

On the intended station/show, inspect **Menu → In & Out → OSC** or its native objects. In 2.5.1.1, `List OSC` showed the global state and interface; `List OSC <row>` addresses a configuration line. Match the selected interface, protocol, port, prefix and, for outgoing messages, destination. A destination IP is not a source-IP filter. Different ports in the two directions can use different rows. MA 2.5 accepts individual OSC messages, not bundles.

| Intended path | Global gate | Row permission | Message contract |
|---|---|---|---|
| External sender → MA command line | Enable Input | Receive Command | `/cmd` with **one String** containing the native MA command. With row prefix `lighting`, send `/lighting/cmd`. The prefix field itself contains no slash. |
| MA command line or cue → external receiver | Enable Output | Send Command | `SendOSC <row> "/<address>,i,<integer>"` illustrates an integer argument. Use the actual receiver’s address and types. The number selects the **MA row**, not a port or cue. MA prepends the row prefix: don’t include it twice. |
| Mapped controls into MA / playback feedback out | Corresponding input/output gate | Receive / Send | Data controls are independent of command permissions. **Send = Yes** is neither required nor sufficient for `SendOSC`. |

[Station Control](https://help.malighting.com/grandMA3/2.5/HTML/network_station_control.html) puts OSC Input/Output on the **session** side: these are the *same settings* as Enable Input/Output, not another pair of gates. Enabling command reception can expose the MA command line to other senders on that network. Don’t enable every row, repurpose a shared route, or change output for an input-only request.

## Control OSC In & Out by row

- **Receive** admits mapped OSC data, not `/cmd`. **Receive Command** admits `/cmd` independently. To shut off both paths on one row, turn off both flags; **Receive None** alone only clears the data flag across rows. To shut off all OSC input, turn off global **Enable Input** without rewriting the row flags. Do not change the global gate or output settings when asked to control only one row.
- For a toggle, read the actual settings in scope; explicit Enable/Disable should set the intended state even from a mixed state. For a paired toggle that is meant to disarm before rearming, if either row flag is on, turn both off; only turn both on when both were off. Treat an unavailable read as unknown. Update the indicator from the confirmed result, not the last button pressed. A macro-updated appearance can go stale after another control changes the row and cannot indicate packet reception.
- **Do not hardcode an OSC row handle from one desk in a macro meant to run on multiple desks.** On 2.5.1.1, Full and Light in the same live show resolved the same `OSC <row>` to different handles, while the checked macro and appearance handles matched. Resolve `ObjectList('OSC <row>')` on the executing station at invocation time, require exactly one match, and derive its handle there with `HandleToStr` if needed. Confirm the row identity on each intended desk first. This follows the configured row number; recheck if rows are reordered or repurposed. Keep verified shared handles for fixed macro and appearance targets so moving or renaming a button does not break its appearance update. See [two-station evidence](references/evidence.md#two-station-osc-row-handle-reproduction).
- If a macro works on one desk but not the other, inspect the stored command and compare read-only selector and handle resolution in each invoking context before changing routing. A successful lookup and compiled/stored command confirm only those checks—not a live toggle, packet reception, or failover.

## Choose the cue action, not just its address

For an explicit jump, the String value can be `Goto Sequence <sequence number> Cue <cue number>` or, with unambiguous names, `Goto Sequence "Sequence Name" Cue "Cue Name"`. Keep quotes around names; don’t add literal enclosing quotes to the whole String in Designer’s argument editor. Specify the sequence so cue selection does not depend on the operator’s selected sequence.

`Goto` asserts tracked values. Without a timing override, None/Assert uses the timing where the values were stored; X-Assert uses the destination timing. A targeted `Go+` can trigger subsequent Follow/Time cues; jumping out of order with `Go+` does **not** itself assert tracked values. Choose for the intended playback behavior, not as interchangeable spellings of “go.”

If a direct MA send works but a **cue-originated** send does not, inspect the cue part’s Command, Command Enabled and Command Delay on the actual show. The sequence’s Cue Command can force Yes or No regardless of the stored cell. Cue commands execute on the GlobalMaster, IdleMaster or Standalone as applicable. A successful send from a laptop is not proof the sequence executed its command.

## Send to a joined main and backup

For one trigger addressed to both desks, first establish that they really are in **one joined session**. MA assigns remote command execution to its GlobalMaster, but that does not establish how many input copies reach it. A single action from dual-target delivery is conditional on the Connected backup **not forwarding its copy**; the cited manual does not specify that behavior. A saved forum account supports master-only reception in one setup, not a measured exactly-once dual-target `Go+`. Do not infer deduplication from session membership. Independent masters may both act, repeated sends to one master can repeat an action, and a trigger during election can be missed. The successor still needs a reachable, correctly configured interface. Don’t force a failover to diagnose a cue.

Designer added multiple **Send Targets** on one OSC Device in **r33.2**. For an authorized dual-destination design, use each desk’s actual IP and receive port on that device, not duplicate timeline keyframes. Check which layers share the device, enabled targets, bundle setting and Auto Resend; a command can send again on playback start. The documented roles and fan-out are not evidence of a tested handoff on the current rig.

## Locate the first missing observation

- **Nothing sent?** Look at the actual triggering cue, macro or timeline event, then its send row. A matching command `OK` is MA acceptance, not a datagram. A plugin invocation can be accepted and still log an internal send failure. Don’t replay a potentially effective command on an ambiguous result.
- **Packet arrived but nothing ran?** Check receiver dispatch: on MA, the actual master, global input, command row and resulting native command; on Designer, the bound Event Transport, engagement, loaded track, tag and play mode. A set list is not a loaded playhead. The `OscControl` keyframe returning a command is a separate path from transport feedback. A deliberately disengaged remote input is not a fault to override.
- **Need a round trip?** With authority for an isolated test, borrow the working utility cue’s *sequencing*, not its production playhead or destination. Use a harmless non-command return first. Check that ordinary Play from the intended standby state stays silent and that the dedicated trigger returns once. Don’t add a manager to a live group or re-arm it merely to test connectivity. A sidecar echo can prove a network path, not that Designer executed a cue or that show control is armed. See the [Designer test procedure](../../../disguise/references/osc.md#build-an-isolated-round-trip-test).
- **What actually changed?** For a requested end-to-end test, use receiver evidence that distinguishes before from after. In one 2.5.1.1 incident, a standalone onPC had the same sequence name and number but a different show and cue. On the actual master, the receive row was already correct; global input was off. After that gate was enabled, a direct `SendOSC` was followed by the expected active cue on the master. That demonstrated the tested round trip—not execution of the originating cue, a post-rename test, or measured stage output.

**Camera example (design, not a tested rig):** MA can address a Companion button whose BirdDog action recalls a preset. Target Companion’s configured OSC listener, **not the camera**. In the Companion 5.1 guide, `/location/<page>/<row>/<column>/press` runs down and up actions; inspect both. The historical `,i,1` was an unused argument in the inspected handler, not a press/hold switch. Check the installed module, model, firmware, button and stored camera shot. If a camera test is requested, arrange an off-air recall and let the shot settle before a cut. Separate button action, MA command-line trigger and cue-triggered execution when locating a failure. No camera movement is needed to answer a design question.

[Evidence, source versions and exclusions](references/evidence.md)
