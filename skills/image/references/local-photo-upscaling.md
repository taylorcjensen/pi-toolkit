# Low-quality photo restoration and upscaling

This is the standard workflow for small, soft, or heavily compressed event photos. **Clean at source size, run generative restoration, then blend in only the useful detail.** Start with Real-ESRGAN, not a full-frame diffusion upscale. Keep a clean Lanczos version as the reference and fallback. Generated details are plausible, not proof of what the camera recorded.

## 1. Start from the best available source

- Find the camera original or highest-resolution available download. Do not upscale a screenshot, contact sheet, cached derivative, or previous upscale when a better source exists. For an Astro `/_image` URL, decode the `href` parameter, strip the nested metadata query, and resolve `/@fs/` to the actual asset.
- Put the source, previous site asset (if replacing), and work in a durable project `artifacts/<task>/` folder. Record source URLs or paths, SHA-256, known credit, and publication status. Editing or model approval does not clear publication rights.
- For a very small input, a 2× output is a starting point, not a resolution target the image must meet. Do not upscale already adequate sources just to hit a pixel count. The helper is for opaque stills with a long edge up to 1,600 px; HEIC/RAW require an upright source-resolution RGB export first if Pillow cannot decode the original.

## 2. Prepare a clean control and a generative candidate

On Apple Silicon, install once with `bash "$HOME/.pi/agent/skills/image/scripts/setup-photo-restoration.sh"`. Requires FFmpeg, `uv`, and Python 3.12. Both model checkpoints are checksum-pinned and inference stays local. See the dotfiles README for environment setup and optional MLX-Gen.

```bash
skill="$HOME/.pi/agent/skills/image"
py="$HOME/.dotfiles/tools/photo-restoration/venv/bin/python"
restore="$skill/scripts/restore_photo.py"
# Set source and work first. The parent $work exists; each output directory is new.
"$py" "$restore" "$source" "$work/control" --prepare-only --denoise medium
"$py" "$restore" "$source" "$work/real-v1" --denoise medium \
  --protect 180,70,610,290 --face 830,350,1015,525
```

- The coordinates are examples. Measure your rectangles on `control/baseline.jpg` at its full, oriented **2× size**, as `left,top,right,bottom`. Give logos, slide text, name badges, and signs some padding so feathering falls outside the text. Supply one `--protect` per region. Use `--face` to reduce AI strength around vulnerable facial features; this is manual, not face detection. To keep a face entirely source-derived, use `--protect` there instead.
- `clean-input.png` is the lightly denoised source-size input. `baseline.jpg` uses source-resolution cleanup then 2× Lanczos. It controls the output's color and broad tones. Use `--denoise off` if the source is clean, `light` by default, or `medium` when noise competes with useful detail. Use `--shadows` sparingly. Do not compensate for noise with extra sharpening.
- `model.png` is raw model output aligned to 2× for inspection, **not** a deliverable. `restored.jpg` adds only bounded luminance detail in areas with source-supported edges and keeps the baseline under protected regions. `manifest.json` preserves parameters, coordinate boxes, and source or model checksums. No output overwrites an existing run directory. Adjust `--gain` downward in a new run if faces look too sharp or styled.
- Try `--model swinir` for a useful alternate GAN pass, especially on structure, fabric, or surfaces. Inspect it; it can alter faces or letters more than Real-ESRGAN. For additional detail where a GAN looks overly smooth, use SeedVR2 as another **detail donor**, not as the replacement image.

## 3. Optional: SeedVR2 or JPEG deblocking

Use the pinned MLX-Gen and cached 8-bit model from the dotfiles README. A four-step pass can help with regular texture in dark or flat regions, but may still add grain or invent hair and fabric patterns. Compare it with the GAN and clean control, not just the raw source.

```bash
HF_HUB_OFFLINE=1 mlxgen upscale \
  --model AbstractFramework/seedvr2-7b-8bit \
  --image-path "$work/control/clean-input.png" --resolution 2x --steps 4 \
  --seed 42 --color-correction wavelet --no-replace --output "$work/seed-detail.png"

"$py" "$restore" "$source" "$work/seed-v1" --denoise medium \
  --detail-source "$work/seed-detail.png" \
  --protect 180,70,610,290 --face 830,350,1015,525
```

Use the same baseline settings and protection boxes. If SeedVR2 is better only on hair, fabric, or a texture, feather that region of the two **finished hybrids** together. Keep the better GAN result on face, headset, and hand details; avoid seams or a different grade.

If JPEG blocks remain visible, [FBCNN Color](https://github.com/jiaxi-jiang/FBCNN) can make an alternate lossless input. Start on the source, not the already generated result. Compare it against the lighter conventional pre-clean and discard the FBCNN pass if it smooths faces unnaturally. See the dotfiles README for setup; the helper accepts `--device cpu` if MPS is unavailable.

```bash
"$HOME/.dotfiles/tools/fbcnn/venv/bin/python" "$skill/scripts/fbcnn.py" \
  "$source" "$work/deblocked.png" --quality 65
```

## 4. Review, then install the winning candidate

1. Compare clean baseline and restored candidate at the same display size. Inspect full-resolution crops of eyes, teeth, glasses, hands, hair edges, logos, text, shadows, and smooth gradients. Reject new grain, halos, line warping, misspelled text, or altered likeness. If the evidence in a tiny face is missing, leave it softer instead of inventing a face. Test a weaker pass, a different donor, or keep the baseline if no AI version improves it.
2. For a website, also inspect the real delivery encodes at lightbox and thumbnail sizes. Build a face-crop comparison and a full-frame comparison from those encodes when asking for approval. Keep the selected files, source checksums, successful parameters, and useful comparisons in artifacts.
3. When replacement is authorized, verify the staged file's format and dimensions and confirm the destination still matches the saved previous image. Install it with a same-filesystem rename, keeping the source path and expected extension. Never replace a generated image or move it to `public/`. The helper outputs sRGB 4:4:4 JPEGs for this source workflow; use a correctly encoded format if a site asset is not JPEG.
4. Check the refreshed project page or lightbox's new image URL, not an `/_image` URL from before replacement. Follow the site's build and publication rules.

**Worked example:** Crescendo Live! in `steel-blue-designs-web/artifacts/2026-11-23-crescendo-ai-restoration/` compares Real-ESRGAN, SwinIR, and SeedVR2 with the non-generative control. The selected blend added clarity to the panelists and speakers without the grain from the initial diffusion pass or rewritten slide text.
