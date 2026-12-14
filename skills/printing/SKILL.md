---
name: printing
description: Prepare documents for paper or PDF output. Use for printing, print-to-PDF, exporting TiddlyWiki/TW tiddlers or wiki notes to PDF, printer/media/feed settings, envelopes, shipping labels, and PDF paper sizing or clipping. Includes the established tid2pdf exporter. Not for ordinary document reading, OCR, general content editing, or public sharing/publishing.
---

# Printing

Produce the requested PDF or physical printout, using the source's established exporter and preserving the intended layout. A request to prepare or export a PDF is not permission to submit a physical print job. A clear request to print is sufficient; don't ask for the same authority twice.

## Choose the workflow

- **An existing printable document:** identify the file, destination printer, and relevant media/scale/copies from the request and current configuration; then submit the requested job.
- **Envelopes, shipping labels, or odd-size PDFs:** read [envelopes and labels](envelopes-and-labels.md) for the established helpers and calibrated media settings.
- **TiddlyWiki/TW tiddler or wiki note to PDF or paper:** read [TiddlyWiki PDF export](references/tiddlywiki-pdf.md) and use `tid2pdf`. Stop at the saved PDF for export/print-to-PDF requests; submit it to a printer only when physical printing is requested.
- **Other print-to-PDF requests:** use the source application's or format's established exporter (for example, Briefkit's PDF export for a Briefkit report). Don't rasterize or route through a physical printer merely to create a PDF.
- **Reading or extracting document contents:** use `parse`; do not load a printing workflow merely because the source is a PDF. Content editing and OCR are outside this skill.

## Inspect the actual destination

Use existing preferences when applicable; don't silently send private documents to an unexpected or ambiguous printer. These CUPS queries inspect configuration without submitting a job:

```bash
lpstat -p -d
lpoptions -p "PRINTER" -l
lpstat -o "PRINTER"
```

Use the actual printer name from discovery/configuration, not the placeholder. Query the chosen printer's supported options before assuming it accepts a tray, media, duplex, or page-size setting. Don't change persistent printer defaults for a one-off job; pass job-specific options to `lp`.

Ask only for material missing choices: which destination, unusual stock, required actual-size output, or copies when ambiguous. Don't interrogate Taylor about routine settings already determined by the file and request.

## Prepare without destroying the source

Preserve the original and write adjusted files to the requested destination or durable artifacts. For envelopes and labels, preserve physical dimensions; do not reflexively fit everything to Letter. If an exact-size barcode, template, or cutting guide cannot fit, resolve the paper choice instead of silently shrinking it.

Inspect layout when there is a concrete risk of clipping, rotation, or incorrect scaling. Don't reopen or render an unchanged standard document merely as a ritual. Open previews only when requested.

## Submit and report accurately

For an ordinary job whose defaults match the request:

```bash
lp -d "PRINTER" "/absolute/path/to/document.pdf"
```

Use the envelope helper for its calibrated options; don't replace it with generic scaling. Retain the returned request ID. Submission is not proof that a sheet physically emerged.

When status is needed, inspect the relevant queue/job:

```bash
lpstat -o "PRINTER"
lpstat -W completed -o "PRINTER"
```

Distinguish a saved PDF, an accepted/queued job, scheduler-reported completion, and observed physical output. If a command times out or its result is ambiguous, inspect the queue before retrying to avoid duplicate prints. Don't cancel unrelated jobs, reset printers, or print calibration pages without authority.

Report the output path for prepared files, or the destination and useful job status for submitted jobs. If blocked by unavailable stock, an offline printer, or missing access, name the smallest next action.
