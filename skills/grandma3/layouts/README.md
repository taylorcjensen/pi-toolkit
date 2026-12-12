# Offline plot to layout plan

Use [grandma3](../SKILL.md) for scope and authorization. These Python 3.9+ helpers do not connect, import an image, create a layout or change the show. They produce registration evidence and a placement plan for integer fixture IDs. Do not feed untrusted SVGs, scripts or external resources to a renderer. Use a reviewed local master and a private working directory.

## Register landmarks

Identify the correct plan viewport, crop, orientation and units. Remove title blocks and duplicate viewports from consideration. Match well-spaced, unambiguous landmarks visible in both frames. Pick a maximum acceptable residual in **destination units** before fitting. Use at least three non-collinear fit points and a separate check. For example, save this synthetic identity case as `ties.csv`:

```csv
id,role,src_x,src_y,dst_x,dst_y
a,fit,0,0,0,0
b,fit,400,0,400,0
c,fit,0,200,0,200
d,check,300,150,300,150
```

```bash
python3 "$skill/layouts/scripts/register.py" ties.csv --tolerance 1
```

Use `--flip-y` only for opposite handedness. The JSON matrix maps `[src_x, src_y, 1]` to destination coordinates by row. This is a similarity transform (uniform scale, rotation and translation), not a perspective correction. Review every residual and outlier; lack of an independent check is provisional even on successful exit. Stop for mismatches, collinearity or unexplained scale differences. Do not force a fit across unrelated viewports.

## Prepare anchors and inventory

Apply the verified transform to the actual fixture centers. Record the resulting **root viewBox** coordinates on the immediate children of one top-level `symbols` group. Child geometry is not measured. Use an SVG namespace, integer width and height, no root or symbols-group transform and `xMidYMid meet`. Keep the same crop, padding and aspect ratio when preparing the background. Example `master.svg`:

```svg
<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 400 200">
  <g id="symbols">
    <circle id="unit-7" data-registered-xy="80 60" cx="80" cy="60" r="6"/>
    <circle id="unit-9" data-registered-xy="300 150" cx="300" cy="150" r="6"/>
  </g>
</svg>
```

Reconcile the role lists against an independent patch inventory, not just the drawing. Assign each positive integer FID once. For unplotted fixtures supply an explicit note anchor in SVG units or `null` to skip and report. Never invent placement. `keepouts` are `[x,y,width,height]` in SVG coordinates. Canvas center, dimensions, button sides and gap are integer layout units. Example `roles.json`:

```json
{"canvas":{"center":[0,0],"size":[2000,1000]},"roles":{"moving":[7],"practical":[9,11]},"sizes":{"moving":100,"practical":50},"gap":5,"unplotted":{"11":null},"keepouts":[[170,80,20,20]]}
```

## Project and verify

```bash
python3 "$skill/layouts/scripts/plan.py" master.svg roles.json --out placement.tsv
```

Use a fresh output path each run. The header gives the plan format and version; the canvas row gives center and dimensions. Fixture rows give FID, role, source (`plot` or `note`), lower-left X/Y and square side. The projection includes letterboxing and reverses the SVG Y direction. Do not flip the projected result again.

If the operator permits displacement, `--fit --max-offset 20` allows bounded adjustments per axis and requires optional `z3-solver` when conflicts need solving. Each mark must remain inside its own button. Review all nudges, keepouts and skipped IDs. Resolve infeasible neighborhoods with a revised design or a detail layout, not silent shrinkage. Confirm that distant anchors still align, labels are legible and hit areas are clear at the actual display size. A collision-free plan does not verify rendered alignment.

The TSV is not an MA import format. For authorized implementation, back up the show, inventory layout and appearance dependencies, preserve object identity, locked and unrelated elements, and verify real position, size, fixture association and background registration by readback. Never trigger controls to validate placement.
