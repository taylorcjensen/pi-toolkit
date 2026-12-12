# Envelopes, labels, and paper sizing

## Check the page before the queue

Use the source application's page inspector or Poppler. For example, to check the first page of a local file in a fresh work folder:

```bash
pdfinfo -box input.pdf
pdftoppm -f 1 -l 1 -singlefile -r 150 -png input.pdf proof
```

Check the page count, media box, crop box and rotation. For mixed sizes, inspect each page (`pdfinfo -f 1 -l N -box input.pdf`, with the actual last page number). Check the proof for clipping and orientation. A screen preview does not establish physical size or the printer's printable area.

## Envelopes and label stock

1. Match the page size to the actual stock. Use the exact address text provided. Don't infer a return address, copy an address from an unrelated job, or include it in a command line or filename. Use a private working directory for sensitive documents and proofs.
2. Use the source application's envelope or label layout, or a local PDF exporter with a custom physical page size. For envelopes, place the delivery block within the verified printable region and follow the applicable postal placement rules. For sheet labels, verify the template, margins, pitch and first unused position.
3. For an authorized physical job, check the selected printer's supported page size, media type, feed slot and simplex options. Check the exact model's loading instructions for face, flap and leading edge. Don't assume the long edge feeds first or rotate twice. If the printer cannot handle the stock or the loading direction is unknown, stop before submission.
4. Use job-specific settings. With CUPS, supply each verified option as `-o "key=value"` to `lp`; use the actual option names and choices for this queue. Use actual size for pre-cut stock and barcodes. Check that neither the application nor the driver adds a second scale. A test sheet is a physical print job too.

## Place an odd-size PDF on Letter

Use [pdf-to-letter.py](pdf-to-letter.py) only when the requested result is placement on Letter paper, not when printing on correctly sized label stock. Use a Python 3 environment with `pypdfium2` and set `PRINTING_DIR` to the absolute directory containing this skill's `SKILL.md`.

```bash
python3 "$PRINTING_DIR/pdf-to-letter.py" input.pdf placed.pdf
```

Supply a distinct, unused output path. If omitted, the helper writes beside the source as `<input>_letter.pdf`. It does not open a viewer or submit a job.

- Already-Letter pages are copied without adding margins.
- Other pages are placed at the upper left with a `0.25in` inset. This is a layout choice, not a guarantee of printer clearance.
- Oversized pages automatically shrink to fit inside the inset. If actual size is essential, check dimensions first and choose suitable stock instead. The printed scale percentage in the log is rounded.
- Use static pages. Don't rely on a transformed copy to preserve form values, annotations, signatures or interactive features. Check rotated and offset pages carefully.

If the helper is unavailable, place the source page at actual size on a Letter canvas in a local page layout application, set the same inset and export a new PDF. Check the output dimensions, placement and all required marks before printing. Avoid a second fit-to-page transformation.
