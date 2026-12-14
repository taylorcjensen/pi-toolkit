---
name: eos
description: Work with ETC Eos-family consoles and ETCnomad, including Ion, Gio, Apex, and Element. Use for Eos show, patch, cue, palette, preset, pixel-map, CSV import/export, or console-control requests. Currently routes to detailed CSV guidance; broader console workflows will be developed on a future show. Not for unrelated CSVs or grandMA3.
---

# ETC Eos

This is the Eos-family entry point. Detailed CSV procedures are preserved below; general console operation is a placeholder until we revisit Eos on a show. Do not infer a verified connection or command workflow from this skill.

## Choose the resource

- **Show CSV inspection, queries, edits, or generation:** read [CSV workflow](csv/README.md). It covers typed blocks, patch/cue identities, references, multicell data, pixel maps, import hazards, and validation. Its Python inspector and recipes use the standard library; bundled paths resolve from `csv/`.
- **Console behavior, settings, or undocumented operations:** use `production-reference` to consult the appropriate ETC manual for the actual Eos version. Establish the console/version and intended result; don't invent procedures to fill this placeholder.
- **OSC connection or control:** consult the `osc` skill for the existing transport, then verify Eos-specific commands and the actual target before sending. Transport support is not authorization to change output or show data.

## Boundaries

Distinguish offline file work from live console changes. Preserve the original export and a native show backup before consequential show-data work. CSV is not a full-show recovery format; read the CSV guide before preparing an import. Do not import, trigger playback, or change output just to test this skill.

Expand this entry point from the next real Eos workflow and observed results. Keep reusable instructions and helpers here; keep show-specific inputs and outputs with their show. CSV remains an on-demand guide, not a separately advertised skill.
