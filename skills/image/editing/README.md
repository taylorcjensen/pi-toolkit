# Edit and restore existing images

Prefer deterministic transformations when exact content must survive. For synthesis or model-based inpainting, also read [generation](../generation/README.md). Use a separate working copy. Keep the original dimensions, aspect ratio, color profile and transparency where the target supports them unless the task specifies a change. Check orientation before measuring crop coordinates. Don't silently discard animation or extra pages.

## Conversion and enlargement

For a single still, use an available local editor. For example, with ImageMagick 7 and an unused output name, make a proportional Lanczos control from a JPEG at the requested width (here 1600 pixels):

```bash
magick input.jpg -auto-orient -filter Lanczos -resize 1600x control.png
magick identify control.png
```

Omit `-filter Lanczos -resize 1600x` for conversion alone. If the target format lacks alpha, composite onto the intended background before encoding.

For a soft, noisy, or compressed photo:

1. Clean the source at native size. Compare against the original to avoid removing texture. Make a plain Lanczos enlargement of the clean image.
2. If restoration warrants it, use an existing authorized local restoration model on a copy. Check the rights to the model and weights for the intended use. Don't download or run untrusted code or weights.
3. Align both outputs. Blend only useful detail onto the clean control through a mask. Protect text and logos, and limit changes to faces. Don't present inferred detail as recovered fact.
4. Compare full-resolution crops of faces, lettering and repeating texture, then check the final encode at display size. Keep the clean control if the model invents marks or does not improve it.

## Glass reflections and fine edges

Separate the surface from foreground edges. Reconstruct the surface from adjacent clean regions with matching light and texture. Keep perspective and structural lines intact. If the surface looks right but its edge does not, fix the selection before weakening the effect.

Extend cleanup to the actual glass boundary. Keep hard foreground regions, mark a narrow unknown band around fine branches or hair, then refine the alpha matte there. Estimate the foreground color at mixed pixels before compositing over the cleaned surface; reusing pixels mixed with the old background can create halos. Broad feathering can reintroduce reflections. Check boundaries and untouched regions against the original at full size.

## White background removal

Use [remove-white-bg.py](../remove-white-bg.py) only on **opaque, single-color artwork on white**. It replaces all foreground colors with one median or specified color. For a photograph, a gradient, existing alpha, or multiple colors, use a subject mask and retain the original foreground pixels instead.

Requires Python 3 with Pillow, NumPy and SciPy. Set `IMAGE_DIR` to the absolute directory containing this skill's `SKILL.md`. Use a distinct, unused PNG path; the helper refuses to overwrite files.

```bash
python3 "$IMAGE_DIR/remove-white-bg.py" mark.jpg mark.png
python3 "$IMAGE_DIR/remove-white-bg.py" --invert --remove-bars title.jpg light-title.png
```

| Flag | Purpose |
|---|---|
| `--invert` | Invert the sampled foreground color, e.g. black text becomes white. |
| `--color R,G,B` | Force a specific foreground color instead, e.g. `255,255,255`. |
| `--remove-bars` | Drop dark components touching the edges. Avoid if artwork also touches an edge. This bypasses small-hole filling. |
| `--threshold N` | Distance from white (default 25). Raise if background remains; lower if edges are clipped. |
| `--counter-size N` | Minimum hole area in upscaled pixels (default 500). Lower if small letter openings fill in. |
| `--scale N` | Supersampling factor (default 4). Use a smaller positive integer for large images; memory grows with pixel area. |

Check the saved PNG over both dark and light backgrounds. Inspect counters, border cuts, fringes and alpha, not just the foreground color.

## Dark mode for documents and charts

A whole-image inversion changes embedded photos. Replacing only white hides black text. Instead:

1. Locate image regions and existing dark legends. For a grid, scan rows for bands of dark pixels and scan columns within each band to separate cells. Exclude labels from the image boxes. Check the mask over the original.
2. Protect these regions. Elsewhere, map near-white pixels to black and near-black text to white. For 8-bit RGB, start with all channels at least 210 and all channels at most 50 respectively. Adjust for the source. Preserve colors unless they lose contrast; check antialiased edges.
3. Restore protected content from the source. Correct borders, gutters and page margins separately. Add thin separators if dark tiles merge into the background. Don't infer a missing symbol from a blank cell.
4. Compare labels, images, legends and page edges against the original. For a PDF, keep the source; raster derivatives do not preserve selectable text or vector geometry.
