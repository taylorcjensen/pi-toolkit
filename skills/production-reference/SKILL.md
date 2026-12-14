---
name: production-reference
description: Find authoritative lighting, audio, video, and networking gear specifications, DMX maps, wiring, compatibility, setup, and troubleshooting evidence in Taylor's Paperless reference library before searching the web. Also use to organize production manuals and paperwork. Not for routine device operations already covered by a loaded skill or source; retrieve documentation when a material behavior is unknown or disputed.
---

# Production Reference

Use this skill when a gear question needs documentary evidence, or when managing Taylor's production reference library and paperwork. Reuse an already-loaded authoritative source or verified device procedure when it answers the request. Don't start a manual search just to execute a known console command; look up genuinely missing, version-sensitive, or conflicting behavior.

Also load the `paperless` skill before making Paperless metadata changes, especially bulk edits.

## Core decision

Search the shared TiddlyWiki notebook at `~/Code/notes/` when a specific prior fix, local configuration, or known manual link is needed and missing from current context. Otherwise go directly to Paperless for the source document. Notebook lookup is not a mandatory preflight for every product question.

Paperless is the canonical home for production reference PDFs and manuals. GoodNotes may contain reading or annotation copies, but Paperless is the searchable source of truth for source documents.

Keep related PDFs as separate Paperless documents. Do not merge a manual, cutsheet, DMX map, and maintenance manual into one PDF unless they are artificial parts of the same document.

## Reference manual metadata

For production reference documents, use these fields:

| Field | Rule |
|---|---|
| Document type | `manual` for manuals, cutsheets, DMX maps, maintenance docs, quick-start guides, release notes, whitepapers, application notes, and best-practices docs |
| Title | `<product/model> <document kind>`, e.g. `S4 Lustr Series 3 Cutsheet`, `Robe Pointe DMX Map` |
| Correspondent | Manufacturer or publisher, e.g. `ETC`, `Robe`, `MA Lighting` |
| Tags | Broad production tags only; never manufacturer/model tags |
| Manual Type | Select field; use the controlled values below |
| Version | Hardware, firmware, or software applicability if known/relevant |
| Related | Document-link field for sibling docs about the same product/device |
| Source URL | URL field; use the top product/support/documentation page where the download is found, not the direct PDF link, whenever possible |
| Event | Event/show/job name, only for production paperwork; leave blank for generic reference manuals |
| Venue | Theater, venue, site, or location, only when applicable; leave blank for generic reference manuals |
| Notes | Quick facts, page refs, gotchas, preferred settings, and extracted useful answers |

### Manual Type values

Use exactly these values:

| Manual Type | Use for |
|---|---|
| `Manual` | Full user, operation, or install manuals |
| `DMX Map` | Channel charts, personalities, mode tables, DMX footprint references |
| `Cutsheet` | Datasheets, spec sheets, product sheets |
| `Quick Start Guide` | Setup cards and short getting-started docs |
| `Maintenance` | Service, repair, calibration, parts, cleaning, and maintenance docs |
| `Release Notes` | Firmware or software changelogs |
| `Whitepaper` | Technical explainers, best-practices articles, application notes, and engineering guides that are not product manuals |

Keep the kind visible in the title even though `Manual Type` exists. The select field enforces conformity; the title makes search results readable.

### Source URL rule

`Source URL` should point to the canonical product/support/documentation page where the download is found.

Prefer:

```text
https://www.etcconnect.com/Products/Lighting-Fixtures/Source-Four-LED-Series-3/Documentation.aspx
```

Avoid, when a stable page exists:

```text
https://example.com/downloads/file.pdf
```

Use a direct PDF URL only when no stable product/support page is discoverable.

## Related document strategy

Use the `Related` document-link field to connect docs for the same product/device.

Use hub-and-spoke linking:

1. Make the full manual the hub when it exists.
2. Link sibling docs from the manual: cutsheet, DMX map, quick start, maintenance, release notes.
3. Because Paperless document links are symmetrical, each sibling will point back to the manual.
4. If no full manual exists, use the cutsheet as the hub.

Do not create a tag for every light, fixture, console, or product model. There may be thousands.

## Notes strategy

Paperless notes are the device knowledge layer. Add notes when we answer a question, use a device often, discover a gotcha, or find useful page references.

Use this block for important devices:

```text
Quick facts:
- DMX modes:
- Channel counts:
- Default/preferred mode:
- Useful pages:
- Common gotchas:
- Our preferred settings:
```

Do not force this for every imported document up front. Correct metadata matters first; notes can grow from use.

## Production tag hierarchy

Tags are broad production categories. They are not for manufacturers, exact models, or exact document kinds.

All production reference tags should have automatic matching/learning disabled: matching algorithm `None` / `0`.

Current hierarchy:

```text
production
  art-net
  ma-net
  sacn
  dmx
  rdm
  osc
  midi
    msc

  lighting
    fixture
      static light
      moving light
      led
      discharge
      tungsten
      strobe
      wash
      beam
      profile
      followspot
    lighting console

  atmospherics
    hazer
    fogger
    bubble machine

  networking
    switch
    wap

  audio
    speaker
    audio processor

  video
    led tile
    video processor
    video switcher
    video router
```

### Tag color rules

Keep branch colors consistent:

| Branch | Color |
|---|---|
| `production` | `#b3c8e6` |
| `lighting`, lighting children, `dmx`, `rdm`, `sacn`, `art-net`, `ma-net` | `#f1c232` |
| `atmospherics` and children | `#76a5af` |
| `networking` and children | `#3c78d8` |
| `audio`, audio children, `midi`, `msc`, `osc` | `#674ea7` |
| `video` and children | `#cc4125` |

### Tag naming rules

- All tags are lowercase.
- Use production vocabulary over formal taxonomy: `static light`, not `static fixture`; `wap`, not `wireless access point`.
- Paperless tag names are globally unique, even when nested. Use self-describing names where collisions are likely, e.g. `lighting console`, `audio processor`, `video switcher`.
- Do not add meaningless parent tags just for taxonomy. If a parent is not a useful filter, skip it.
- Protocol tags can be direct children of `production`; do not create a `protocol` parent.

## Metadata placement

| Information | Location |
|---|---|
| Manufacturer | Correspondent |
| Product/model | Title and OCR/search |
| Exact document kind | Title + `Manual Type` |
| Hardware/software/firmware applicability | `Version` |
| Sibling docs for same product | `Related` |
| Vendor/source page | `Source URL` |
| Event/show/job name | `Event` |
| Theater, venue, site, or location | `Venue` |
| Broad production category | Tags |
| Useful extracted knowledge | Notes |

## Production paperwork

Not all production documents are manuals. Follow the existing Paperless document-type conventions:

| Document | Type | Notes |
|---|---|---|
| Performance reports, channel hookups, dimmer schedules, show reports | `report` | Usually tag `production`; add more specific production tags only if useful |
| Production schedules, daily calls, weekly schedules, rehearsal calendars | `calendar` | Usually tag `production` |
| Light plots, sections, renderings, technical diagrams, scenic drawings | `drawing` | Usually tag `production`; use discipline tags if helpful |
| Scripts | `script` | Use for theater scripts and screenplays |
| Deal memos, signed agreements, union agreements | `contract` | Use correspondent as the other party/company |
| Gear/reference manuals, cutsheets, DMX maps, maintenance docs | `manual` | Use the reference manual metadata rules above |

For paperwork titles, describe the document itself and keep dates/correspondent/event/venue out of the title unless needed for disambiguation. Paperless has dedicated fields for date, correspondent, `Event`, and `Venue`.

Use `Event` and `Venue` for production paperwork instead of one-off tags. These are text fields, not controlled tags. They should group documents for the same show/event/job and the same theater/site without cluttering the tag tree.

Examples:

| Title | Type | Event | Venue |
|---|---|---|---|
| `Light Plot` | `drawing` | `Ray-Ban Sun-Day Music Festival` | `William Vale` |
| `Performance Report` | `report` | `Days of Wine and Roses` | `Linda Gross Theater` |
| `Crew Call` | `calendar` | `PSA` | `William Vale` |

## Manual capture rule

When researching production equipment, always save useful official manuals, cutsheets, DMX maps, quick-start guides, service guides, release notes, API references, and other production reference PDFs to Paperless unless they are already present. Do this even if the user did not explicitly ask to archive them. Paperless is the canonical store for production reference manuals.

Do not upload duplicates. After uploading, classify according to the Reference manual metadata rules: type `manual`, manufacturer as correspondent, broad production tags, Manual Type, Source URL, Version if known, and related documents when applicable.

## Import workflow

For a batch of PDFs:

1. Use local `paperless upload` for each PDF. Check ingestion with MCP `list_tasks` by task ID. Use MCP `update_document` to apply the following fields together, preserving existing custom fields.
2. Set document type.
3. Set title.
4. Set correspondent.
5. Set `Manual Type`, `Version`, `Source URL`, and `Related` if applicable.
6. Set `Event` and `Venue` for production paperwork when known/applicable; leave them blank for generic reference manuals.
7. Apply broad production tags.
8. Use MCP `create_tag` with `matching_algorithm: 0` for new production tags.
9. Use MCP `create_document_note` only for high-value facts, page refs, gotchas, or answers we have extracted.

## Search workflow

When the user asks a device/manual question:

1. Reuse relevant authoritative evidence already in context. Search the notebook only for a needed prior/local fact as described above.
2. If documentation is still needed, search Paperless by product/model and relevant terms before the web.
3. Prefer the main manual, DMX map, or cutsheet depending on the question.
4. Read OCR text and answer directly.
5. Cite the notebook tiddler or document title and page reference when available.
6. If the answer is useful for future work, add or update a notebook quick-reference note; add it to the Paperless document notes when it belongs with that source document.
7. If the user asks to see the manual, retrieve/download/open the Paperless document.
