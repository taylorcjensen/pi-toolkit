#!/usr/bin/env python3
"""Remove white background from an image and save as transparent PNG.

Usage:
    python3 remove-white-bg.py [options] input.jpg [output.png]

Options:
    --invert            Invert foreground color (e.g. black text -> white)
    --color R,G,B       Force a specific foreground color (e.g. 255,255,255)
    --remove-bars       Also remove dark bars/borders touching edges
    --threshold N       Distance-from-white threshold (default: 25)
    --counter-size N    Min pixel count for interior holes to stay transparent (default: 500)
    --scale N           Upscale factor for anti-aliasing (default: 4)

If no output is given, writes to <input>.png (must not already exist).

Technique:
    1. Upscale Nx with LANCZOS for supersampled anti-aliasing
    2. Threshold pixels by distance from white
    3. Flood fill from edges to identify exterior background
    4. Optionally flood fill dark regions from edges to remove bars/borders
    5. Preserve large interior holes (letter counters like A, O, G, etc.)
    6. Fill small interior artifacts (JPEG compression noise)
    7. Use median foreground color (or specified color) for clean uniform fill
    8. Downscale back to original size — LANCZOS produces smooth AA edges
"""

import sys
import os
import argparse
import numpy as np
from PIL import Image
from scipy import ndimage


def remove_white_bg(input_path, output_path, invert=False, color=None,
                    remove_bars=False, threshold=25, counter_size=500, scale=4):
    img = Image.open(input_path).convert("RGBA")

    # Upscale for supersampled anti-aliasing
    big = img.resize((img.width * scale, img.height * scale), Image.LANCZOS)
    arr = np.array(big, dtype=np.float64)
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]

    # Distance from pure white
    dist = np.sqrt((255 - r) ** 2 + (255 - g) ** 2 + (255 - b) ** 2)

    # Binary alpha at high resolution — dark pixels are foreground
    dark = dist > threshold

    if remove_bars:
        # Flood fill from edges on DARK regions to find bars/borders
        labeled_dark, num_dark = ndimage.label(dark)
        border_dark = set()
        border_dark.update(labeled_dark[0, :].flatten())
        border_dark.update(labeled_dark[-1, :].flatten())
        border_dark.update(labeled_dark[:, 0].flatten())
        border_dark.update(labeled_dark[:, -1].flatten())
        border_dark.discard(0)
        bars = np.isin(labeled_dark, list(border_dark))
        # Text = dark but not connected to edges
        foreground = dark & ~bars
    else:
        # Standard: flood fill from edges on LIGHT regions to find background
        bg_mask = ~dark
        labeled, num_features = ndimage.label(bg_mask)

        border_labels = set()
        border_labels.update(labeled[0, :].flatten())
        border_labels.update(labeled[-1, :].flatten())
        border_labels.update(labeled[:, 0].flatten())
        border_labels.update(labeled[:, -1].flatten())
        border_labels.discard(0)

        exterior_bg = np.isin(labeled, list(border_labels))

        # Preserve large interior holes (letter counters) as transparent
        interior_labels = set(range(1, num_features + 1)) - border_labels
        for lab in interior_labels:
            region = labeled == lab
            size = region.sum()
            if size >= counter_size:
                exterior_bg[region] = True

        foreground = ~exterior_bg

    if not foreground.any():
        raise ValueError("No foreground detected; check threshold and border removal")

    # Determine fill color
    if color:
        fill_r, fill_g, fill_b = color
    elif invert:
        # Invert: sample median foreground color, then invert it
        fg_mask = foreground & (dist > 60)
        if fg_mask.any():
            fill_r = 255 - np.median(r[fg_mask])
            fill_g = 255 - np.median(g[fg_mask])
            fill_b = 255 - np.median(b[fg_mask])
        else:
            fill_r, fill_g, fill_b = 255, 255, 255
    else:
        # Sample median foreground color
        fg_mask = foreground & (dist > 60)
        if fg_mask.any():
            fill_r = np.median(r[fg_mask])
            fill_g = np.median(g[fg_mask])
            fill_b = np.median(b[fg_mask])
        else:
            fill_r = np.median(r[foreground])
            fill_g = np.median(g[foreground])
            fill_b = np.median(b[foreground])

    # Build result with uniform foreground color
    result = np.zeros_like(arr)
    result[:, :, 0] = np.where(foreground, fill_r, 0)
    result[:, :, 1] = np.where(foreground, fill_g, 0)
    result[:, :, 2] = np.where(foreground, fill_b, 0)
    result[:, :, 3] = np.where(foreground, 255, 0)

    out = Image.fromarray(result.astype(np.uint8), "RGBA")

    # Downscale — LANCZOS averaging produces smooth anti-aliased edges
    final = out.resize((img.width, img.height), Image.LANCZOS)
    with open(output_path, "xb") as stream:
        final.save(stream, "PNG")
    print(f"Saved: {output_path}")
    print(f"  Size: {img.width}x{img.height}")
    print(f"  Foreground color: ({fill_r:.0f}, {fill_g:.0f}, {fill_b:.0f})")


def main():
    parser = argparse.ArgumentParser(
        description="Remove white background from an image and save as transparent PNG."
    )
    parser.add_argument("input", help="Input image path")
    parser.add_argument("output", nargs="?", help="Output PNG path (default: <input>.png)")
    parser.add_argument("--invert", action="store_true",
                        help="Invert foreground color (e.g. black text -> white)")
    parser.add_argument("--color", type=str, default=None,
                        help="Force foreground color as R,G,B (e.g. 255,255,255)")
    parser.add_argument("--remove-bars", action="store_true",
                        help="Remove dark bars/borders touching image edges")
    parser.add_argument("--threshold", type=int, default=25,
                        help="Distance-from-white threshold (default: 25)")
    parser.add_argument("--counter-size", type=int, default=500,
                        help="Min pixels for interior holes to stay transparent (default: 500)")
    parser.add_argument("--scale", type=int, default=4,
                        help="Upscale factor for anti-aliasing (default: 4)")

    args = parser.parse_args()

    if not os.path.exists(args.input):
        print(f"Error: {args.input} not found", file=sys.stderr)
        sys.exit(1)

    output = args.output
    if not output:
        base, _ = os.path.splitext(args.input)
        output = f"{base}.png"

    color = None
    if args.color:
        color = tuple(int(c) for c in args.color.split(","))

    remove_white_bg(
        args.input, output,
        invert=args.invert,
        color=color,
        remove_bars=args.remove_bars,
        threshold=args.threshold,
        counter_size=args.counter_size,
        scale=args.scale,
    )


if __name__ == "__main__":
    main()
