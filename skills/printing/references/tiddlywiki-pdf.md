# TiddlyWiki Notes to PDF

Use `~/.pi/agent/bin/tid2pdf` for requests such as “print the TW note to PDF.” This is the
established exporter. Do not substitute TiddlyWiki's default static stylesheet, a generic
HTML-to-PDF conversion, or browser printing: those miss the custom print layout.

## Files and dependencies

- CLI: `~/.pi/agent/bin/tid2pdf`
- Standalone stylesheet: `~/.pi/agent/bin/tid2pdf.css`
- Default wiki: `~/Code/notes`
- Requires `tiddlywiki`, `node`, and `weasyprint` on PATH, plus the Iosevka fonts below.

## Commands

```bash
~/.pi/agent/bin/tid2pdf "Tiddler Title"
~/.pi/agent/bin/tid2pdf "Tiddler Title" "$HOME/Desktop/Tiddler Title.pdf"
~/.pi/agent/bin/tid2pdf "Tiddler Title" "/path/to/output.pdf" --wiki /path/to/wiki
```

Without an output path, the PDF goes to `~/Downloads/YYYY-MM-DD Tiddler Title.pdf`.
Pass an explicit path when the user asks for Desktop or another destination. The command
writes a PDF only; it does not open the file or submit a physical print job. An existing file
at the output path is overwritten, so confirm replacement unless already authorized.

## Layout

The exporter renders the tiddler through TiddlyWiki, extracts its body, and converts clean HTML
with WeasyPrint using only `tid2pdf.css`. No running wiki server is needed.

- Letter paper; margins: 0.5in top, 0.75in sides, 1in bottom.
- Iosevka Etoile body, Iosevka headings, Iosevka Fixed code.
- Full-width tables with alternating row shading.
- Light code-block backgrounds and preserved syntax highlighting.
- Timestamp at bottom left; page number at bottom right.

## Workflow and validation

1. Use `notes_search` to find the exact, case-sensitive tiddler title.
2. Run `tid2pdf` with the requested destination. Preserve the note's content; credentials in
   the note will also appear in the PDF. Do not copy them into status messages.
3. Check the output with `pdfinfo` and `pdftotext` when available. Confirm Letter page size
   and that the title and final section are present. For layout-sensitive notes, inspect
   rendered pages for clipping and awkward page breaks; text extraction alone cannot verify layout.
4. Report the saved path. Open it only if the user asks.

If rendering fails, check the exact title, wiki path, and dependencies. If body extraction fails,
inspect the exporter's template assumptions rather than silently switching to the generic renderer.
