# grandMA3 manual lookup

The official web manual is archived as one SQLite file per branch in the skill’s `data/manual/` directory (`grandMA3_manual_v2.5.sqlite` by default). It includes source HTML, searchable article text, original images, and searchable image OCR. The [base skill](../SKILL.md#examples-and-manual-lookup) owns when a lookup is needed. See the [Rust archive builder](../scripts/manual-archive/README.md) to capture another branch or refresh the snapshot.

## Search, then read complete topics

The bundled Python helper opens SQLite read-only. `topic` returns the article with OCR and a local original-image link at each image occurrence. Use OCR for clear labels, menu text, and other readable text; no need to open the image to reread it. `search` includes OCR, so a search match alone is not evidence that a term appears in the article’s prose.

```bash
python3 "$HOME/.pi/agent/skills/grandma3/scripts/manual.py" search 'color mixing'
python3 "$HOME/.pi/agent/skills/grandma3/scripts/manual.py" search 'channel' --lua
python3 "$HOME/.pi/agent/skills/grandma3/scripts/manual.py" topic keyword_list keyword_lua
python3 "$HOME/.pi/agent/skills/grandma3/scripts/manual.py" source plugins
```

Use `--version 2.4` (before `search`, `topic`, or `source`) when a matching archive has been built. `issues` lists capture and OCR gaps. `asset SHA256 --ocr-json` returns the stored OCR report for that image, including inferred table markup for LightOnOCR builds.

Replace the search words with the missing fact. `--lua` restricts search to the Lua API documentation; the API is useful for ordinary live inspection, not only plugin authoring. Topic accepts several exact slugs in one call; retrieve independent known topics together.

Search efficiently:
- Start with the object's noun and the data needed, or an exact function name. Search separately for the **content-access method** and the **meaning of its result**. Looking up only `List` or an object keyword is insufficient for a question about stored values.
- Search terms are ANDed by FTS5. A long sentence often returns nothing: shorten it or use `OR` for alternatives. Use `--lua` when you need a callable data accessor rather than a GUI operation. Check the actual returned function signature and table keys.
- A topic titled “Create” or “Edit” can also document inspection, navigation, storage semantics, and interpretation. Do not discard it based on its title.

Useful entry points for a needed lookup:

| Need | Topics |
|---|---|
| Terminal connection | `onpc_terminal_app`; installed Terminal `help` for `CMDLINE [ip]` |
| Objects, properties, child navigation | `keyword_list`, `keyword_changedestination`, `use-property` and the target object's topic |
| One-off Lua inspection | `keyword_lua`, `lua_objectfree_objectlist`, `lua_object_dump`, `lua_object_get`; search `--lua` for the particular data accessor |
| Reading children or references | `lua_object_children`, `lua_object_getreferences`, `lua_object_getdependencies`; their scope is not identical to stored fixture/value data |
| Inspecting exported object data | `keyword_export`, `ok_path`, `ok_nodependencies` for native CLI exports; `lua_object_export` only when choosing that documented API; also read the object's storage semantics |
| Preset content without assuming an export schema | `lua_objectfree_getpresetdata`; read argument defaults and the optional fixture-keyed view |
| Worlds and hierarchy | `keyword_world`, `worldfilter`, `worldfilter_world_create`, `patch_what_are_fixtures`, `cue_sequence_settings`; use the [worked lesson](lessons/world-hierarchy.md) for the evidence chain |
| Stored relative instructions, cleanup and Stomp | `keyword_release`, `keyword_remove`, `keyword_stomp`, `ws_calculator`; [Track Sheet scopes](console-operations.md#track-sheet-edits-check-both-scope-controls) are independent of the starting cell |
| Defaults and actual runtime values | `patch_parameter_list`, `lua_objectfree_getrtchannel`, `lua_objectfree_getrtchannels`; compare assigned reference, content and effective default |
| Selection traversal or generated commands | `operate_selection`, `lua_object_children`, `lua_objectfree_selectioncount`, `lua_objectfree_selectionfirst`, `lua_objectfree_selectionnext`, `lua_object_addr`; [authoring safeguards](../plugins/references/authoring-guide.md#selection-and-hierarchy-code) |
| Reviewed task-local Lua file without plugin import | `keyword_luafile`; file/effects remain scoped to the authorized target |
| Parking, station divergence or explicit OSC work | `keyword_park`, `worldfilter_filter_rules`, `network_session_join`, `remote_inputs_osc`, `keyword_sendosc` as applicable |
| API discovery on the installed version | `keyword_helplua`; existing unversioned API exports require provenance checks |

## Direct SQLite fallback

If the helper is unavailable, use qualified columns (both joined tables contain `slug` and `title`):

```bash
db="$HOME/.pi/agent/skills/grandma3/data/manual/grandMA3_manual_v2.5.sqlite"
sqlite3 -readonly "$db" \
  'SELECT topics.slug, topics.title, topics.url, snippet(topic_search, 3, "[", "]", "…", 18)
   FROM topic_search JOIN topics USING (slug)
   WHERE topic_search MATCH "color mixing" ORDER BY rank LIMIT 10;'

sqlite3 -readonly "$db" "SELECT breadcrumb, body, url FROM topics WHERE slug = 'keyword_list';"
```

## Archive provenance and source fallback

- URLs identify the vendor branch; some topic bodies retain older version labels. Check version-sensitive behavior against the target release.
- If the extracted article is unclear, use `source SLUG` or the stored official URL. A source gap such as the blank `keyword_on` article is not evidence that a feature is unavailable. A page recovered from MA’s same-branch search data is labeled as a fallback.
- Read the original when the answer depends on layout, colors, icons, which cell belongs to which heading, or a consequential reading that looks ambiguous (for example, a cue number or decimal). `no_text_detected` does not prove an image contains no text. Cite the official topic URL and identify the image when relying on it.
