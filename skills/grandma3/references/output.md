# Patch, attributes and output

Apply [grandma3](../SKILL.md) first. Locate the first layer that differs from expectation. Do not use Tester controls, move a fixture, activate Highlight, change a priority or restart a station to diagnose a read-only request.

## Identify the physical and logical paths

1. Resolve the exact fixture ID type, patch row, parent, subfixture, fixture type, assigned mode, addresses and breaks. Distinguish organizational parents, cells, multipatch instances and physical fixtures. Do not equate the number of tree rows with the number of lights or slots.
2. Read the assigned mode's actual definitions. Build one row per control: geometry/subfixture → attribute and function → break and relative offsets → patched universe and slots. Include geometry-reference break offsets. Follow coarse/fine order from the definition. Virtual channels can have no physical slot; follow their relations to physical channels. For hardware claims compare the manufacturer's map for the exact model, personality and firmware.
3. Before a type or hierarchy change, inventory affected programming, selection, presets, recipes, layouts, references, footprints and collisions. Check patch ownership and shared edits. If unresolved, stop. Treat the change as a migration: agree on mapping and lost attributes, preserve the native show and compare before/after in an authorized isolated copy. Never repatch to test a display problem.

## Compare like with like

- **Sheet:** identify layer, masks, readout and Channel Set display. A label in place of a number is not proof the value changed.
- **Programmer:** read the intended user's exact subfixture, attribute, layer and steps. Keep absent, zero, inherited default and active distinct. Check Highlight, Lowlight, sub-selection and which geometry owns each override.
- **Playback:** trace stored values and tracking, running playbacks, priorities, programmer precedence and relevant masters. A stored value does not establish control of the output.
- **3D:** compare a working fixture of the same type. After an MVR import check the instance `GelColor` against the archive color. Preserve intentional gels. Check master, beam, pixel and shutter controls separately.
- **Granted DMX:** in the [DMX Sheet](https://help.malighting.com/grandMA3/2.5/HTML/patch_dmx_sheet.html), rule out Follow Preview. For a documented 2.5 byte read, [GetDMXValue](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_getdmxvalue.html) takes address, universe, `false` in that order. Missing or ungranted is not zero. Compare functions, not equal offsets across different modes. Include every applicable color path, wheel, enable and intensity control before claiming identical color. Reconcile expected and returned slots, including first and last rows. Sequential samples are not synchronized captures.
- **Physical light:** require a corresponding operator observation. A grant does not prove reception or that the device is in the configured mode.

## Trace one network route

Separate MA-Net3 session membership and parameter processing from Ethernet-DMX output. For sACN or Art-Net, follow one patched universe through request and grant, enabled output row, local-to-network universe mapping, current master station's protocol interface, transport destination, switch path, receiver subscription and merge/priority rules. Check each source's numbering convention. Do not infer packet delivery from a configured row. Distinguish sender-side selection from receiver-side arbitration.

For redundancy, consider separately who can become master, remaining calculation and grant capacity, access to required inputs, and which physical outputs and network paths survive. The backup needs its own valid interface configuration. Before any rejoin establish which show copy must survive; a takeover or merge can change shared data. Do not simulate failure.

For an explicit OSC request use the `osc` skill if available. Trace direction, enabled row, interface, sender destination, listener port, prefix, address, argument types and receiver mapping. Verify the route on both ends before sending anything. A sent packet does not prove receipt or cue execution. Avoid duplicate triggers through multiple session members. Never use an output-changing cue as a connectivity probe.
