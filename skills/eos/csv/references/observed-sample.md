# Observed Eos CSV sample

This is evidence from a complete programmatic scan of `example-show.csv`, not a general Eos schema. Do not treat observed names, numbers, codes, or omissions as complete enums or import guarantees.

## Provenance and physical form

- SHA-256: `c88ba59dad228b69d223c04c5179fd89a00e5553422dcbccfa34321455f461e5`
- Size: 27,331,009 bytes
- Parsed CSV records: 479,827
- Line endings: 479,827 LF bytes; no CR or CRLF bytes
- Encoding: not valid UTF-8; both ISO-8859-1 (Latin-1) and Windows-1252 decode the complete file identically because the sole non-ASCII byte is `0xB2`, observed as `²` in a preset label. ETC labels its corresponding export choice ASCII/Latin1; the exact codec cannot be distinguished from this byte set alone.
- Quoting: 2,946 double-quote bytes across 824 physical lines; 183 quoted lines contain a comma inside a quoted field, and doubled quotes occur. No quoted embedded newline occurs in this sample. A conforming parser must still support one.
- The six blocks are balanced and contiguous. Every data row in each block has that block's header width.

| Block | Start record | End record | Data records | Columns |
|---|---:|---:|---:|---:|
| `LEVELS` | 1 | 473,082 | 473,079 | 18 |
| `TARGETS` | 473,083 | 475,456 | 2,371 | 37 |
| `CHANNELS` | 475,457 | 478,124 | 2,665 | 29 |
| `FIXTURES` | 478,125 | 478,499 | 372 | 8 |
| `SHOWCONTROL` | 478,500 | 478,511 | 9 | 10 |
| `PIXELMAP` | 478,512 | 479,827 | 1,313 | 10 |

## Exact observed headers

The block marker is a one-cell record. The next record is the header, followed by data records and the matching end marker.

### `LEVELS`

```text
TARGET_TYPE,TARGET_TYPE_AS_TEXT,TARGET_LIST_NUMBER,TARGET_ID,TARGET_PART_NUMBER,CHANNEL,PARAMETER_TYPE,PARAMETER_TYPE_AS_TEXT,LEVEL,LEVEL_REFERENCE_TYPE,LEVEL_REFERENCE_TYPE_AS_TEXT,LEVEL_REFERENCE_LIST_NUMBER,LEVEL_REFERENCE_ID,FADE_TIME,DELAY_TIME,MARK_CUE,TRACK_TYPE,EFFECT
```

### `TARGETS`

```text
TARGET_TYPE,TARGET_TYPE_AS_TEXT,TARGET_LIST_NUMBER,TARGET_ID,TARGET_DCID,PART_NUMBER,LABEL,TIME_DATA,UP_DELAY,DOWN_TIME,DOWN_DELAY,FOCUS_TIME,FOCUS_DELAY,COLOR_TIME,COLOR_DELAY,BEAM_TIME,BEAM_DELAY,DURATION,ALERT_TIME,MARK,BLOCK,ASSERT,ALL_FADE,PREHEAT,FOLLOW,LINK,LOOP,CURVE,RATE,EXTERNAL_LINKS,EFFECTS,MODE,CUE_NOTES,SCENE_TEXT,SCENE_END,WIDTH,HEIGHT
```

### `CHANNELS`

```text
CHANNEL,FIXTURE_TYPE,MANUFACTURER,FIXTURE_DCID,SOURCE_DCID,PATCH_DCID,ADDRESS,LABEL,PROPORTION,CURVE,GEL,NOTES,TEXT1,TEXT2,TEXT3,TEXT4,TEXT5,TEXT6,TEXT7,TEXT8,TEXT9,TEXT10,LOCATION_X,LOCATION_Y,LOCATION_Z,ORIENTATION_X,ORIENTATION_Y,ORIENTATION_Z,PROCESSOR
```

### `FIXTURES`

```text
FIXTURE_TYPE_NAME,FIXTURE_TYPE_MANUFACTURER,PARAMETER_TYPE,PARAMETER_TYPE_TEXT_SHORT,PARAMETER_TYPE_TEXT_LONG,PARAMETER_ADDRESS_OFFSET,PARAMETER_CATEGORY,PARAMETER_CATEGORY_AS_TEXT
```

### `SHOWCONTROL`

```text
TARGET_TYPE,TARGET_TYPE_AS_TEXT,TARGET_LIST_NUMBER,TARGET_ID,PART_NUMBER,LABEL,TIME_ADDRESS,DATE,TRIGGER,ACTION
```

### `PIXELMAP`

```text
PIXELMAP,CHANNEL,ADDRESS,LOCATION_X,LOCATION_Y,SCALE_X,SCALE_Y,MANUFACTURER,FIXTURE_TYPE,FIXTURE_DCID
```

## What each block appears to carry

These interpretations combine column names with record relationships. They are working inferences unless ETC's cited documentation verifies them.

- `TARGETS`: one or more metadata rows for show targets. The sample contains cue lists, cues, macros, presets, groups, palettes, effects, curves, magic sheets, subs, color paths, encoder maps, custom direct selects, partitions, and pixel maps.
- `LEVELS`: parameter-level rows owned by subs, presets, palettes, or cues. A recorded row is not proof of the current live, fully evaluated playback state; tracking, references, marks, effects, and runtime state can change what is seen on stage.
- `CHANNELS`: patch/database rows. `PATCH_DCID` is unique in all 2,665 observed rows. `CHANNEL` is not unique: channel `1927`, for example, appears with multiple patch DCIDs and addresses. Do not collapse repeated channels or assume each is a whole fixture. A repeat may represent multiple addresses, parts, cells, or another patch structure; this export has no explicit part/cell column.
- `FIXTURES`: fixture-profile parameter rows, not patched channel instances. Fixture names repeat across parameter rows.
- `SHOWCONTROL`: event rows with trigger and action strings.
- `PIXELMAP`: placement rows. The observed export includes channel/address/profile data even though official import rules say nonzero `CHANNEL` takes precedence.

## Identity and references

Treat every identifier as a string. Never parse IDs into binary floating point or let a spreadsheet normalize them.

- A cue-level target identity is at least `(TARGET_TYPE_AS_TEXT, TARGET_LIST_NUMBER, TARGET_ID, TARGET_PART_NUMBER)` in `LEVELS`.
- A cue metadata identity is at least `(TARGET_TYPE_AS_TEXT, TARGET_LIST_NUMBER, TARGET_ID, PART_NUMBER)` in `TARGETS`; include `TARGET_DCID` when matching an existing exact row.
- `TARGET_ID` includes decimal-looking strings such as `0.1`, `0.4`, and `256.8`.
- Cue list, cue ID, and part are independent. Cue `0.4` in list `1` has a parent row with blank `PART_NUMBER` and rows for parts `1`, `2`, and `18`.
- Level references use the four-column group `LEVEL_REFERENCE_TYPE`, `_AS_TEXT`, `_LIST_NUMBER`, and `_ID`. Update or clear this group coherently; do not change only its display text.
- Sample reference pairs include `3/Color_Palette/list 3`, `3/Beam_Palette/list 4`, `3/Intensity_Palette/list 1`, `3/Focus_Palette/list 2`, `4/Preset/blank list`, and `1/Cue/list 1 or 622`.
- The sample also has reference type codes `44` and `55` with blank `_AS_TEXT` and list values `3` or `5`. Their meaning is unknown here. Preserve them.
- A referenced level can also contain a numeric `LEVEL`; do not assume that number is independent of, or overrides, the reference.

## Observed field forms

| Area | Observed forms | Handling |
|---|---|---|
| Empty versus zero | `LEVEL` can be blank or `0.0000`; times can be blank or `0`; `EFFECT` includes blank, `0.00`, and `-0.00` | Preserve the distinction. Do not fill blanks with zero or normalize signed zero. |
| Levels | Fixed-looking decimals such as `65.0000`, `100.0000`, `-3.0000`, and `62.7000` | Keep as strings unless a narrowly defined edit requires decimal arithmetic. |
| Time | Blank, integer (`3`), decimal (`0.25`, `3.01`), and colon forms (`1:01`, `1:00`, `F2:30`, `15:00`) | Do not assume every time field has one numeric grammar. |
| Target codes | `TARGET_TYPE` values pair with text labels, but the same palette code `3` appears with several palette text types and list numbers | Match both code and text; observed pairs are not a published enum. |
| Tracking/mark/block/assert | `TRACK_TYPE`: `b`, `B`, `M`, `r`; `MARK`: `M`, `R`, `Mh`, `Ml`, `ml`, `m`, `+`; `BLOCK`: `I`, `B`, `b`; `ASSERT`: `A` | Meanings and case distinctions are not established by the CSV sources. Preserve unknown codes and case. |
| Effects | Per-level `EFFECT` includes `-0.00`, `0.00`, `4.10`, `4.60`, `351.00`, `7002.00`; target `EFFECTS` includes strings such as `E4.6 ` and `E4.6 4.7 7002 ` | Do not infer a complete grammar or trim significant-looking spaces. |
| Follow/hold | `FOLLOW` includes `F0`, `F2.35`, `H0`, and `F2:30` | Preserve prefix and text form. |
| Addresses | Blank, absolute-looking `2619`, port/offset-looking ` 15/120`, and ranges such as ` 171/95<132` | Leading spaces and range syntax occur. Do not normalize without target-version proof. Pixel-map `ADDRESS` has stricter official rules. |
| DCIDs | Uppercase hyphenated UUID-like text | Keep exact text and case. Do not generate replacements casually. |
| Text | Empty strings, leading/trailing spaces, commas, apostrophes, quotes, `²` | Use a real CSV parser and preserve encoding deliberately. |

## Important sample anomalies and boundaries

- Every observed block is internally rectangular, but mixed widths are valid input to the inspector and must be reported rather than repaired silently. Other versions or selective exports may differ.
- The sample's 1,313 pixel-map rows include 330 rows where both `CHANNEL` and `ADDRESS` are blank. That conflicts with ETC's documented import rule that either must be present and nonzero. This may be export-only data or represent non-fixture pixels; do not use it to weaken the import rule.
- The sample has no data in several headers, including `MARK_CUE`, `ALL_FADE`, `LINK`, `LOOP`, `RATE`, `CUE_NOTES`, `SCENE_END`, patch XYZ/orientation, and `PROCESSOR`. Blank in this show does not mean unsupported.
- No field list here establishes what a different Eos release imports, exports, ignores, recalculates, or rejects. Export a narrow fixture from the target version and validate by offline import/re-export.
