---
name: grandma3-network
description: Identify which grandMA3 station processes, transmits or receives each signal. Use for MA-Net sessions, failover sizing, Ethernet DMX mapping and priority, VLAN paths, RDMnet or Web Remote questions; not for switching a live show or configuring network hardware without direction.
disable-model-invocation: true
---

# grandMA3 networking

Use this when the answer depends on **which device does what**. Load the [base skill](../../SKILL.md) if it is not already in context. For a live discrepancy, identify the intended endpoint and protocol; inspect only the layer needed.

## Who needs which network?

| Signal | Where it must go |
|---|---|
| MA-Net3 | Between session members. A processing unit (PU) contributes parameter calculation and can supply physical DMX ports. That doesn't make it the Ethernet-DMX sender. |
| sACN / Art-Net output | From the session **master station** to the receivers. The protocol interface and preferred IP are station-specific: a proposed backup master needs its own suitable interface and path. An ordinary PU does not need a separate sACN connection just to process a show that uses sACN. |
| NDI into a Bitmap | The source stream must be available to **all calculating stations**, including calculating PUs, not just the master. This is an input-distribution requirement, not a reason to send sACN from each processor. |

Don't infer the generation from “NPU.” The [Session](https://help.malighting.com/grandMA3/2.5/HTML/network_session.html) topic defines the controlling stations as consoles, replay units and onPC; it includes PUs among calculating *devices*. Don't budget a native MA3 PU as the backup master. A node in sACN mode is yet another role. If MA3 hardware is running **Mode2**, this is an MA2 system: match the bundled MA2 version, compatible hardware and Mode2 capacities. Don't import MA2 connector rules into MA3. See [Ethernet DMX](https://help.malighting.com/grandMA3/2.5/HTML/dmx_ethernet.html) and [Bitmap](https://help.malighting.com/grandMA3/2.5/HTML/bitmap.html).

## What survives a failure?

For sizing, name the failure first: losing a PU is not losing the master, and continuing a session is not starting one after a power cycle. For each proposed failure, identify:

- **Control:** which surviving station can become master and which operator can control it? A station with master priority **Never** is not a fallback. Don't depend on a tie-break: the archived [Session](https://help.malighting.com/grandMA3/2.5/HTML/network_session.html) and [Master Selection](https://help.malighting.com/grandMA3/2.5/HTML/network_session_master.html) descriptions differ (slot vs. online time/IP). Session timeout is not a measured blackout duration.
- **Capacity:** distinguish unlocked parameters, actual grants and ability to calculate the show at the needed refresh rate. For a console system, use the largest console's allowance, not the sum of consoles, plus eligible PU expansion. For a cold onPC-only system, use the [onPC unlocking rules](https://help.malighting.com/grandMA3/2.5/HTML/system_parameter_expand.html). MA's [2024 already-joined onPC example](https://forum.malighting.com/forum/thread/67883-can-i-use-a-ma-processing-unit-as-an-independent-backup/) retained the existing session allowance until onPC restarted. That example does not size a laptop after loss of *all* PUs. Don't predict immediate parameter loss or darkness in last-patched fixture order from the addition rules.
- **Output:** trace the surviving node or XLR, switch, power and data path. Distinguish loss of power or the output path from an application crash: a powered XLR may retain the last calculated DMX until its configured timeout, or while power remains in **Hold** mode. Read the port's [Failure Mode](https://help.malighting.com/grandMA3/2.5/HTML/dmx_port_config.html). Holding stale levels is not continued control by fresh cues; neither silence nor continuity follows from the word “failed.” There is no blanket spare-PU count from these cases.
- **Return:** a higher-priority station joining can take over and replace shared show data. [Join a Session](https://help.malighting.com/grandMA3/2.5/HTML/network_session_join.html) also describes show-choice and conditional merge prompts. Identify which copy must survive before any rejoin; don't reconnect, pick a winner or test failover just to diagnose it.

For actual station disagreement or the licensing example's limits, see [console diagnostics](../../references/console-diagnostics.md#when-stations-disagree-after-an-accepted-change).

## Follow one universe from patch to receiver

1. **Patch and grant:** [Request Auto](https://help.malighting.com/grandMA3/2.5/HTML/patch_dmx_universe.html) requests a universe when something is patched. *Granted* reports permission to output it. Neither creates a protocol row, means values are changing, or proves receipt.
2. **Sender:** inspect the master, not a connected station's activity display. Check the protocol's selected interface, Enable Output and a valid enabled **output** row. In standalone Idle Master operation the station's corresponding **Send … If Idle Master** switch must also permit transmission. In sACN, **Setup Mode** allows node configuration traffic without level data, even with input and output off; turning it off with output enabled can start sending levels. Don't toggle it as a harmless discovery test.
3. **Mapping:** compare local first universe and Amount with the external first universe, mode, and unicast destination where applicable. [Art-Net](https://help.malighting.com/grandMA3/2.5/HTML/dmx_ethernet_artnet.html) uses net/sub-net/universe or Art-Net Absolute; don't assume the receiver numbers universes like MA. [sACN](https://help.malighting.com/grandMA3/2.5/HTML/dmx_ethernet_sacn.html) has separate input and output rows. When asked to generate rows, resolve whether “has data” means patched, granted or active, and preview the actual replacements; preserve inputs and unrelated outputs.
4. **Partial change:** row numbers can compact on deletion. If an apply stops, read the surviving row identities, enables, mappings and global state before proposing recovery. On 2.5.1.0 the old row was gone and its replacement occupied that slot; all replacement rows were disabled despite complete patch coverage. Neither replaying the whole update nor enabling every row indiscriminately is safe. Configuration readback and plugin completion aren't evidence of packets or light.

## Priority: who makes the decision?

| Question | Relevant control |
|---|---|
| Which source should the **receiver** use? | An sACN output row's numeric **Priority** applies to its transmitted universe(s). Different priorities for addresses *inside the same universe* require per-address priority (PAP), not two fixture labels. The 2.5 MA menu documents row priority, not a PAP output control. Check receiver support and behavior; a stored value is not a handoff measurement. |
| How should **MA** combine incoming DMX with local output? | MA uses configured **Input Priority**, not the sender's sACN priority, for priority-based merge. [Merge Mode](https://help.malighting.com/grandMA3/2.5/HTML/dmx_port_config.html) Off ignores the input; Prio arbitrates by priority; HTP/LowTP choose the higher/lower DMX value at each address. These aren't fades between independent shows. For many input universes, check multicast and combined input limits in the version-matched sACN topic. |
| Can some slots stay exclusively local? | MA documents sending the [entire universe](https://help.malighting.com/grandMA3/2.5/HTML/dmx.html). Unpatched isn't absent on the wire, zero isn't release, and HTP won't let a guest lower a higher local value. Design separate universes for separate ownership where possible; a same-universe filter or external merger requires specific device evidence. Don't join the desks to blend independent show files. |

For a tagged priority change, identify the intended output rows, **not fixtures or all rows carrying that universe**. A row covering multiple universes is still one row; establish which unit to count if the policy uses a majority. Check actual configured priorities when diagnosing a discrepancy. A macro's name or appearance may show only its last reported state. If a shortcut fails, get feedback from the invoking station; don't fire a live priority change to see whether the indicator follows it.

## Trace the physical path

For an offline drawing, trace each required protocol from a specific device interface through a real cable and usable switch port to its destination. VLAN labels without cable edges can pass drawing validation. Paired fiber lines labeled LAG describe design intent, not deployed aggregation. Use `production-reference` for model-specific connectors, optics and switch behavior.

[Network Design](https://help.malighting.com/grandMA3/2.5/HTML/network_design.html) requires gigabit for **MA-Net3**, not intrinsically for sACN. For older 100 Mbit/s streaming nodes MA calls for separating that protocol onto a VLAN or network **limited to that speed**. That does not mean forcing every shared trunk carrying that VLAN to 100 Mbit/s. Distinguish endpoint access ports (untagged assignment, PVID, profile) from inter-switch trunks and aggregation members; confirm neighbors rather than selecting by VLAN membership alone. Running configuration, negotiated link state and startup configuration are different facts. Don't save unrelated running changes to make a port edit persistent.

When discovery is empty, match the port, VLAN tagging, learned MAC and forwarding state first. LLDP's management IP isn't necessarily the service IP; spanning-tree *discarding* isn't link-down or authority to disable loop protection. A matched ICMP reply at the interface can coexist with ping timeout. A TCP round trip does not prove UDP OSC delivery; inspect the destination station's OSC enable and interface, not just the shared row. A discovery tool can also miss devices in one process context. Likewise a healthy NTP server replying on its own host does not establish MA client synchronization. See [OSC diagnostics](../../references/console-diagnostics.md#osc-failover-and-crash-questions); choose evidence at the failing layer, not a switch reboot or another protocol as a surrogate.

## Interfaces, browser remotes and RDMnet

- **Extra NIC:** onPC addressing belongs to the host OS. The console [Interfaces and IP](https://help.malighting.com/grandMA3/2.5/HTML/network_interface.html) topic describes rear interfaces and USB tethering for World Server access; that is not a compatibility statement for a USB adapter as another MA-Net or DMX interface.
- **Web Remote:** target a particular station's reachable interface and Web Remote enable, not the session name. Check its connection limit and login rights. The [2.5-archive topic](https://help.malighting.com/grandMA3/2.5/HTML/network_webremote.html) distinguishes up to two connections on console/replay unit from a configurable one to five on onPC. Admin, Guest and 3D cannot log in via Web Remote. Local login behavior does not imply browser access.
- **RDMnet:** distinguish fixture-side E1.20 over DMX, Ethernet E1.33 controller/broker support, and the separate sACN/Art-Net level stream. MA's [RDM topic](https://help.malighting.com/grandMA3/2.5/HTML/rdm.html) describes global and per-XLR E1.20 controls; it doesn't establish an E1.33 controller. For a Pathport OCTO, confirm SKU, firmware and controller. [ETC's documented path](https://support.etcconnect.com/ETC/Networking/Pathport_Gateways_by_Pathway_Connectivity/Enable_RDMnet_on_Pathway_Pathport_Gateways) identifies Pathport firmware 6.3.1, Concert 4.3.0 or later, gateway-wide **E1.33 RDMnet (Unsecured)** and per-output E1.20 discovery. Pathscape configures the gateway but doesn't provide the broker for those fixtures. That's a documented pairing, not a verified rig or permission to change its transport.

[Evidence and qualifications](references/evidence.md)
