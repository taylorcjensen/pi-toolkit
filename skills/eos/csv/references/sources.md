# Sources and evidence boundaries

Accessed 2026-09-14. ETC pages are authoritative for the claims attributed to them; the sample export is evidence about one show/version only. Anything labeled inference or untested requires an offline target-version check.

## Official ETC sources

1. [Eos Family Online Help — Importing Show Data](https://www.etcconnect.com/WebDocs/Controls/EosFamilyOnlineHelp/en/Content/05_Show_Files/Importing_Show_Data.htm)
   - Verifies that Eos imports CSV spreadsheets.
   - Warns that consoles store/use data differently, imported playback may differ, and some data may not import.
   - Documents pixel-map block structure, required/optional columns, fixture-selection priority, scale defaults, map sizing, and its version of axis direction.
   - Its “Import Options and Mapping” section says the listed options apply **when importing certain file types**. It does not explicitly establish that Starting/Ending Channel, Overwrite, Update Fixture Types, XYZ-only, text-only, mapping fields, generic address forms, or Map Devices all apply to native Eos CSV. Do not advertise them as generic CSV controls without target-version UI evidence.

2. [ETC Support — Importing and Exporting CSV Files for Eos](https://support.etcconnect.com/ETC/Consoles/Eos_Family/Software_and_Programming/Importing_and_Exporting_CSV_Files_for_Eos)
   - Defines CSV as a way to document and edit an Eos show file: export, edit the spreadsheet, and re-import it.
   - Discourages CSV exported by another program because incorrect field order can fail import.
   - States that CSV import replaces active show data with CSV data. Its patch example shows a CSV repatch can unpatch one existing channel, retain another, and move a third. This is why the workflow never promises a harmless general merge.

3. [ETC Support — CSV Importing and Exporting for Pixel Maps](https://support.etcconnect.com/ETC/Consoles/Eos_Family/Software_and_Programming/CSV_Importing_and_Exporting_for_Pixel_Maps)
   - Verifies that pixel-map CSV may be part of a larger show CSV or standalone, and may be built/edited with outside tools.
   - Provides the complete pixel-map column table and import precedence.
   - Requires absolute address values for pixel maps.
   - Says X increases down and Y increases right, contradicting source 1.
   - Contains a malformed address-ignored example whose data rows are wider than the declared title row; see `pixel-maps.md`.

4. [Eos Family Online Help — Exporting Show Data](https://www.etcconnect.com/WebDocs/Controls/EosFamilyOnlineHelp/en/Content/05_Show_Files/Exporting_Show_Data.htm)
   - Verifies CSV export, selectable show aspects/ranges, decimal notation for multicell fixtures, and ASCII/Latin1, UTF-8, or UTF-16 encoding choices.
   - Explicitly says not all show data is saved to CSV and recommends exporting from Eos before modifying/importing.
   - Verifies that pixel-map layouts and definitions are included in CSV exports.

## Source conflicts and defects

| Issue | Evidence | Required handling |
|---|---|---|
| Pixel-map axes | Online Help: X right/Y down. Support article: X down/Y right. | Run a small asymmetric export/import test in the exact target version. |
| Support article sample width | Four headers, five values in the address-ignored rows. | Do not copy; make title and data widths equal. |
| Online Help sample fixture identity | Final sample row has blank `CHANNEL` and no `ADDRESS` despite the stated nonzero requirement. | Do not copy; require a nonzero channel or address. |
| General versus pixel address | General mapping text allows absolute or port/offset; pixel article requires absolute only. | Apply the narrower absolute-only rule inside `START_PIXELMAP`. |
| “Certain file types” import options | Help lists options after describing many import formats, without tying each to CSV. | Do not claim generic CSV overwrite/merge switches or mapping options. Use observed target-version UI evidence if needed. |

## Evidence vocabulary for answers

- **Verified official fact:** directly supported by one of the ETC pages above. Cite the page.
- **Observed sample fact:** measured from the complete sample scan in `observed-sample.md`. State that it is one export.
- **Inference:** interpretation based on names/relationships, such as treating a row tuple as a practical identity. Label it and preserve unknowns.
- **Untested behavior:** an edit or corrected example not imported into Eos during this work. Never describe it as accepted or safe in production.

## What was not validated

- No Eos console or Eos Nomad runtime import was performed.
- No show data was uploaded, imported, or modified.
- The sample did not reveal its originating Eos software version in the CSV itself.
- No source establishes a complete enum for target/reference/track/mark/block/assert/effect codes.
- No source promises byte-stable CSV round trips through Python or a spreadsheet.
