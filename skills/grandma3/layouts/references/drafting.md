# Drawing and registration

## What survives the simplification

Use the lighting plot for FIDs, symbol orientation and what hangs where. Use the cleaner scenic plan for recognizable footprint cuts. Use the MVR to corroborate the physical centers and purposes; use the running patch to decide what is selectable. None of these sources substitutes for the others. A focus position, a hanging position name, a unit number and a fixture ID are different things.

With vector PDFs, inspect paths and text runs before reaching for OCR. One ID may be split across consecutive runs. Distinguish the unit number from the FID. Associate it with the actual casing or insertion point, not the centroid of the printed number. Detail bubbles can repeat a fixture at a different scale. Don't assume Vectorworks drawing-order gaps, fill colors, path counts, source pages or font names from one export identify fixtures in the next.

Read MVR matrices in their scene hierarchy: resolve ancestor transforms before using fixture XY. No matrix is not a measured zero. A repeated XY, detail view that contradicts the patch, or a fixture known only by boom name needs a decision: use a defensible plotted mark, mark it unplotted, or leave it out. Record the exception with the source. Do not rewrite an MVR or patch to make an illustration agree.

### Fitting a different sheet or MVR

If the coordinate mapping is not already known, pick named non-collinear landmarks near the outer extents and one independent interior check. Never pair landmarks solely because they happen to be near each other on screen. For uniform scale, rotation and translation:

```bash
python3 "$skill/scripts/register.py" landmarks.csv --tolerance 1.5 --flip-y > registration.json
```

[Example landmark pairs](../examples/landmarks.csv). CSV columns: `id,src_x,src_y,dst_x,dst_y,role` with `role` equal to `fit` or `check`. Tolerance is in **destination drawing units**; choose it from the line weight and how far a wrong anchor could move before selecting the wrong fixture. `--flip-y` explicitly reverses handedness (often MVR Y-up → PDF/SVG Y-down); omit it for sheets with the same handedness. The two output matrix rows map `[source_x, source_y, 1]` directly to destination XY; don't flip again. Review residuals and excluded ties. A false fit can look good along one straight truss. Stop if independent corners disagree; check scale, viewport, orientation and parent transforms before considering any non-uniform distortion.

## The accepted drawing style

The background is transparent, meant to sit on a dark console. Print information only once. **No title block, key, floating legend, giant nameplates or opaque panel behind each label.** Keep street or entrance orientation if it helps someone find a fixture. Separate real spaces rather than squeezing unrelated plans into one rectangle.

| Layer | Treatment used on the approved plates |
|---|---|
| Architecture | Restrained gray wall cuts (`#85969B`); secondary detail `#91A3A8`, low opacity. Keep the doorway, apron or stairs a human uses for orientation. |
| Scenery | One warm copper outline `#C99570`, very light warm fill `#BD865F`; a few finer contours `#BD9476`. Don't give scenery the paired outline of a pipe. |
| Lighting positions | Pale steel-blue **paired rails** `#A2C5CE` around a narrow translucent bed `#5B8594`, with small end caps. Number and name the actual positions *along* the rails; keep the reading direction upright. |
| Locations | Uppercase **Iosevka Etoile Medium**, `#F1C392`. Number, oblique and name share the first baseline. Use a hanging indent for wrapped names. |
| Pipe labels | **Iosevka Aile Semibold**, `#ACD5DF`, kicked slightly off the rail; short ties only when needed. |
| Fixture IDs | **Iosevka Semibold**, `#FBF6E9`. A very narrow glyph-shaped halo `#11191D`, not a rectangle. Near adjacent fixtures, share a baseline/read side or fan leaders in monotone order. |
| Notes | Regular monospaced **Iosevka** in `#C2CAC4`; clearly distinguish an unplotted note from a plotted point. Keep the selectable note target off the lettering. |

On the main plate, scenic names were about 19 sheet units, pipe labels 15.1, and FIDs 16.4 (15.2 in dense fan-outs). Those are values in that master’s viewBox, **not** universal font sizes for every plan. Preserve the hierarchy and proof at console size. Never buy space for a label by moving the fixture. Reserve room for the *native square*, not just the thinner PDF casing.

### Reusable master

[Rehearsal.svg](../examples/Rehearsal.svg) is an invented example with the palette, rails, lettering roles, anchored silhouettes and fanned IDs. [See the rendered style proof](../examples/style-proof.png). Replace its geometry with the actual drawing. Its simple demo symbols are not fixture-library profiles. Use individual paths extracted from the plot when a full-symbol graphic is requested. For the original accepted visual on this Mac, see `~/chatting/artifacts/balkan-ma3-layout-261118/editions/R2/proofs/`; no production PDF, MVR or font file is bundled in this skill.

Keep `ground`, `rig`, `leaders`, `symbols` and `ink` distinct. In a new recipe use a single-line `<text data-face="id" x="…" y="…" font-size="…">123</text>`. The helper optically centers the ink vertically; `text-anchor` is start/middle/end. `scene`, `position`, `id` and `note` select the actual local Iosevka faces (no silent substitutes). `transform` can rotate a rail label. Split multiline labels into explicitly placed lines. For an external SVG, use that text format or outline the text and tag each separate fixture label under `ink` with the exact FID, for example `<g aria-label="101">…</g>` for `unit-101`. Outlining by itself does not supply that label metadata. Keep reference assets self-contained.

The renderer freezes the lettering into vector paths once, then removes only the top-level `symbols` group for the alternate. Rails and leaders continue underneath the native buttons. Both versions share the original viewBox, image dimensions, registration and lettering. Rasterize at 2× and downsample premultiplied alpha (`RGBa` → Lanczos → `RGBA`) to avoid dark fringes. A charcoal proof is a separate output. Don't stretch a 1920 × 1080 PNG into a 9600 × 5400 bitmap to get a larger MA canvas.
