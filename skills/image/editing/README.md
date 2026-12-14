# Edit and restore existing images

This guide lives under `image/editing/`; `<image-skill-dir>` means `~/.pi/agent/skills/image`, where the existing helpers remain. For synthesis or model-based inpainting, also read [generation](../generation/README.md). Prefer deterministic transformations when exact content must survive.

Local image editing, retouching, and restoration.

## Prerequisites for the Python workflows

- Python 3 with `Pillow`, `numpy`, `scipy`
- Install if missing: `pip3 install Pillow numpy scipy`

---

## Local Photo Restoration and Upscaling

For a soft, noisy, or compressed photo, follow the [standard low-quality photo workflow](../references/local-photo-upscaling.md). Clean the source at native size, make a plain Lanczos control, and start with a Real-ESRGAN detail pass via `scripts/restore_photo.py`. Blend only useful model detail onto the clean base; protect text and logos, and limit the effect on faces. Compare SwinIR or SeedVR2 detail donors when needed. Inspect full-size face and lettering crops plus actual site encodes before replacing anything. Keep the original and fall back to the clean control if the AI pass does not improve the image.

---

## Glass Reflections and Fine-Edge Retouching

For glass-reflection cleanup, visible retouch boundaries, or halos around foliage and branches, read [references/glass-reflection-retouching.md](../references/glass-reflection-retouching.md).

If the cleaned surface looks right but its edge does not, fix the selection before weakening the effect. Extend the cleanup to the actual glass boundary; use a detailed mask, alpha matting, and foreground-color estimation where needed. Broad feathering can reintroduce the reflections.

The accepted worked-example scripts are bundled in [assets/glass-reflection-example/](../assets/glass-reflection-example/README.md). They include surface reconstruction, GrabCut refinement, closed-form matting, and compositing. Their coordinates and thresholds are photo-specific; copy them to a working artifact directory before adapting or running them.

---

## White Background Removal

Remove white backgrounds from images and save as transparent PNGs with clean, anti-aliased edges.

### Command

```bash
python3 <image-skill-dir>/remove-white-bg.py [options] <input> [output.png]
```

- If output is omitted, writes to `<input-basename>.png`
- Input can be JPG, PNG, or any Pillow-supported format

### Options

| Flag | Purpose |
|------|---------|
| `--invert` | Invert foreground color (e.g. black text becomes white) |
| `--color R,G,B` | Force a specific foreground color (e.g. `255,255,255`) |
| `--remove-bars` | Remove dark bars/borders touching image edges (letterboxing, etc.) |
| `--threshold N` | Distance-from-white threshold (default: 25). Raise if bg isn't fully removed, lower if edges are clipped |
| `--counter-size N` | Min pixels at upscaled resolution for interior holes to stay transparent (default: 500). Lower if small counters are being filled |
| `--scale N` | Upscale factor for anti-aliasing (default: 4). Higher = smoother but slower |

### How It Works

1. **Upscale 4x** with LANCZOS interpolation
2. **Threshold** pixels by distance from white at the high resolution
3. **Flood fill** from image edges to identify exterior background
4. **Optionally remove bars** — flood fills dark regions from edges to find borders/letterboxing
5. **Preserve letter counters** — large interior holes (A, O, G, etc.) stay transparent
6. **Fill JPEG artifacts** — small interior noise regions become opaque
7. **Uniform foreground color** — median color fill (or custom/inverted) avoids JPEG color noise
8. **Downscale** back to original size — LANCZOS averaging produces smooth anti-aliased edges naturally

### Examples

```bash
# Colored graphic on white background
python3 <image-skill-dir>/remove-white-bg.py logo.jpg

# Black text on white — make white text on transparent
python3 <image-skill-dir>/remove-white-bg.py --invert --remove-bars logo.jpg

# Force a specific output color
python3 <image-skill-dir>/remove-white-bg.py --color 255,0,0 logo.jpg red-logo.png
```

### Choosing the Right Flags

- **Colored graphic on white bg** → no flags needed
- **Dark text/logo on white, want light on transparent** → `--invert`
- **Image has black bars/letterboxing** → `--remove-bars`
- **Dark text with black bars** → `--invert --remove-bars`

### Limitations

- Designed for **white backgrounds**. Won't work on colored or gradient backgrounds.
- Uses a **uniform foreground color**. Great for single-color graphics. Multi-colored or photographic content would need the script modified to preserve original pixel colors.
- Very large images may be slow due to upscaling. Reduce `--scale` to 2 if needed.

---

## Dark Mode Conversion (Documents & Charts)

Convert a white-background document or chart to a dark/black background while keeping embedded images intact and making all text readable. Developed for gobo charts but the technique applies to any structured document with image regions surrounded by text labels.

### The Problem with Simple Inversion

- Inverting the whole image turns gobo/diagram images inside-out (black patterns become white squares).
- Just replacing white pixels with black makes all black text invisible (black-on-black).
- A flood-fill background approach has no way to invert text it never touched.

### The Technique: Protection Mask + Selective Inversion

1. **Detect content cell bounding boxes** — use row/column scanning on dark pixels to find rectangular image regions. Row bands (rows with many dark pixels) × column bands (cols within each row band with dark pixels) gives tight bboxes without morphological operations connecting everything together.

2. **Define a gobo square for each cell** — the top `cell_width × cell_width` portion of the bbox is the actual image. Any height beyond that is label text and should be treated as text, not image.

3. **Build a protection mask** covering all image squares + the footer zone (if any area is already correctly dark with colored text).

4. **Selectively invert pixels outside the protection mask:**
   - Near-white (all channels ≥ 210) → black (page background)
   - Near-dark (all channels ≤ 50) → white (text labels, headers, numbers)
   - Colored or mid-gray → unchanged (red/blue/orange text stays readable on black)

5. **Synthesize any cells that can't be preserved from the original** — e.g. an "OPEN" slot (solid white circle on white background) is indistinguishable from the background in the original. Don't try to preserve it; instead fill the cell black and draw a clean white circle programmatically.

6. **Add white borders** around each cell's image square to visually separate black image squares from the black background.

### Key Decisions

| Situation | Approach |
|---|---|
| Black square with white pattern (typical gobo) | Protect full square as-is |
| White circle on white bg (OPEN gobo) | Synthesize: fill cell black, draw white circle |
| Footer/legend bar already on dark bg | `preserve` zone — paste original pixels back |
| Page border frame (thin lines) | `black` zone — force black |
| Gap between content and footer | `black` zone — force black |
| White page margins | `black` zone — force black |
| Colored text (red SHOW, blue headers) | Falls in mid-range, passes through unchanged |
| Gray text (STOCK labels) | Same — passes through, visible on black |
| Black text labels | Near-dark → white |

### Zone Overrides

Every gobo chart is laid out differently. The gobo detection generalizes well, but footers, borders, margins, and logos vary per production. Use **zone overrides** to handle chart-specific regions.

Zone types:
- **`preserve`** — paste original pixels back untouched. Use for footers, title blocks, logos — anything already on a dark background with colored/white text.
- **`black`** — force all pixels to black. Use for page border frames, gaps between content and footer, white margins.

Zones are defined as rectangles: `[x1, y1, x2, y2]` (top-left corner to bottom-right corner, inclusive).

#### zones.json format

```json
{
  "zones": [
    {"type": "black",    "rect": [0, 50, 3295, 62],      "note": "top border frame"},
    {"type": "black",    "rect": [0, 0, 65, 2545],        "note": "left border frame"},
    {"type": "black",    "rect": [3240, 0, 3295, 2545],   "note": "right border frame"},
    {"type": "black",    "rect": [0, 2390, 3295, 2435],   "note": "gap above footer"},
    {"type": "preserve", "rect": [0, 2436, 3295, 2495],   "note": "footer text"},
    {"type": "black",    "rect": [0, 2496, 3295, 2545],   "note": "bottom margin"},
    {"type": "black",    "rect": [0, 2436, 57, 2495],     "note": "left margin in footer"},
    {"type": "black",    "rect": [3245, 2436, 3295, 2495], "note": "right margin in footer"}
  ]
}
```

Zones are applied in declared order. This matters when zones overlap — e.g. `preserve` pastes back the original footer including its white page margins, then subsequent `black` zones clean up those margins. Always put `preserve` before any `black` zones that need to fix up areas within the preserved region.

The `"note"` field is optional and ignored by the script — just for readability.

#### Workflow for a new chart

1. Rasterize: `pdftoppm -r 300 chart.pdf /tmp/chart -png`
2. Look at the PNG, identify footer, borders, margins
3. Write zones.json (or have the agent generate it after examining the image)
4. Run: `python3 <image-skill-dir>/gobo_convert.py /tmp/chart-1.png output.png zones.json`

#### Why `preserve` instead of protecting during inversion

The old approach used a `FOOTER_Y_START` parameter to protect the footer from inversion. This fails because:
- It also protects the white page background above the footer (stays white instead of becoming black)
- Dark border lines inside the protected zone stay dark and become invisible on the dark background
- Getting the exact Y position right is critical and error-prone

The `preserve` approach is better: let the full image invert, then paste the original footer back. The original footer already has the right appearance (colored/white text on dark background). No inversion artifacts, no edge cases.

### Worked Example

`gobo_convert.py` in the image skill root is the full implementation. Tunable detection parameters:
- `ROW_DARK_MIN` / `COL_DARK_MIN` — thresholds for finding content rows/columns
- `MIN_CELL_WIDTH` — minimum width of a content cell
- `INVERT_WHITE` / `INVERT_DARK` — thresholds for background and text detection
- The `paint_open_cells()` function — replace with whatever synthetic content generation your document needs (or remove entirely if all cells can be preserved from the original)

### PDF → PNG First

The script operates on a rasterized PNG. Convert the PDF first:

```bash
pdftoppm -r 300 input.pdf /tmp/output_prefix -png
# produces /tmp/output_prefix-1.png, -2.png, etc.
```

300 DPI is recommended — enough resolution for the cell detection to be reliable and for the output to be print-quality.
