# Glass-reflection retouching: accepted worked example

These are the scripts used to produce the IMG_9190 version Taylor accepted on 2026-11-17. They are preserved as code assets rather than presented as a general-purpose CLI.

| File | Purpose |
|---|---|
| `retouch.py` | Builds the smooth replacement surface, protects lettering, extends the surface to the mask boundary, composites the result, and applies a mild separate door-glare adjustment. |
| `glass_mask.py` | Traces the glass, refines the selection with GrabCut, solves a closed-form alpha matte, and estimates retained foreground colors to reduce edge contamination. |

Read [the workflow](../../references/glass-reflection-retouching.md) before adapting them.

## Run the example

Copy both scripts into a new artifact working directory and place the original converted JPEG there as `original.jpg`. Do not run the scripts in the skill asset directory: outputs are written alongside the scripts. The private source photo is deliberately not included.

```sh
uv run --with pillow --with numpy --with opencv-python --with scipy --with pymatting \
  /absolute/path/to/working-directory/retouch.py
```

The scripts write `IMG_9190-retouched-v3.jpg`, `glass-isolation-v3.png`, and `sign-retouch-mask.png` beside themselves. Rerunning overwrites those names. Disposable previews use fixed `/tmp/9190-*` and `/tmp/img-9190-*` names; concurrent runs can collide. Use separate output names when adapting the example.

The original source conversion was:

```sh
sips -s format jpeg /path/to/IMG_9190.HEIC --out /path/to/working-directory/original.jpg
```

Check orientation and color management when using another source or converter. Dependencies are not version-pinned; the retained accepted image is the visual reference, not a promise of byte-identical regeneration.

## Photo-specific assumptions

- The source was 5712 × 4284. Main tracing coordinates use a 1600 × 1200 preview; the detailed mask uses a separate 2000 × 923 sign-crop coordinate system.
- Geometry, colors, lettering extraction, branch paths, reflected-shape selections, and glare adjustments were chosen for this photograph.
- `original_mask` in the mask function signature and the unused `pockets` list remain from iteration. They are not additional controls or a general segmentation API.
- The cleaned panel is a reconstruction of a smooth surface, not recovered detail from behind reflections.
- Preserve new subjects, text, and foreground details explicitly. Do not apply this example unchanged to another photo.

## Provenance

Exact script copies came from `~/chatting/artifacts/glass-retouch-img-9190/retouch.py` and `glass_mask.py`. That directory retains `original.jpg`, the accepted output, masks, and earlier versions. No image files or credentials are included in these skill assets.
