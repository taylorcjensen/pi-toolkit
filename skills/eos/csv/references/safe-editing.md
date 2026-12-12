# Safe querying, editing, and validation

Use these recipes on an Eos-exported CSV, never the only copy of a show. Prefer a selective export from the same Eos version over rewriting a full-show CSV. An `.esf3`/native show-file backup is the recovery artifact; CSV does not contain all show data.

## Inspect without changing the source

```bash
python3 "$skill/csv/scripts/inspect_eos_csv.py" "/path/to/export.csv"
```

Use `skill` from the main workflow. The inspector reports encoding, before/after SHA-256, block order, exact headers, record counts, row-width distributions, and up to ten width mismatches per block. It preserves unfamiliar blocks as evidence but parses quoting strictly, so malformed unknown rows stop inspection. Supply `--encoding latin-1`, `--encoding utf-16`, or another known codec only when target-version export evidence justifies it.

## Query records by section

Set `EOS_CSV` and `EOS_ENCODING` explicitly after inspection. This query prints only matching fields, not the whole show:

```bash
EOS_CSV=/path/to/export.csv EOS_ENCODING=latin-1 python3 - <<'PY'
import csv, os
from pathlib import Path

path = Path(os.environ["EOS_CSV"])
encoding = os.environ["EOS_ENCODING"]
section = None
header = None
with path.open(encoding=encoding, newline="") as stream:
    for record_number, row in enumerate(csv.reader(stream, strict=True), 1):
        if len(row) == 1 and row[0].startswith("START_"):
            section, header = row[0][6:], None
            continue
        if len(row) == 1 and row[0].startswith("END_"):
            section, header = None, None
            continue
        if header is None:
            header = row
            continue
        if section != "TARGETS":
            continue
        record = dict(zip(header, row))
        key = (
            record.get("TARGET_TYPE_AS_TEXT"),
            record.get("TARGET_LIST_NUMBER"),
            record.get("TARGET_ID"),
            record.get("PART_NUMBER"),
        )
        if key == ("Cue", "1", "7.25", ""):
            print(record_number, key, record.get("LABEL"), record.get("TARGET_DCID"))
PY
```

Change the section and key deliberately:

| Goal | Section | Exact key to include |
|---|---|---|
| Cue label/timing query | `TARGETS` | type text, list, ID, part; DCID when available |
| Patch text/label query | `CHANNELS` | `PATCH_DCID`; also report channel/address/profile context |
| Parameter-level query | `LEVELS` | target type, list, target ID, target part, channel, parameter type |
| Reference audit | `LEVELS` | level owner key plus all four `LEVEL_REFERENCE_*` cells |

Do not use `float()` for cue IDs, channel IDs, target IDs, list IDs, parts, addresses, or DCIDs.

## One-cell edit to a disposable output

Use only after inspection confirms balanced blocks, unique headers, rectangular rows and a stable source. Use a private working directory. This example changes one cue label. It is deliberately limited to BOM-less UTF-8 or Latin-1 with uniform LF or CRLF record endings. It refuses unsupported/BOM-bearing encodings and mixed/bare-CR newlines before creating output. For UTF-16 or mixed-newline input, make a new narrow Eos export in a supported form rather than converting the only source; a different workflow needs explicit endian/BOM/newline preservation and separate review.

The recipe strictly parses and verifies exactly one match before writing, refuses to overwrite a file, re-hashes the source, removes any output created if a later parse/encode/validation step fails, and proves that every non-selected CSV cell is unchanged. Edit the constants, not the control flow.

```bash
EOS_INPUT=/path/to/export.csv \
EOS_OUTPUT=/path/to/disposable-edited.csv \
EOS_ENCODING=latin-1 \
EOS_NEW_LABEL='New label' \
python3 - <<'PY'
import csv, hashlib, json, os
from pathlib import Path

source = Path(os.environ["EOS_INPUT"])
output = Path(os.environ["EOS_OUTPUT"])
encoding = os.environ["EOS_ENCODING"]
new_value = os.environ["EOS_NEW_LABEL"]
section_wanted = "TARGETS"
key_columns = ("TARGET_TYPE_AS_TEXT", "TARGET_LIST_NUMBER", "TARGET_ID", "PART_NUMBER")
key_wanted = ("Cue", "1", "7.25", "")
column_wanted = "LABEL"
if output.exists():
    raise SystemExit(f"refusing to overwrite {output}")
if encoding not in {"utf-8", "latin-1"}:
    raise SystemExit("recipe supports only BOM-less UTF-8 or Latin-1; re-export in one of those encodings")

source_bytes = source.read_bytes()
source_hash = hashlib.sha256(source_bytes).hexdigest()
if source_bytes.startswith((b"\xef\xbb\xbf", b"\xff\xfe", b"\xfe\xff")):
    raise SystemExit("recipe does not support BOM-bearing input; re-export as BOM-less UTF-8 or Latin-1")
try:
    source_bytes.decode(encoding)
    new_value.encode(encoding)
except UnicodeError as error:
    raise SystemExit(f"input or replacement is not valid {encoding}: {error}") from error

crlf_count = source_bytes.count(b"\r\n")
lf_count = source_bytes.count(b"\n")
cr_count = source_bytes.count(b"\r")
if cr_count:
    if cr_count != crlf_count or lf_count != crlf_count:
        raise SystemExit("recipe does not support mixed or bare-CR newlines; obtain a uniform Eos export")
    line_ending = "\r\n"
elif lf_count:
    line_ending = "\n"
else:
    raise SystemExit("recipe requires a multiline LF or CRLF export")

match_count = 0
section = None
header = None
try:
    with source.open(encoding=encoding, newline="") as stream:
        for row in csv.reader(stream, strict=True):
            marker = row[0] if len(row) == 1 else ""
            if marker.startswith("START_"):
                section, header = marker[6:], None
            elif marker.startswith("END_"):
                section, header = None, None
            elif header is None:
                header = row
            elif section == section_wanted:
                positions = {name: index for index, name in enumerate(header)}
                required = (*key_columns, column_wanted)
                missing = [name for name in required if name not in positions]
                if missing:
                    raise ValueError(f"missing required columns in {section}: {missing}")
                key = tuple(row[positions[name]] for name in key_columns)
                if key == key_wanted:
                    match_count += 1
except (csv.Error, UnicodeError, ValueError) as error:
    raise SystemExit(f"input validation failed before output creation: {error}") from error

if match_count != 1:
    raise SystemExit(f"expected exactly 1 match, found {match_count}; no output created")
if hashlib.sha256(source.read_bytes()).hexdigest() != source_hash:
    raise SystemExit("source changed during validation; no output created")

before = hashlib.sha256()
output_created = False
try:
    destination = output.open("x", encoding=encoding, newline="")
    output_created = True
    section = None
    header = None
    with source.open(encoding=encoding, newline="") as src, destination as dst:
        reader = csv.reader(src, strict=True)
        writer = csv.writer(dst, lineterminator=line_ending)
        for row in reader:
            marker = row[0] if len(row) == 1 else ""
            if marker.startswith("START_"):
                section, header = marker[6:], None
                normalized = row
            elif marker.startswith("END_"):
                section, header = None, None
                normalized = row
            elif header is None:
                header = row
                normalized = row
            else:
                normalized = list(row)
                if section == section_wanted:
                    positions = {name: index for index, name in enumerate(header)}
                    key = tuple(row[positions[name]] for name in key_columns)
                    if key == key_wanted:
                        normalized[positions[column_wanted]] = ""
                        row[positions[column_wanted]] = new_value
            before.update(json.dumps(normalized, ensure_ascii=False, separators=(",", ":")).encode())
            writer.writerow(row)

    if hashlib.sha256(source.read_bytes()).hexdigest() != source_hash:
        raise ValueError("source changed during edit")

    after = hashlib.sha256()
    section = None
    header = None
    with output.open(encoding=encoding, newline="") as stream:
        for row in csv.reader(stream, strict=True):
            marker = row[0] if len(row) == 1 else ""
            if marker.startswith("START_"):
                section, header = marker[6:], None
            elif marker.startswith("END_"):
                section, header = None, None
            elif header is None:
                header = row
            elif section == section_wanted:
                positions = {name: index for index, name in enumerate(header)}
                key = tuple(row[positions[name]] for name in key_columns)
                if key == key_wanted:
                    if row[positions[column_wanted]] != new_value:
                        raise ValueError("edited value did not round-trip")
                    row[positions[column_wanted]] = ""
            after.update(json.dumps(row, ensure_ascii=False, separators=(",", ":")).encode())

    if before.digest() != after.digest():
        raise ValueError("an unrelated parsed cell changed")
except BaseException:
    if output_created:
        output.unlink(missing_ok=True)
    raise

print(f"wrote {output}; exact matches changed: {match_count}; source sha256: {source_hash}")
PY
```

For its supported inputs, the recipe retains the declared encoding and the uniform LF or CRLF record separator. The output is still **cell-equivalent**, not byte-identical: `csv.writer` may change legal quoting choices. The checks establish parsed-cell equality outside the selected cell. They do not establish Eos import behavior.

For a patch-text edit, use `section_wanted = "CHANNELS"`, `key_columns = ("PATCH_DCID",)`, a one-item tuple `(known_dcid,)` as `key_wanted`, and `column_wanted = "LABEL"`, `NOTES`, or one exact `TEXTn` header. Never match patch rows by `CHANNEL` alone because channels can repeat.

For a level edit, key on:

```python
("TARGET_TYPE_AS_TEXT", "TARGET_LIST_NUMBER", "TARGET_ID",
 "TARGET_PART_NUMBER", "CHANNEL", "PARAMETER_TYPE")
```

Before changing `LEVEL`, inspect its reference, timing, tracking, mark, and effect cells. A referenced value or tracked value may not behave like an absolute value. Do not clear or invent reference codes. If a reference change is explicitly required, update the four `LEVEL_REFERENCE_*` fields as a unit and verify the referenced target exists.

## Pre-import validation

1. Re-run `inspect_eos_csv.py` on source and output. Confirm block names/order, exact headers, record counts, row widths, encoding, and source hash.
2. Compare parsed records, not raw bytes. Require an explicit allowlist of changed `(section, identity, column)` cells and zero other changes.
3. Check referential dependencies: cue list/ID/part, palettes, presets, curves, effects, macros/show-control actions, fixture DCIDs, patch DCIDs, and pixel-map channels/profiles.
4. Check patch collisions and fixture compatibility. Moving a start address can overlap a fixture footprint even when start addresses differ.
5. Preserve unknown blocks, headers, columns, row order, blank/zero distinctions, spaces, case, and decimal text.
6. Use a native show backup. Import into an offline copy on the exact target Eos version; never test first on the active show.
7. Inspect patch and affected targets in Eos, then export the same narrow scope back to CSV and compare semantic cells.
8. Only report “validated in Eos” after that import/re-export test actually succeeds. This skill cannot simulate it.

## Troubleshooting

| Symptom | Likely cause | Response |
|---|---|---|
| `UnicodeDecodeError` | Wrong export encoding | Read the Eos-selected encoding; do not use replacement characters. |
| Strict CSV error such as `',' expected after '"'` | Malformed quoting | Stop without output. Return to a fresh Eos export; do not let a permissive parser rewrite the row. |
| Recipe rejects BOM, UTF-16, or mixed/bare-CR newlines | The bounded recipe cannot preserve that byte form safely | Re-export the narrow scope from Eos as BOM-less UTF-8 or Latin-1 with uniform line endings, then inspect again. |
| Header/row width mismatch | Malformed quoting, wrong delimiter, or version-specific shape | Stop. Inspect record numbers and compare with a fresh same-version export. Do not pad/truncate. |
| Record count differs from physical line count | Quoted embedded newline | This is legal CSV. Open with `newline=""` and use `csv.reader(..., strict=True)`; never process with `splitlines()`. |
| A cue match is not unique | Omitted list/part/type/DCID | Strengthen the identity; do not edit all matches by accident. |
| Patch disappears or moves after import | Native CSV import replaced/displaced active patch data | Restore the native backup and test a narrower same-version export offline. |
| Spreadsheet changed IDs/times | Automatic number/date conversion | Return to the untouched export and use string-preserving tooling. |
| Fixture behaves differently | Profile/DCID/version mismatch or incomplete CSV representation | Compare fixture library versions and use a native-show merge when CSV is not adequate. |
| Unknown marker/header/code | Newer/different Eos schema | Preserve it verbatim and obtain a minimal same-version export demonstrating its behavior. |
