# Version discipline: one field guide, matching sources

Use this for source provenance and observed version discrepancies. The [base skill](../SKILL.md#examples-and-manual-lookup) owns the example-reuse and documentation policy.

## When starting or changing stations

- A locally installed version is not proof of a remote target's version. Use the target's `Version` result when its version is unknown or changed and retain it with consequential evidence.
- A page's older embedded label can reflect unchanged text. Check the actual returned page when choosing another official branch; changing a version number in a URL does not prove the article exists.
- `HelpLua` produces an export: establish its output location and freshness, and do not overwrite a useful existing export casually. The existing unversioned API text on this Mac is a clue, not proof it came from today's target.
- If behavior differs, record the specific expected/documented behavior, actual output, target version and source/evidence link. Stop consequential writes when the mismatch makes their effect uncertain.

## What to record, and where

- **Documented:** cite the official versioned page/API contract. The manual controls syntax and semantics; these notes are navigation.
- **Observed:** include the exact version, context, command, result and date. Observed export schema or formatting is not a permanent API contract.
- **Practice:** explain why we prefer an approach, such as a short native dump before a large export. This is advice, not a claim that other supported methods are unavailable.
- New show values belong in task evidence, not the version ledger. Add a ledger entry only for a reusable capability, discrepancy or verified workaround.

## Verified observations, not a release compatibility matrix

| Scope | Evidence and practical consequence |
|---|---|
| macOS Terminal 2.5.1.1, 2026-12-02 | Unconnected `help` advertises `CMDLINE [ip]`. The [onPC Terminal article](https://help.malighting.com/grandMA3/2.5/HTML/onpc_terminal_app.html) illustrates `sysmon`. Use the client's documented command-line connection for command work; do not conclude it is unavailable because that article shows another mode. |
| Local onPC 2.5.1.1, Admin/Default, 2026-12-02 | Native `List World Thru`, `ObjectList`/`Dump`, `Parent()`, and native World/Sequence exports worked. |
| Same station/export context | `Export World 112 "lesson-world-112" /Path "/Users/tcj/Code/ma-skills/artifacts/native-cli-field-guide-2026-12-02/live" /NoDependencies` wrote beneath `~/MALightingTechnology/gma3_library/datapools/worlds/Users/tcj/Code/ma-skills/artifacts/native-cli-field-guide-2026-12-02/live/`, not the host-absolute path. A relative `/Path "native-cli-20261202"` for Sequence export wrote beneath its normal sequence library. The [/Path documentation](https://help.malighting.com/grandMA3/2.5/HTML/ok_path.html) discusses drive roots; do not equate an MA drive root with the host filesystem root. Verify the actual output location. This is an observation of this context, not evidence of when behavior changed. |
| Same station | `Version` reported Lua core `5.5.0`; the archived [Lua keyword page](https://help.malighting.com/grandMA3/2.5/HTML/keyword_lua.html) says Lua 5.4. For interpreter-sensitive behavior use the target's reported runtime and appropriate documentation, not a guessed version from the page text. Basic queries in the lesson were verified on this target. |
| Same station | A direct `tostring(h:Get('Guid'))` on the World failed with “value expected,” while `Dump()` displayed its GUID. Assign getter results to a local before formatting; use an established native representation when a getter is unhelpful. This does not prove that a property is absent or establish a general GUID-access contract. |

Evidence: `~/Code/ma-skills/artifacts/native-cli-field-guide-2026-12-02/native-terminal.log` and the native exports recorded in that task. Earlier 2.5.0.3 observations remain labeled in `console-diagnostics.md`; they have not been re-certified as universal behavior.

## Historical observations recovered from chat evidence

These are investigation leads and counterexamples, not a new compatibility certification. The retrospective read saved evidence and did **not** rerun console commands.

| Historical scope | Observation and limit |
|---|---|
| onPC 2.5.1.1, 2026-11-29 | A source preset update reached embedded Home content while the effective Pan default remained stale, including a fresh read after an operator-reported reboot. Inspect reference, contents and effective RT default separately; no general fix or universal embedded-preset defect was established. See [defaults](console-diagnostics.md#defaults-compare-reference-content-and-effective-value). |
| onPC 2.5.1.0, 2026-10-11 | `GetPresetData` on a cue part returned fixture-keyed records with `dict_flags.up_going`, `down_going`, `blocked` and `has_absolute`; one record was up-going **and** blocked. The archived API documents a preset handle, not these cue flags. Retain this as native discovery evidence, not a supported cross-version cue API or a proven Fixture Sheet color classifier. See the [cue topic](../topics/grandma3-cue-data/SKILL.md#follow-tracking-not-just-records) for interpretation. |
| onPC 2.5.1.1, 2026-11-28 | Textual Highlight/Lowlight Set converted intended raw `1` to `65793`; a typed numeric probe in the owned Patch copy preserved `000001` and was discarded. See [typed properties](../plugins/references/authoring-guide.md#addresses-identity-and-typed-properties); this is not permission to bypass ownership or treat all Set commands as unreliable. |
| Participating stations 2.5.1.1, 2026-11-29 and 2026-12-02 | Matching session/show identity and Connected status coexisted with different executor assignments or cue notes at different endpoints. No cause or universal resync repair was established. See [station disagreement](console-diagnostics.md#when-stations-disagree-after-an-accepted-change). |

## Historical review provenance

The one-off review is retained at `~/Code/ma-skills/artifacts/ma-history-learning-2026-12-02/`. `evidence-ledger.md` maps accepted lessons to source session IDs, physical JSONL line numbers, evidence classes and the edited guide sections. `inventory.json`, lane coverage ledgers and the primary gap review distinguish substantive review, triage, exclusions and duplicate session copies. Raw saved-session paths are in the inventory; historical final answers were not treated as independent proof.

Current guides incorporate only supported methods/corrections. Unresolved MIB causes, featureless-attribute non-storability, universal Override behavior, exact cue-flag color mapping, guaranteed OSC failover, and hardware success inferred from offline plugin tests were deliberately not promoted. Old transport/model choices and show-specific IDs are not new defaults.

## Maintenance rule

On a new MA version, investigate the differences relevant to the task being performed. Do not regenerate a second manual or require a whole compatibility suite before every read. Preserve old evidence, update a contradicted example with its actual scope, and add only the exception needed. The [worked lesson](lessons/world-hierarchy.md) teaches how to discover and check the next case, not which answer to repeat.
