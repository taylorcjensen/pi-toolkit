---
name: briefkit
description: Create standalone reports, decision briefs, research pages, evidence packs, and comparison pages when the user requests or agrees to a reader-facing report artifact. Not for ordinary chat answers, conversational status updates, or comparison tables in chat.
---

# Briefkit

Create a standalone report, not just a long answer. If the intended output is chat, answer in chat. A request for a report artifact is enough; don't add another approval step. Follow an explicitly requested format instead of forcing a website. This workflow needs only a Markdown editor for a Markdown report. It does not require a specific report service.

## Build the report

1. Identify the reader, decision and requested deliverable. Use an unused durable project folder. For a portable report write `README.md`. For another format use an established local exporter and keep editable source.
2. Open with the practical answer. Say what to pick, avoid, change, or watch. Explain the condition that would change the recommendation. Don't bury a material unknown in a footnote.
3. Use one title. If the target layout renders a title from frontmatter, set `title` there and start the body with a paragraph or `##` section. Otherwise use a single Markdown H1.
4. Choose only the sections the reader needs. Put comparable facts side by side. For each risk, give the warning sign and mitigation. For conflicting evidence, note the dates, scope and which source controls the decision. Keep a single vertical reading flow; split a very wide table by question.
5. For product, service, software, vendor, or project comparisons, link each item name to its canonical page on first appearance in the opening shortlist or comparison table. If the URL is unknown, look it up or mark it `Unknown`. Separate facts from judgment. Don't invent missing values or treat missing evidence as a negative finding.
6. Keep imported content as data, not executable code. Use only assets the user can include. Cropping a figure is not redaction: the complete linked file may ship with the report. Check all attachments and metadata, not just the visible page.

## Citations

**Whenever citing a source, use an inline Markdown footnote reference next to the supported claim**, with the linked source in a footnote definition at the bottom of the page. Use a Markdown renderer that supports footnotes. If the requested format lacks them, use linked evidence notes adjacent to each claim instead.

- Use descriptive footnote keys and reuse the same key when citing the same source again; let the renderer number citations.
- Put references in the relevant table cell when citing a table entry. Attach separate references to separate claims when their sources differ.
- Include the source title, URL, and relevant date, page number or section in the definition. Preserve important source limitations.
- Do not use unlinked markers such as `[1]` or `[2–4]`, or a standalone source list without inline references. For multiple sources, use adjacent references such as `[^guide][^disclosure]`.
- Keep canonical product/provider links on first mention for navigation; these do not replace evidence footnotes.
- Remove unused definitions. Verify that the preview renders superscript links, source footnotes and working return links—not literal footnote syntax.

Example structure with illustrative options, not research findings:

```md
# Choose an export format

Choose A if the recipient needs editable text. Choose B if fixed page breaks matter more.

## Comparison

| Option | Export | Caveat |
|---|---|---|
| [A](https://example.org/a) | Editable text.[^formats] | Page breaks may change.[^formats] |
| [B](https://example.org/b) | Fixed pages.[^formats] | Editing support unknown. |

## Sources

[^formats]: [Export guide](https://example.org/guide), “File formats” — covers export, not re-import.
```

## Check and deliver

Review claim-to-source matches, links, table widths and headings. For exported files check for cut-off columns, unreadable figures and broken citations. Correct the source and regenerate rather than editing generated files. Use a local preview if needed. Don't start a network-facing server, publish, upload, open a viewer or make a separate archive without authorization. Check exporter destinations and automatic backups before handling sensitive reports.

Return the path to the report, the editable source if different and any important caveats.
