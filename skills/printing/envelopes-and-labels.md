# Envelopes, labels, and paper sizing

## Envelopes

Use the established `print-envelope` CLI. Its implementation is [print-envelope.py](print-envelope.py), and configuration lives at `~/.pi/agent/envelope-config.json`. It requires `weasyprint`, `fc-match` (fontconfig), and macOS CUPS for physical printing.

Render without printing:

```bash
print-envelope --to $'Recipient Name\nStreet Address\nCity, ST ZIP' --no-print --output "/path/to/envelope.pdf"
```

For an authorized print request, omit `--no-print`. Options include:

| Option | Effect |
|---|---|
| `--from` | Override the configured return-address block. |
| `--font`, `--font-size` | Choose an installed font and point size. |
| `--printer` | Override the configured destination for this job. |
| `--output` | Retain the generated PDF at the specified path. |
| `--no-print` | Save the PDF without submitting a job; defaults to Downloads if no output path is supplied. |

The helper checks font resolution rather than accepting a silent substitution. Reuse the configured address, font, and printer unless the request or actual destination requires otherwise.

### Calibrated Brother HL-L2350DW behavior

The existing layout was calibrated for `Taylor_s_Apartment_Printer` with:

- `PageSize=Env10`
- `InputSlot=manual`
- `MediaType=envelope`

The helper renders a rotated true-size #10 envelope page (`4.125in × 9.5in`) for that AirPrint behavior. Do not convert it to Letter. These settings are not a universal printer profile: verify compatibility before directing the helper to another printer. Don't send test envelopes solely to validate this skill.

## Shipping labels and odd-size PDFs

Use [pdf-to-letter.py](pdf-to-letter.py) only when the requested result is placement on Letter paper, not when printing on correctly sized label stock.

The helper requires `pypdfium2`. Use a Python environment where it is installed, or the existing `uv` runner to resolve the dependency without changing system Python:

```bash
uv run --with pypdfium2 python "$HOME/.pi/agent/skills/printing/pdf-to-letter.py" "/path/to/source.pdf" "/path/to/source-letter.pdf"
```

Supply a distinct output path. If omitted, it writes beside the source as `<input>_letter.pdf`; avoid overwriting an existing output unintentionally.

Behavior:

- Handles multipage PDFs and keeps already-Letter pages unchanged.
- Places other pages at the upper-left with a `0.25in` margin, preserving original size when it fits.
- Scales down only when the page exceeds the available area. If actual size is essential, choose suitable stock instead of accepting shrinkage.
- Saves the PDF only; does not open a viewer or submit a print job.

Before printing a transformed barcode or label, check the reported scale and output dimensions/layout. Use the selected printer's supported settings, and avoid applying a second unintended fit-to-page transformation.
