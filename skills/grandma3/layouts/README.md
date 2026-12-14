# Plot layouts for grandMA3

Design for selecting and reading a fixture at the console, not for reproducing a printed sheet at full-page zoom. **Use a large native MA canvas and large, square native fixture controls.** The PNG supplies the drawing; the MA element supplies selection, the dimmer bar and the live value. Keep the two registered, not baked together.

## Start here

| Setting | Starting point |
|---|---|
| Background | **1920 × 1080**, transparent RGBA, with a self-contained SVG master. Proof on charcoal, not white. |
| MA layout canvas | **9600 × 5400 layout units** for that image; same aspect, typically centered at `(0,0)`. This is a 5× layout scale, not a request for a giant PNG. |
| Moving lights | **100 × 100**. Give movers one size, including tilt-only motorized battens. Do not size from the drawn casing or the fixture model. |
| Practicals and other fixed units | **50 × 50** on the main overview. Give them one consistent size. |
| Sparse procession, lobby or detail | **140 × 140** worked for the procession practicals. Enlarge only that layout; use the closest pair, available label clearance and canvas edge as limits. |

These are Taylor’s preferred starting sizes, not MA limits. **Fit-to-view still fits the whole drawing.** Scaling the canvas, positions and squares together preserves their relative footprint at that zoom; it gives them room for native text and values as you zoom in. To make targets visibly larger at the *same* zoom, increase their sides relative to the canvas. Do not scale the backdrop at the same time for that request.

## Choose the job

- **New artwork:** read [Drafting and registration](references/drafting.md). Start with [the synthetic master](examples/Rehearsal.svg); it carries the approved line, color, type and layer conventions. Use a separate plate when spaces have different plan registrations.
- **Update an existing background:** replace the existing image asset in place, retaining its Image Pool identity and current Appearance/layout links. Do not create a duplicate image or appearance for each revision. If that asset is shared and replacement would affect unrelated layouts, resolve the intended scope rather than silently duplicating it. Keep rollback artwork in project artifacts, not extra live pool objects.
- **Numbers-only version:** start with the *finished* layered SVG. `artwork.py` removes only `symbols`. Every FID, leader, scenery outline, pipe label and the viewport stays put. Do not calculate label placement again. Keep both editions. An artwork request is not permission to switch a live layout.
- **Place fixtures:** use `plan.py` on the **full** master, even if the **numbers-only** PNG will be the canvas. Both have the same registration. Cross-check FIDs against the live patch. The planner writes rectangles; it cannot send commands.
- **Resize existing squares:** do not re-register, re-render or reimport anything. Use the center-preserving `resize` job in [Live layouts](references/live-layouts.md). A bigger canvas is a different operation: scale all element centers about the canvas center along with the dimensions.
- **Live changes:** follow [the main skill's connection and scope rules](../SKILL.md); use the version-matched MA Terminal. `scripts/layout.lua` requires the intended DataPool, layout number and name, and canvas appearance. It accepts an offline plan or resize request and makes **no show edits unless `apply=true`**. It does not select fixtures, set output, change the patch or save the show. Use `mvr` when reading MVR/GDTF archives.

## Runnable offline example

Run from a job directory under the project’s `artifacts/`, not in the skill. These commands do not connect to MA:

```bash
skill="$HOME/.pi/agent/skills/grandma3/layouts"
python3 "$skill/scripts/artwork.py" "$skill/examples/Rehearsal.svg" --out edition --proof
python3 "$skill/scripts/plan.py" edition/Rehearsal.svg "$skill/examples/roles.json" --out targets.tsv
```

`edition/` contains the full and numbers-only PNGs and SVGs. `proofs/` is for review, **not** the console. For new artwork, install the chosen transparent PNG under `~/MALightingTechnology/gma3_library/media/images/` with a distinct name. For an existing background revision, replace its existing asset instead of adding another named image; update the existing Image Pool object as well, preserving its links. Copying it there makes it available for import; it does not create an Image Pool object or change an appearance. Keep reusable masters, the ID map, source registration and any manual exceptions in the project.

## Placement contract

- Each direct child of the full master’s `symbols` group is `unit-<FID>` with `data-registered-xy="x y"` in **root viewBox coordinates**. The coordinate is the fixture, not the printed number. Each FID has an independent label in `ink`. Keep leaders outside `symbols`.
- [roles.json](examples/roles.json) lists one class per integer FID. Identify movers from actual Pan **or** Tilt capability, not channel-number ranges. Verify subfixtures and modes where a parent doesn't expose motion. Put confirmed exceptions in the job data, not in a universal fixture-name table.
- `unplotted: {"901": [x,y], "902": null}` means a selectable **note** target for 901, next to an explicitly unplotted label, and **skip** 902. Neither is a physical location. Never turn missing XY into `0,0` or place every extra fixture in the patch.
- Optional `keepouts` are `[x,y,width,height]` in SVG sheet units, measured down from the top left, for lettering, other controls or reserved margins. The planner cannot see arbitrary artwork as an obstacle. `sizes`, `gap` and `--max-offset` are **MA units**.
- Default: centered squares, no overlaps. The planner names conflicts rather than quietly shrinking fixtures. For close pairs, `--fit` allows small, reported nudges with each registered point still **inside its own square**. Adjusting a label/leader, or making a detail layout, is preferable to obscuring a neighbor. For a center-preserving resize, never invoke packing behind the operator’s back.

Native readout limits and the targeted apply/resize recipes are in [Live layouts](references/live-layouts.md). Do not open the console merely to create artwork, install this skill, or test the helpers.
