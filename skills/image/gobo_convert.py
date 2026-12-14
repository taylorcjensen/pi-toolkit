#!/usr/bin/env python3
"""
Gobo chart dark-mode converter.

Detects gobo cells automatically, inverts the page background (white→black,
dark text→white), protects gobo images from inversion, and adds white borders
around each gobo square.

Supports JSON zone overrides for per-chart customization:

  Zone types:
    preserve  — paste original pixels (footers, logos on dark bg)
    black     — force black (borders, gaps, margins)

  Zone format:  {"type": "preserve"|"black", "rect": [x1, y1, x2, y2]}

Usage:
  python3 gobo_convert.py input.png output.png [zones.json]

  If zones.json is omitted, runs with gobo detection + full inversion only.

Workflow:
  1. pdftoppm -r 300 chart.pdf /tmp/chart -png
  2. Look at the PNG to identify footer, border, margin regions
  3. Write a zones.json (or have the agent generate one)
  4. python3 gobo_convert.py /tmp/chart-1.png output.png zones.json
"""
import json
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import uniform_filter1d

# ─── Tunable parameters ───────────────────────────────────────────────────────
DARK_THRESH      = 30      # gray < this → "black pixel"
INVERT_WHITE     = 210     # all channels ≥ this → near-white (→ black)
INVERT_DARK      = 50      # all channels ≤ this → near-dark  (→ white)
ROW_DARK_MIN     = 300     # dark px/row to identify gobo rows
ROW_GAP          = 30
MIN_ROW_HEIGHT   = 200
COL_DARK_MIN     = 5
COL_GAP          = 20
MIN_CELL_WIDTH   = 250
PAGE_BORDER_X    = 65      # clip left-edge cells past the page border line
OPEN_FILL_MAX    = 0.35    # original fill < this → OPEN cell
OPEN_RADIUS_FRAC = 0.97    # circle radius as fraction of (cell_width/2)
BORDER_PX        = 8       # white border width around each gobo square
# ─────────────────────────────────────────────────────────────────────────────


def find_runs(arr_1d, threshold, gap):
    above = arr_1d > threshold
    runs, in_run, start, gap_count = [], False, 0, 0
    for i, v in enumerate(above):
        if v:
            if not in_run:
                start = i
                in_run = True
            gap_count = 0
        else:
            if in_run:
                gap_count += 1
                if gap_count > gap:
                    runs.append((start, i - gap_count))
                    in_run = False
                    gap_count = 0
    if in_run:
        runs.append((start, len(arr_1d) - 1))
    return runs


def detect_gobo_cells(arr):
    gray = arr.mean(axis=2)
    dark = gray < DARK_THRESH

    dark_per_row = dark.sum(axis=1).astype(float)
    smooth_rows  = uniform_filter1d(dark_per_row, size=20)
    row_bands = [(r0, r1) for r0, r1 in find_runs(smooth_rows, ROW_DARK_MIN, ROW_GAP)
                 if r1 - r0 >= MIN_ROW_HEIGHT]
    print(f"  Row bands: {row_bands}")

    cells = []
    for r0, r1 in row_bands:
        strip_dark   = dark[r0:r1+1, :]
        dark_per_col = strip_dark.sum(axis=0).astype(float)
        smooth_cols  = uniform_filter1d(dark_per_col, size=5)
        col_bands = [(c0, c1) for c0, c1 in find_runs(smooth_cols, COL_DARK_MIN, COL_GAP)
                     if c1 - c0 + 1 >= MIN_CELL_WIDTH]

        for c0, c1 in col_bands:
            col_patch = dark[r0:r1+1, c0:c1+1]
            dark_rows = np.where(col_patch.any(axis=1))[0]
            if len(dark_rows) == 0:
                continue
            tr0 = r0 + int(dark_rows[0])
            tr1 = r0 + int(dark_rows[-1])

            row_patch = dark[tr0:tr1+1, c0:c1+1]
            dark_cols = np.where(row_patch.any(axis=0))[0]
            if len(dark_cols) == 0:
                continue
            tc0 = c0 + int(dark_cols[0])
            tc1 = c0 + int(dark_cols[-1])

            if tc0 < PAGE_BORDER_X:
                inner = dark[tr0:tr1+1, PAGE_BORDER_X:tc1+1]
                inner_cols = np.where(inner.any(axis=0))[0]
                if len(inner_cols) == 0:
                    continue
                tc0 = PAGE_BORDER_X + int(inner_cols[0])

            cell_w = tc1 - tc0 + 1
            patch  = dark[tr0:tr1+1, tc0:tc1+1]
            fill   = float(patch.mean())
            sq_r1 = min(tr0 + cell_w - 1, tr1)

            cells.append({
                'bbox':    (tc0, tr0, tc1, tr1),
                'sq':      (tc0, tr0, tc1, sq_r1),
                'width':   cell_w,
                'fill':    fill,
                'is_open': fill < OPEN_FILL_MAX,
            })

    return cells


def build_protect_mask(arr, cells):
    """Build mask covering only gobo image squares (no footer protection)."""
    h, w = arr.shape[:2]
    mask = np.zeros((h, w), dtype=bool)
    for cell in cells:
        c0, r0, c1, sq_r1 = cell['sq']
        mask[r0:sq_r1+1, c0:c1+1] = True
    return mask


def paint_open_cells(result, cells):
    """Replace OPEN cells with black square + solid white circle."""
    painted = 0
    for cell in cells:
        if not cell['is_open']:
            continue
        c0, r0, c1, sq_r1 = cell['sq']
        cell_w = cell['width']
        result[r0:sq_r1+1, c0:c1+1] = [0, 0, 0]
        cx = (c0 + c1) / 2.0
        cy = r0 + cell_w / 2.0
        radius = (cell_w / 2.0) * OPEN_RADIUS_FRAC
        Y, X = np.ogrid[r0:sq_r1+1, c0:c1+1]
        circle = ((X - cx)**2 + (Y - cy)**2) <= radius**2
        result[r0:sq_r1+1, c0:c1+1][circle] = [255, 255, 255]
        painted += 1
    print(f"  OPEN cells synthesized: {painted}")
    return result


def invert_outside_mask(arr, protect_mask):
    result = arr.copy()
    process = ~protect_mask

    nw = np.all(arr >= INVERT_WHITE, axis=2) & process
    result[nw] = [0, 0, 0]

    nd = np.all(arr <= INVERT_DARK, axis=2) & process
    result[nd] = [255, 255, 255]

    print(f"  Near-white→black: {nw.sum():,}  Near-dark→white: {nd.sum():,}")
    return result


def draw_white_border(arr, cells, border=BORDER_PX):
    h, w = arr.shape[:2]
    result = arr.copy()
    for cell in cells:
        c0, r0, c1, sq_r1 = cell['sq']
        br0 = max(0, r0   - border)
        br1 = min(h-1, sq_r1 + border)
        bc0 = max(0, c0   - border)
        bc1 = min(w-1, c1  + border)
        result[br0:r0,        bc0:bc1+1] = [255, 255, 255]
        result[sq_r1+1:br1+1, bc0:bc1+1] = [255, 255, 255]
        result[br0:br1+1,     bc0:c0]    = [255, 255, 255]
        result[br0:br1+1,     c1+1:bc1+1] = [255, 255, 255]
    return result


def apply_zones(result, original, zones):
    """Apply zone overrides after the main inversion pass.

    Zone types:
      preserve — paste original pixels back (for footers, logos, pre-existing
                 dark regions with colored text that shouldn't be inverted)
      black    — force all pixels to black (for borders, gaps, margins)

    Each zone: {"type": "preserve"|"black", "rect": [x1, y1, x2, y2]}
    """
    for zone in zones:
        ztype = zone['type']
        x1, y1, x2, y2 = zone['rect']
        if ztype == 'preserve':
            result[y1:y2+1, x1:x2+1] = original[y1:y2+1, x1:x2+1]
            print(f"  preserve ({x1},{y1})→({x2},{y2})")
        elif ztype == 'black':
            result[y1:y2+1, x1:x2+1] = [0, 0, 0]
            print(f"  black    ({x1},{y1})→({x2},{y2})")
        else:
            print(f"  WARNING: unknown zone type '{ztype}', skipping")
    return result


def load_zones(path):
    """Load zones from a JSON file.

    Expected format:
      {
        "zones": [
          {"type": "preserve", "rect": [0, 2436, 3295, 2495]},
          {"type": "black",    "rect": [0, 2390, 3295, 2436]},
          {"type": "black",    "rect": [0, 50, 3295, 62]}
        ]
      }

    Or just a bare list:
      [
        {"type": "black", "rect": [0, 50, 3295, 62]}
      ]
    """
    with open(path) as f:
        data = json.load(f)
    if isinstance(data, list):
        return data
    return data.get('zones', [])


# ─── Main ────────────────────────────────────────────────────────────────────
if __name__ == '__main__':
    if len(sys.argv) < 3:
        print(f"Usage: {sys.argv[0]} input.png output.png [zones.json]")
        sys.exit(1)

    input_path  = sys.argv[1]
    output_path = sys.argv[2]
    zones_path  = sys.argv[3] if len(sys.argv) > 3 else None

    zones = []
    if zones_path:
        zones = load_zones(zones_path)
        print(f"Loaded {len(zones)} zone(s) from {zones_path}")

    print(f"Loading {input_path}...")
    img = Image.open(input_path).convert('RGB')
    arr = np.array(img)
    h, w = arr.shape[:2]
    print(f"Image: {w}×{h} px")

    print("\nDetecting gobo cells...")
    cells = detect_gobo_cells(arr)
    print(f"Found {len(cells)} cells ({sum(c['is_open'] for c in cells)} OPEN, "
          f"{sum(not c['is_open'] for c in cells)} numbered):")
    for i, c in enumerate(cells):
        tag = "OPEN" if c['is_open'] else "    "
        print(f"  [{i+1:2d}] {tag}  {c['width']}px wide  fill={c['fill']:.2f}  "
              f"sq={c['sq']}  bbox={c['bbox']}")

    print("\nBuilding protection mask (gobo squares only)...")
    protect = build_protect_mask(arr, cells)
    print(f"  Protected pixels: {protect.sum():,} ({100*protect.mean():.1f}%)")

    print("\nInverting light/dark outside protection mask...")
    result = invert_outside_mask(arr, protect)

    print("\nSynthesizing clean OPEN cell circles...")
    result = paint_open_cells(result, cells)

    print("\nAdding white borders...")
    result = draw_white_border(result, cells)

    if zones:
        print(f"\nApplying {len(zones)} zone override(s)...")
        result = apply_zones(result, arr, zones)

    print(f"\nSaving → {output_path}")
    Image.fromarray(result).save(output_path, optimize=True)
    print("Done.")
