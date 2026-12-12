---
name: production-reference
description: Resolve live production equipment questions from manuals, DMX maps, cutsheets, and release notes. Use for lighting fixture modes, audio and video specifications, network equipment documentation, or organizing related technical references. Not for operating equipment.
---

# Production equipment references

Identify the manufacturer, exact model, and relevant hardware or firmware revision. For a fixture, identify the personality or mode. If an unknown variant could change the answer, ask for the missing identifier or report the variants separately.

## Choose the source

Use a matching authoritative source already available. Otherwise search an authorized manual library by model and topic, then check the manufacturer's product or support page for missing or newer documentation. Use a document reader that can inspect the original pages when OCR loses the table structure. Do not include private inventory, venue, or project details in external queries.

| Question | Start with | Check before answering |
|---|---|---|
| DMX footprint, channel order, or value ranges | DMX map or personality table | Exact mode, revision, coarse/fine pairs, and range footnotes |
| Dimensions, weight, power, or connectors | Cutsheet | Model suffix, units, and conditions for the rating |
| Setup, signal routing, or protocol support | User or installation manual | Applicable hardware and software version |
| A feature missing from a manual | Release notes and version-specific documentation | When the feature changed and which versions are covered |

For example, to identify a fixture attribute, find the column for the requested mode. Trace the attribute across the original table to its channel and value ranges. Check continuation pages and footnotes. Distinguish a relative channel number from a DMX value or an absolute patch address. Do not transfer a channel assignment from a similarly named mode.

If sources disagree, compare applicability before publication date. Explain any unresolved conflict. Cite the title, revision, page or table, and source link when available. Distinguish documented facts from inference. If no applicable source is available, say which detail remains unverified.

## Organize an authorized reference library

Research alone does not authorize uploading PDFs or changing metadata. For a filing request, use the library's existing schema and approved tools. For Paperless-ngx, follow the `paperless` skill if available. Stop if you cannot check duplicates, ingestion status, or the resulting records.

1. Check for the same manufacturer, model, document kind, and revision. Distinguish a new revision from a duplicate. Keep the manual, cutsheet, DMX map, and other independent publications separate.
2. If authorized, import each missing document and verify ingestion before linking it. Use the manufacturer as the source organization and include the model and document kind in the title. Record the applicable version separately from the publication date. Prefer a stable support page as the source URL. Keep the revision-specific link if needed to identify the exact file.
3. Use existing category or protocol tags for filtering. Do not create a tag for every model. Where document links are supported, link sibling references from the full manual, or from the cutsheet if there is no manual. Preserve existing links and unrelated fields.
4. Read back the records and links. For requested reference notes, include the fact, applicable mode or version, and page number so the next reader can check the source.
