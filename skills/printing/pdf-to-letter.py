#!/usr/bin/env python3
"""Place a PDF on 8.5x11 letter paper, upper-left aligned, at original size when it fits.

Usage:
    python3 pdf-to-letter.py input.pdf [output.pdf]

If no output is given, writes to <input>_letter.pdf.
Requires an unused output path. Handles multi-page PDFs. Saves the result without opening a viewer or printing.
"""

import sys
import os
import pypdfium2 as pdfium

LETTER_W = 8.5 * 72  # 612 pts
LETTER_H = 11.0 * 72  # 792 pts
MARGIN = 0.25 * 72    # 0.25" layout inset; check actual printable area


def main():
    if len(sys.argv) < 2 or sys.argv[1] in ("-h", "--help"):
        print(__doc__.strip())
        sys.exit(0)

    input_path = sys.argv[1]
    if not os.path.exists(input_path):
        print(f"Error: {input_path} not found", file=sys.stderr)
        sys.exit(1)

    if len(sys.argv) >= 3:
        output_path = sys.argv[2]
    else:
        base, ext = os.path.splitext(input_path)
        output_path = f"{base}_letter{ext}"

    src = pdfium.PdfDocument(input_path)
    dst = pdfium.PdfDocument.new()

    for i in range(len(src)):
        page = src[i]
        src_w = page.get_width()
        src_h = page.get_height()

        # Check if it already fits on letter
        if abs(src_w - LETTER_W) < 1 and abs(src_h - LETTER_H) < 1:
            dst.import_pages(src, [i])
            print(f"  Page {i+1}: already letter size, copied as-is")
            continue

        # Available area inside margins
        avail_w = LETTER_W - 2 * MARGIN
        avail_h = LETTER_H - 2 * MARGIN

        # Scale down only if the content is too big to fit in margins
        if src_w > avail_w or src_h > avail_h:
            scale = min(avail_w / src_w, avail_h / src_h)
            scaled_w = src_w * scale
            scaled_h = src_h * scale
            pct = scale * 100
        else:
            scale = 1.0
            scaled_w = src_w
            scaled_h = src_h
            pct = 100.0

        # Top-left aligned with margin
        x_off = MARGIN
        y_off = LETTER_H - scaled_h - MARGIN

        dst_page = dst.new_page(LETTER_W, LETTER_H)
        xobj = src.page_as_xobject(i, dst)
        pageobj = xobj.as_pageobject()
        pageobj.set_matrix(pdfium.PdfMatrix(scale, 0, 0, scale, x_off, y_off))
        dst_page.insert_obj(pageobj)
        dst_page.gen_content()

        print(f"  Page {i+1}: {src_w/72:.2f}x{src_h/72:.2f}\" -> letter ({pct:.0f}% scale)")

    with open(output_path, "xb") as f:
        dst.save(f)

    print(f"Saved: {output_path}")


if __name__ == "__main__":
    main()
