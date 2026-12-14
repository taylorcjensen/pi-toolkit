# Pixel-map CSV rules

Pixel maps are the documented exception to ETC's warning against constructing arbitrary foreign Eos CSVs: ETC explicitly says a pixel-map layout block may be included in a larger show CSV or used on its own and may be created or edited with outside tools. Follow the pixel-map-specific rules, not generic patch-import assumptions.

## Verified official structure

```text
START_PIXELMAP
PIXELMAP,LOCATION_X,LOCATION_Y,CHANNEL
1,1,1,101
1,2,1,102
END_PIXELMAP
```

- Start with `START_PIXELMAP` and end with `END_PIXELMAP`.
- Put the required title row immediately after the start marker.
- Separate column names and values with commas and **no delimiter spaces**.
- Column order may vary, but every data row must follow its title row.
- Omit optional/ignored columns entirely or leave their data cells null.
- Multiple pixel-map IDs may occur in one block. `PIXELMAP` is the target number on every pixel row.
- Each pixel row must identify a map location and fixture selection. `PIXELMAP`, `LOCATION_X`, and `LOCATION_Y` are required; either `CHANNEL` or `ADDRESS` must be present and nonzero.

| Column | Status | Verified meaning |
|---|---|---|
| `PIXELMAP` | Required | Pixel-map target number; multiple maps can share one block. |
| `LOCATION_X`, `LOCATION_Y` | Required | Pixel coordinates; `(1,1)` is upper-left. Axis direction is disputed below. |
| `SCALE_X`, `SCALE_Y` | Optional | Each defaults to `1` when omitted or blank. Axis direction follows its associated location axis, subject to the same documentation conflict. |
| `CHANNEL` | Conditional | Nonzero channel creates a channel-type pixel using that channel's profile from Patch. |
| `ADDRESS` | Conditional | Address-type fixture start address; **absolute values only**, not port/offset. Ignored when `CHANNEL` is nonzero. |
| `FIXTURE_DCID` | Optional | Profile identifier for an address-type pixel. Ignored when `CHANNEL` is nonzero. |
| `MANUFACTURER`, `FIXTURE_TYPE` | Optional pair | Profile-name match for an address-type pixel. Ignored when `CHANNEL` is nonzero. |

## Fixture-selection precedence

For every row:

1. If `CHANNEL` is nonzero, Eos uses the profile already attached to that channel in Patch. It ignores `ADDRESS`, `FIXTURE_DCID`, `MANUFACTURER`, and `FIXTURE_TYPE`.
2. Otherwise, a nonzero absolute `ADDRESS` creates an address-type pixel. Eos tries, in order:
   1. profile matching `FIXTURE_DCID`;
   2. profile matching both `MANUFACTURER` and `FIXTURE_TYPE` strings;
   3. `Generic Dimmer` if neither match succeeds.

Do not assume the generic patch-import address statement (“absolute or port/offset”) applies here. ETC's pixel-map article explicitly requires absolute `ADDRESS` values.

## Map dimensions

- A new target is sized to fit the maximum `LOCATION_X` and `LOCATION_Y` values in the imported pixel rows.
- An existing target keeps its existing width and height while importing the pixels.
- Therefore, importing a layout into an existing map is not a reliable way to resize it.

## ETC documentation conflict: axis direction

Two current official pages disagree:

| Official source | X | Y |
|---|---|---|
| Eos Family Online Help, “Importing Show Data” | increases right | increases down |
| ETC Support, “CSV Importing and Exporting for Pixel Maps” | increases down | increases right |

Do not silently pick one. Export a tiny **asymmetric** map from the exact target Eos version, such as pixels at `(1,1)`, `(2,1)`, and `(1,3)`, note their visual positions, then import/re-export only in an offline disposable show. Record the software version and observed orientation before generating the production layout.

## Do not copy ETC's malformed examples

- The support article's “address data is ignored” example declares the four-column header `PIXELMAP,LOCATION_X,LOCATION_Y,CHANNEL`, but each data row contains five values (for example `1,1,1,12,1`). It appears to have omitted `ADDRESS` from the header. Do not reproduce it.
- The online-help channel example ends with a blank channel value even though the same page says either `CHANNEL` or `ADDRESS` must be present and nonzero. Do not use that row as a valid import template.

The corrected precedence demonstration would declare all five columns and keep each row rectangular:

```text
START_PIXELMAP
PIXELMAP,LOCATION_X,LOCATION_Y,ADDRESS,CHANNEL
1,1,1,12,101
END_PIXELMAP
```

Here `CHANNEL=101` is nonzero, so `ADDRESS=12` is ignored. This corrected row shape follows the published column rules, but its successful import remains untested in this skill.

## Validation checklist

- Confirm title/data widths and required columns with `csv.reader(..., strict=True)`.
- Reject rows where both channel and address are blank or zero, even if an Eos export contains such rows.
- Confirm every channel exists and has the intended profile, or confirm every address is absolute and profile lookup follows the intended DCID/name fallback.
- Check duplicate `(PIXELMAP, LOCATION_X, LOCATION_Y)` tuples rather than assuming row order resolves collisions.
- Check target IDs, maximum coordinates, scale values, and whether each target already exists.
- Resolve axis orientation with the asymmetric target-version test.
- Import only into an offline backed-up show, inspect visually, and re-export for comparison.
