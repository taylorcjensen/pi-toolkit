---
name: grandma3-selection-grid
description: Choose and inspect grandMA3 fixture selections, subfixture ranges, Group contents, Selection Grid geometry and MAtricks ordering. Use for grid repairs, stacks, radial rings and Group comparisons; not for editing Layout artwork, fixture types or phaser values.
disable-model-invocation: true
---

# Fixture selection, Groups and the Selection Grid

Use this when the result is **which fixtures, at which hierarchy level, in what order and at which grid positions**. Load the [base skill](../../SKILL.md) if it is not already in context.

## Identify the selection

A **Group** stores fixture membership, order and XYZ grid positions, not attribute values. Its “layout” may mean those positions, not a Layout pool object's elements or fixtures' physical stage positions. A patch **Grouping fixture** is a fixture, not the Group pool object that might select it. A feature group is a set of attributes, not a fixture selection.

- **Current selection:** identify the user/profile and active selection. An empty selection in the Terminal user's environment neither contradicts another programmer's selection nor proves the programmer has no values. In MAtricks, hold **ActiveSel** to choose selection 1 or 2; e.g., `Select Selection 2`. **Active** or the **Set** key toggles MAtricks, not the selection number. For a toggle macro, read the actual state; don't infer it from the suffix of the selection handle's address or maintain an independent flip-flop.
- **Stored Group:** read the addressed object's stored selection, not the current selection after calling successive Groups. Bare `Group` with an address selects fixtures and can accumulate members or place them at a cursor offset. A native listing gives identity/settings, not the ordered member grid. If needed, use a native export or inspect the actual Group representation on the target version; a blank dump field or zero child count is not an empty member list. See [native inspection](../../references/inspection.md).
- **“Fixtures in a phaser”:** establish whether the operator means stored membership in a particular object, current playback, or phaser data in the programmer. Changing phase order answers none of these. A sheet mask showing only selected fixtures is a display restriction, not a new selection or a Store/Update scope.

## Choose the hierarchy before the range

Resolve a representative actual parent, its direct children and any pixel grandchildren for **each relevant type/mode**. A pixel master and its individual pixels can both form a neat-looking grid; only one may be the requested member. “First pixel” is not necessarily `.1`. A fixed Group of today's first pixels does not maintain itself as the patch changes.

The dot descends a level; complete a parent list **before** descending, and give a range endpoint at its **current** level. For a verified branch, `Fixture <fid>.2.1 Thru 24` means siblings 1 through 24 under child 2; the repeated full dotted endpoint failed in the historical pixel case. This is a grammar example, not a fixture profile. Repeating `Fixture` starts another top-level operand when combining levels. To retain parents and add a branch of an **arbitrary current selection**, derive children from those actual roots. A count is not an ID range; a whole-patch wildcard is not equivalent.

`Down` follows subfixture geometry; `Up` returns to the former selection. This is navigation with history, not guaranteed fresh enumeration. A flat list of child IDs alone also loses the parent-grid relationship. For repeatable mixed-fixture macros, gather distinct roots and bounded direct children without changing selection, check the *composed* selector before replacing anything, and stop on an inner failure. Use [hierarchy-code safeguards](../../plugins/references/authoring-guide.md#selection-and-hierarchy-code) for traversal and generated-command bounds; a historical batch size is not an MA limit. Do not clear a programmer to discover what was selected.

## Build or repair the geometry

| Requested result | Choose the operation |
|---|---|
| Visible vertical column | Fix X and Z, span Y, then select the intended members. Use another X for the next column. |
| Same XY tile, distinct depth | Fix X and Y, span Z explicitly: `Grid <x>/<y>/<first-z> Thru <x>/<y>/<last-z>`, then select. The span positions the **next selection**; it does not translate existing fixtures. `NextZ` steps through a selection, not its coordinates. **Move Grid Cursor: None** controls what happens *after* selection; it doesn't stack a range. |
| One row, master fixtures in numerical order | `TopUp` followed by `Grid "Linearize" "Numerical"` changes the working selection. Numerical means ascending **FID**, then CID. For visual scan order use the toolbar's left-to-right or top-to-bottom linearization, not numerical. The historical two-line macro was stored, not run. |
| Preserve an existing Group's shape at a different hierarchy level | Match each child to its actual parent; copy the parent's anchor and retain any intended local pixel offsets. Preserve member identity, order, Z and deliberate gaps. Inspect **Preserve GridPositions** (off removes gaps/offsets); when merging, check **Grid Merge Mode** (Append X versus retaining current coordinates). Do not derive pixel offsets from ID digits or assume a fixed pixel count. |

For a disputed grid, compare **address → XYZ** and, separately, selection order. `SelectionFirst()` and `SelectionNext(index)` return a **zero-based patch index** and XYZ for the active selection; `GetSubfixture(index)` resolves that index to the fixture object. These are not FID or CID numbers. When building a complex selection, check the failure that matters: wrong branch, missing members, translated columns, or unintended occupied-cell collisions. A saved pixel Group recalled with different traversal endpoints but the correct address-to-coordinate mapping. Conversely, a repair recalled the expected member count at the wrong offset. An unexpected unrelated fixture is reason to stop and re-establish context, not to Store anyway. If the question is about **stored** geometry, read that object; an accepted Store and a pre-store grid check are not a post-store geometry audit.

## Put the effect's order on the right axis

- **One-by-one center-out:** choose the center and plane that mean “center” for this rig. For physical rings use verified stage coordinates, not FID order or an unrelated Layout drawing. Sort by distance and place successive fixtures along grid X.
- **Synchronized rings:** group similar distances into bands that fit the actual rig. Put one band per X column, separating its members on Y. A later X-only phase spread can then treat a ring as one position. Check that columns contain the intended members and radii progress outward. An approved Group edit prepares this geometry; it neither creates nor demonstrates the phaser.
- **MAtricks:** Block treats adjacent positions together; Group alternates positions among a specified number of sets; Wings approaches from opposite directions. These are axis-based tools, not Group pool objects or a calculation of physical radius. Mirroring grid coordinates is also not MAtricks Invert, which changes how values are applied. For a range that should restart per row rather than span the whole grid, inspect Align Range (e.g., **Rx** for per-row X). A numeric range does not establish named-color interpolation syntax.

## Sparse grids and shared geometry

For a pixel ring, specify numbering direction, seam, orientation and required symmetries. Snap to integer cells and inspect the resulting neighbor distances **including the wrap**; generate the diagram from those same coordinates. A larger lattice can reduce distortion without giving equal spacing. Physical pixel numbering needs the exact fixture/mode documentation, not a grid sketch.

Separate occupied fixtures from coordinate extents, patched parameters and measured runtime cost. The consulted Grid topics give no numeric capacity or processing-cost model. Neither a large stored example nor empty space proves unlimited capacity or negligible cost. Store a Group for a particular selection arrangement; **GridStore** instead transfers subfixture positions to the fixture type in the show and affects other fixtures of that type. A Group repair is not authorization for that shared edit.

## Compare Groups before merging, moving or deleting

For duplicates, compare actual members (including subfixture identity). For near matches, rank pairs by shared members relative to their union and report the fixtures only in each Group; the score isn't a deletion threshold. Then compare order, XYZ, inversion flags, cursor behavior and master mode. Equal membership can mask swapped grid positions or a **Negative** master versus **None**. Positive masters combine as HTP, Negative as LoTP; a Negative limit takes priority over a Positive one where they overlap. Scaling multiplies intensity; Additive contributes intensity by HTP. An executor normally controls its one assigned Group; a new Group of combined members is not a link between independent masters. Do not change mode or move a fader to inspect it.

A confirmed empty Group can still be a recipe selection or an assigned master. Deleting it can remove the recipe's selection or empty its executor; removing just the executor assignment can leave the Group's limiting effect in force. Check relevant consumers before cleanup. For renumbering, distinguish native object references from literal Group numbers in macro/plugin command text; bare `#…` targets in macro lines and cue parts may also resolve to Groups. Resolve class and identity, include disabled rows in a stored-command audit, and leave unresolved targets unresolved. Use a non-activating lookup to check a proposed quoted name maps uniquely to the intended Group. A listing that matched one mixed-case name on one build isn't a universal case-matching rule.

[Evidence, manual topics and historical limits](references/evidence.md)
