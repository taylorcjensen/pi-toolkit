# Native MA layout geometry and safe application

**The canvas, the background image and the viewer zoom are three different controls.** On the 2.5.1.1 onPC setup the layout's `PositionX/Y` was its canvas center; `DimensionW/H` set the canvas extents. `ViewPosX/Y` sometimes read `-7000` with `ViewPosActive=No`: that was a saved viewer setting, *not* the canvas origin. An element’s `PosX/Y` is the **lower left** of its rectangle. The Lua handle can expose negative positions as unsigned 16-bit; `List`/XML often shows the signed value. Do not change `ViewPos*`, `AutoFit`, the selected layout, or a display binding just to place fixtures.

For standard centered `xMidYMid meet` artwork, project the SVG viewBox into the PNG first, **including its letterbox padding**. If the resulting image position is `(u,v)` in raster `(rw,rh)` and the native canvas is `(cx,cy,cw,ch)`:

```text
anchorX = cx + (u/rw - 0.5) * cw
anchorY = cy + (0.5 - v/rh) * ch
PosX = nearest(anchorX - side/2)
PosY = nearest(anchorY - side/2)
```

Use `plan.py` for this. It rejects stretched canvases and unsupported SVG fit modes instead of guessing. For a pure resize, recover the old center from `PosX+Width/2, PosY+Height/2`, then subtract half the new side. For a larger canvas, multiply the vector from the **canvas center** to the old element center by the canvas scale first. Use absolute target dimensions; rerunning a 100-unit request must not multiply sizes again. Allow half a unit of quantization when parity changes.

For two axis-aligned squares at fixed centers, require `max(abs(dx), abs(dy)) >= (sideA + sideB)/2 + gap`. For one common side, the closest such pair sets the ceiling; also check the canvas edges and printed labels. Use this to choose a generous size on a sparse sheet without nudging the row on a boom.

## Artwork is not patching

Prepare the transparent PNG outside any existing bound source path. Before staging it in the MA image library, inspect the existing Image's **Installed** state and consumers: the [Images manual](https://help.malighting.com/grandMA3/2.5/HTML/images.html) says Installed images update from their import archive, so replacing that source is not necessarily offline staging. **For an update to an existing layout background, replace the existing image asset in place**, retaining its Image Pool identity, Appearance assignment and layout links. Do not import a duplicate image or create another Appearance for a revision. Replacing a library file alone is not enough if the show still contains the old image: update the existing pool object's content through the target version's documented operation. Keep useful rollback artwork in project artifacts rather than extra live pool slots.

Only a genuinely new background needs an intended free Image Pool slot and a dedicated Appearance as **Canvas Appearance**. Verify the layout's actual canvas dimensions. If the existing image/appearance is shared and replacing it would affect unrelated layouts, resolve that scope before changing it; don't silently duplicate it or modify unrelated consumers. A file in `media/images/` isn't a pool object. Match the installed edition and viewBox to the placement plan (compare the embedded image or file hash if there is genuine doubt). Fit Type **Canvas** or **Both** is useful when investigating edge alignment; Fit **Elements** can crop empty margins. These are viewing choices, not coordinate corrections.

## Local Terminal recipe

Follow [the main skill's connection and scope rules](../../SKILL.md) for a live request. Verify the intended station, show, and [DataPool](https://help.malighting.com/grandMA3/2.5/HTML/datapool.html) number. Use `List DataPool <pool> Layout <n>` and, when existing geometry matters, `List DataPool <pool> Layout <n>.*`. Match the exact layout name and canvas appearance to the requested background. The helper requires that the intended pool is selected; it never changes pools for you. Keep the patch and programmer out of it. For a small display edit use one native Oops group, not an automatic XML backup or full show save.

The helper is a **local Lua file**, not a plugin to import. Prepare a short local job using the *actual absolute paths* on the running station. Tilde expansion is a shell feature; `loadfile`/`io.open` do not expand `~`. Keep show-specific job settings outside the skill. This illustrative job defaults to read-only:

```lua
local run = assert(loadfile('/absolute/skill/scripts/layout.lua'))()
local cfg = {
  pool = 1,                 -- intended, currently selected DataPool number; replace from readback
  layout = 77, name = 'Rehearsal', appearance = 'Rehearsal Numbers Only', -- replace from readback
  plan = '/absolute/job/targets.tsv',
  from = {1920,1080},       -- observed current dimensions, required if changing them
  assign = true,            -- only if native links for missing FIDs are explicitly wanted
  readouts = true,          -- opt in to ID on movers and value/bar on all; otherwise preserve flags
  apply = false,
}
local result=run(cfg)
Printf('%s', result) -- Command Line History; Echo writes only to System Monitor
```

Send a short line such as `Lua "assert(loadfile('/absolute/job/run.lua'))()"` with Enter. Long pasted terminal lines can truncate **before the final Enter**. A prompt or `OK: Lua` alone does not prove the nested work finished. Wait for the helper's `CHECK ONLY` or `APPLIED` summary naming the DataPool and layout, or its error. If the terminal cannot surface that result, capture the result or error in a local job file on the running station. Do not blindly replay an incomplete command. If live edits were requested and the target is known, `apply=true` performs the same preflight plus edits; a second approval or separate dry-run ceremony isn’t required.

For an **existing** layout use `resize` *instead of* `plan`. No `assign` and no background file changes:

```lua
-- Large working canvas, two absolute square sizes. Scales existing centers with the canvas.
cfg.plan=nil; cfg.assign=nil; cfg.readouts=nil
cfg.from={1920,1080} -- only if these are the current dimensions
cfg.resize={canvas={9600,5400}, sizes={moving=100,practical=50}}
-- Alternative for a sparse procession only: keep the current canvas AND current centers.
-- cfg.resize={side=140}
```

Specify the intended DataPool and layout number/name/appearance in every job, including `resize`. `resize.typeRoles={[fixtureTypeIndex]='moving'}` is a show-specific override for a verified patch type (e.g. movement on children only). Otherwise registered fixtures of one type share motion classification; the helper checks either the main Pan or Tilt UI channel. When applying an offline plan the explicit manifest roles control the size. `gap` defaults to one native unit in the live guard; pass the plan's gap for a stricter check. It refuses collisions rather than silently shrinking or shifting a neighbor. Use the offline fitter if a nudge is wanted.

**Scope and failure behavior:** The helper accepts empty or fixture-only layouts with unique, numeric main FIDs. It refuses unexpected elements, ambiguous or missing FIDs, unplanned existing links, locks, incompatible dimensions and out-of-bounds squares. It resolves elements by their *assigned fixture*; their index is **not** the FID. Replacing an arrangement with a plan will move fixtures to the plan: use `resize` when existing operator placement is authoritative. If the layout also contains macros, groups or decorations, don't clear it to satisfy the helper. Preserve those elements and provide a scoped job that models their occupied areas. Writes use explicit DataPool addresses. The helper rechecks the pool, canvas and background after pauses, and verifies the final links, rectangles and any requested readouts before reporting `APPLIED`. An Oops group is not an atomic transaction: a command error or concurrent edit can leave partial work. Stop and inspect before a retry; never bypass ownership or issue a blind `Oops` that could undo the operator’s later edit.

Native fixture squares can show their ID, dimmer value and bar. An image of a fixture or a typed label isn't a selectable fixture. A numbers-only background leaves the location to the native element. The reviewed MA3 2.5 material documents no dedicated live Position/Color preset-name fields inside each native fixture square. A sampled programmer preset handle is not a playback source or a dynamic label. For names, pair the layout with a Fixture Sheet showing Position and Color, Preset readout **Name**, mask **Selection Only**. Do not promise dynamic labels from static Custom Text.

MA Lighting 2.5: [Edit Layout](https://help.malighting.com/grandMA3/2.5/HTML/layout_edit.html) · [Layout View Settings](https://help.malighting.com/grandMA3/2.5/HTML/layout_view_settings.html) · [Edit Layout Elements](https://help.malighting.com/grandMA3/2.5/HTML/layout_elements_edit.html) · [Images](https://help.malighting.com/grandMA3/2.5/HTML/images.html) · [Sheet readouts](https://help.malighting.com/grandMA3/2.5/HTML/wvm_settings.html) · [Sheet masking](https://help.malighting.com/grandMA3/2.5/HTML/worldfilter_filter_rules.html).
