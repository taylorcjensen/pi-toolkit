# grandMA3 web manual archive

A Rust CLI captures a version of MA Lighting's official web manual and builds a self-contained SQLite file. It uses the official navigation tree, MA's search inventory, and same-branch links from articles. It does not execute vendor JavaScript, fetch PDFs, or require a browser or console. Third-party embeds are kept as references, not mirrored.

## Capture and build

Install Rust/Cargo and local LightOnOCR using the [oMLX environment](../../../../../../../README.md#local-llm-server-omlx). The compiler must support the locked dependencies. Run `lighton-ocr --install-model` once before an offline build. The Python lookup helper does not load the model.

```sh
skill="$HOME/.pi/agent/skills/grandma3"
version=2.5  # Set this to the requested MA manual branch.
artifacts="$HOME/.dotfiles/artifacts"
mkdir -p "$artifacts"
work="$(mktemp -d "$artifacts/grandma3-manual-$version.XXXXXXXX")"
target="$HOME/.dotfiles/tools/grandma3-manual-target"
cargo build --locked --release --manifest-path "$skill/scripts/manual-archive/Cargo.toml" --target-dir "$target"
cli="$target/release/grandma3-manual-archive"

"$cli" fetch --version "$version" --capture "$work/capture"
archive="$work/grandMA3_manual_v$version.sqlite"
"$cli" build --capture "$work/capture" --output "$archive"
python3 "$skill/scripts/manual.py" --db "$archive" issues
```

Use a fresh capture directory for a new snapshot. Rerun a failed fetch against the same directory to resume; a successful fetch freezes the manifest. The `build` step needs no network, caches OCR by content and engine identity, and refuses to overwrite a database. `fetch --topic SLUG` is a limited specimen, never a release archive.

## Install or refresh the skill’s data store

Read `issues` before installing. Check any new gaps against the matching official HTML and try a representative topic with the new archive via `manual.py --db "$archive" topic SLUG`. Never install a specimen, a wrong-branch file, or an incomplete build in place of a working archive.

Run this with the variables from the successful build above. The old archive is retained in the same artifact directory as the candidate. Staging in the destination directory makes the final rename atomic for readers.

```sh
(
  set -eu
  test "$(sqlite3 -readonly "$archive" "SELECT value FROM metadata WHERE key='version';")" = "$version"
  test "$(sqlite3 -readonly "$archive" "SELECT value FROM metadata WHERE key='complete_toc';")" = true
  store="$skill/data/manual"
  active="$store/grandMA3_manual_v$version.sqlite"
  mkdir -p "$store"
  if [ -f "$active" ]; then
    previous="$work/previous-grandMA3_manual_v$version.sqlite"
    test ! -e "$previous"
    cp -p "$active" "$previous"
    cmp "$active" "$previous"
  fi
  staged="$(mktemp "$store/.manual.XXXXXXXX")"
  trap 'rm -f "$staged"' EXIT
  cp -p "$archive" "$staged"
  cmp "$archive" "$staged"
  mv -f "$staged" "$active"
  python3 "$skill/scripts/manual.py" --version "$version" topic keyword_at
)
```

The active SQLite file is generated and Git-ignored; the builder and lookup source live in the skill. Keep capture bytes, OCR build state, and previous databases in artifacts, not under the skill. To roll back, verify the preserved file and stage and rename it the same way. Use the [lookup guide](../../references/manual.md) for read-only search, article output, and original image access.

## What is retained

- Original served HTML with hashes, raw official inventories, source URLs, navigation breadcrumbs, HTTP status, and recorded publication gaps. The full article DOM is walked, including text after nested elements and HTML table cell spans. If the direct page is empty but its same-branch search-index entry has content, that entry is used and the fallback is marked.
- Original bytes of first-party assets referenced by articles. Each image position has its own relation to the content-addressed asset, even when the same bytes occur more than once. The helper materializes verified original bytes on demand; the cache is not needed to use or back up the archive.
- LightOnOCR's Markdown and HTML tables, plus searchable plain text and OCR completion status. The model does not produce word boxes or confidence scores. Article prose and image OCR are both indexed. The topic reader labels OCR and links the original at the point of use.

Reproducibility is **for a frozen capture and fixed toolchain**, not for repeated downloads from a changing vendor URL or different OCR runtimes. The manifest and OCR engine/model identifiers are stored in the DB. A publication gap, undecodable image, or input too small for OCR cannot be repaired by promising a correct transcript. Use OCR for clear image text. Consult the original pixels for visual details or if a consequential reading or row/column association is ambiguous. The original HTML tables are distinct from inferred screenshot grids.
