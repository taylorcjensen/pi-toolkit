# Designer OSC cueing and round trips

- [Trace both directions](#trace-both-directions)
- [Diagnose in delivery order](#diagnose-in-delivery-order)
- [Build an isolated round-trip test](#build-an-isolated-round-trip-test)

Inspect the actual project's OSC devices and timeline. Two directions can share an OSC Device but use different UDP endpoints, addresses, and handlers. Keep show-specific settings in the notebook, not in reusable commands.

## Trace both directions

| Direction | What has to match |
|---|---|
| Controller → Designer | Sender's target and prefix → project's `OscDevice` receive port and IP filter → `EventTransportOSC` bound to that device → configured Cue address, search scope, and cue play mode → engaged Transport Manager, intended track/set list, and matching Cue tag. |
| Designer → controller | Timeline `OscControl` command keyframe → its `OscDevice` → enabled Send Target IP/port and bundle setting → receiver's input enable, port, prefix/address, and argument types → intended target cue or effect. |

For inbound setup, open Designer's Devices manager to inspect the OSC Device; right-click **Transport** to see its Event Transports. The normal Cue address is `/d3/showcontrol/cue` and the default receive port is UDP `7401`; both can differ by project. Prefer targeting the intended host directly over broadcast. One device, port, and Cue address can feed several managers; a separate manager or set list is **not** a separate UDP listener.

A regular Cue message carries one to three numeric components. For cue tag `1.2.5`, send the configured address with three OSC **integer** arguments `1`, `2`, `5` (type tags `,iii`), not the string `"1.2.5"` or a single float. Float Cue is a different address/encoding; consult the manual for senders that only support floats. Cue search can be **Local** (loaded track only) or **Global** (the manager's current set list). In `Stop` mode it locates but does not play the section; `Play to end of section` can run output.

For outbound setup, inspect the actual `OscControl` layer, its **Command**, **OSC Device**, and **Auto Resend** settings. **On command keyframe** can also send when playback starts while a command is current. A timeline command is distinct from transport feedback; seeing a packet from a transport does not establish that the layer command ran. Verify that enabled destinations and message bundles match what the receiver expects.

## Diagnose in delivery order

1. **Arrival:** Verify the sender's output row, final address (including any prefix), numeric types, destination IP/port, and Designer's receive IP filter. Check a passive capture or configured [OSC Tester](https://help.disguise.one/designer/devices/osc-tester) before changing a show. A UDP send reports local delivery to the socket, not Designer acceptance.
2. **Dispatch:** If packets arrive but nothing moves, verify the active Transport Manager or MultiTransport, engagement, `EventTransportOSC` binding, Cue tag, search scope, cue play mode, and timecode state. See [the HTTP read paths](designer-api.md#read-the-session). A test manager existed but didn't respond until it was part of the active MultiTransport on one build; don't add it to a live group just for diagnosis.
3. **Return:** If the playhead moves with no return, check that it actually played through the layer/keyframe; inspect resend mode, send targets, and bundle compatibility. If a packet leaves Designer but the other desk does nothing, check its input enable, port, address/prefix, payload, and current show/session. For grandMA3 specifically, check global **Enable Input** and the receiving OSC row on the actual show master. A standalone onPC can be running a different project; read back on the real recipient.

## Build an isolated round-trip test

First inspect a known working utility cue in the current project without firing it. Borrow its proven sequencing, not its show destination. A utility track can have enabled graphics, media, or external actions even if the target section looks empty. Prefer a separate track, single-track set list, and test Transport Manager with its own non-conflicting Cue address. Clear any inherited test Event Transport mappings that would respond to ordinary show OSC. Only engage or add it to a live MultiTransport if authorized: that can change what global Play or Stop affects.

For a test meant to send one message and nothing else:

1. Use a separate cue-tagged test section with no video, graphics, audio, or DMX. Put a short `OscControl` layer there with an inert initial command, then one command keyframe after entry. End the layer before the section hold so resuming doesn't resend it. Configure the cue action to **Play to end of section**. Leave production transport feedback and shared devices unchanged.
2. Keep the test section out of the ordinary playback path. One working pattern used an initial standby section with a `TrackJump` that skips to a stopped idle position past the test; the dedicated cue jumps directly to the test section instead. A section boundary alone does not prevent full Play from reaching it. Check the actual project's entry points and how the active group behaves.
3. Start with a harmless, non-command OSC address into an approved listener. In a safe test context, exercise only the identified test transport: ordinary Play from standby should return **no** probe, and the dedicated cue should return **one** packet and stop/hold at section end. Check repeatability and what happens on resume where relevant. Install the real outbound command only when authorized and after checking the receiving cue's actual effects.
4. If a real end-to-end test is requested and safe, send the configured trigger and confirm the receiver reached the expected cue or state on the real show. An outbound packet alone is only proof of the transport leg.

Vendor references: [OSC Device](https://help.disguise.one/designer/devices/osc-device), [OSC Transport Setup](https://help.disguise.one/designer/timeline-tracks-transports/osc/setup-osc-transport), [Controlling the Transport](https://help.disguise.one/designer/timeline-tracks-transports/osc/controlling), [Cue syntax](https://help.disguise.one/designer/timeline-tracks-transports/osc/triggering-cues-with-osc), [OscControl layer](https://help.disguise.one/designer/layers/layer-types/control/osccontrol), [TrackJump layer](https://help.disguise.one/designer/layers/layer-types/control/trackjump).
