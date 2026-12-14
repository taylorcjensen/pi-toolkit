"""Run one offline FBCNN Color cleanup pass on an opaque photo."""

import argparse
import io
import sys
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageCms, ImageOps


RUNTIME = Path.home() / ".dotfiles/tools/fbcnn"
# Keep interior crop origins aligned to the JPEG grid. Extra context reduces seams.
TILE = 512
CONTEXT = 64


def read_photo(path):
    profile = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB"))
    with Image.open(path) as source:
        if getattr(source, "n_frames", 1) != 1 or "A" in source.getbands() or "transparency" in source.info:
            raise ValueError("input must be a single opaque photo")
        photo = ImageOps.exif_transpose(source)
        embedded = photo.info.get("icc_profile")
        if embedded:
            if photo.mode not in {"RGB", "CMYK", "L"}:
                photo = photo.convert("RGB")
            photo = ImageCms.profileToProfile(
                photo, io.BytesIO(embedded), profile, outputMode="RGB"
            )
        else:
            photo = photo.convert("RGB")
    return photo, profile.tobytes()


@torch.inference_mode()
def restore(photo, model, device, quality):
    width, height = photo.size
    result = Image.new("RGB", photo.size)
    # Fixed quality gives all tiles the same restoration strength.
    qf = torch.tensor([[1 - quality / 100]], device=device)
    for top in range(0, height, TILE):
        for left in range(0, width, TILE):
            right, bottom = min(width, left + TILE), min(height, top + TILE)
            x, y = max(0, left - CONTEXT), max(0, top - CONTEXT)
            crop = photo.crop((x, y, min(width, right + CONTEXT), min(height, bottom + CONTEXT)))
            rgb = np.array(crop, dtype=np.float32) / 255
            pixels = torch.from_numpy(rgb).permute(2, 0, 1).unsqueeze(0).contiguous().to(device)
            clean, _ = model(pixels, qf)
            core = clean[0, :, top - y : bottom - y, left - x : right - x]
            rgb = core.permute(1, 2, 0).clamp(0, 1).mul(255).round().to(torch.uint8).cpu().numpy()
            result.paste(Image.fromarray(rgb), (left, top))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path, help="new PNG path; never overwrites")
    parser.add_argument("--quality", type=int, default=50, help="lower cleans more (0–100; default 50)")
    parser.add_argument("--device", choices=("auto", "mps", "cpu"), default="auto")
    args = parser.parse_args()
    if not 0 <= args.quality <= 100:
        parser.error("--quality must be between 0 and 100")
    if args.output.suffix.lower() != ".png" or not args.output.parent.is_dir():
        parser.error("output must be a PNG in an existing directory")
    if args.output.exists() or args.output.is_symlink():
        parser.error(f"output already exists: {args.output}")
    checkpoint = RUNTIME / "fbcnn_color.pth"
    if not checkpoint.is_file() or not (RUNTIME / "network_fbcnn.py").is_file():
        parser.error("FBCNN is not installed; run scripts/setup-fbcnn.sh from the image skill")

    sys.path.insert(0, str(RUNTIME))
    from network_fbcnn import FBCNN

    device = args.device
    if device == "auto":
        device = "mps" if torch.backends.mps.is_available() else "cpu"
    if device == "mps" and not torch.backends.mps.is_available():
        parser.error("MPS is not available; use --device cpu")

    try:
        photo, profile = read_photo(args.input)
        model = FBCNN().eval()
        model.load_state_dict(torch.load(checkpoint, map_location="cpu", weights_only=True))
        result = restore(photo, model.to(device), device, args.quality)
        with args.output.open("xb") as handle:
            result.save(handle, format="PNG", icc_profile=profile)
    except (OSError, ValueError, RuntimeError, ImageCms.PyCMSError) as exc:
        parser.exit(1, f"fbcnn: {exc}\n")
    print(f"Wrote {args.output} ({photo.width}×{photo.height}, {device}, quality {args.quality})")


if __name__ == "__main__":
    main()
