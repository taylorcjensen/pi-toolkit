---
name: grandma3-native-inspection
description: Inspect grandMA3 show objects, stored values and command references without calling them. Use when a native listing, Lua getter or export needs interpretation, not for extra verification after a routine successful command.
disable-model-invocation: true
---

# Native show inspection

Use this for investigation methods and interpreting incomplete results. Load the [base skill](../../SKILL.md) if it is not already in context. The [field guide](../../references/inspection.md) supplies command examples when needed.

## Decide what would settle the question

Identify the missing facts and the evidence layer before querying. This is a working hypothesis, not a mandatory user-facing plan. Choose the smallest useful representation:

| Need | Start with |
|---|---|
| Identity, settings or inventory | `List` of the known address or relevant pool |
| Unfamiliar object structure | `ObjectList` to resolve a handle, then `:Dump()` |
| One known property | Its getter and documented raw/display meaning |
| Stored content | An applicable content accessor, or a native export |
| Relationships | The actual reference, dependency, child or parent handles; these describe different relationships |

A property listing, child count or dependency list is not necessarily stored content. A name is not a relationship. Stored data is not current output, and reported output is not observation of physical light. Use the relevant domain topic for interpretation rather than generalizing a getter or export format from another object:

- [Cue records and tracking](../grandma3-cue-data/SKILL.md)
- [Preset content and applicability](../grandma3-preset-content/SKILL.md)
- [Defaults and Home](../grandma3-defaults-home/SKILL.md)
- [Stored commands and reference audits](../grandma3-macros-commands/SKILL.md)
- [Worlds and filters](../grandma3-views-filters/SKILL.md), [patch hierarchy](../grandma3-patch-profiles/SKILL.md), or [output diagnosis](../grandma3-attributes-output/SKILL.md)

## Identify the object before interpreting the row

Reuse established station, user and DataPool context. If the operator disputes the result, check the intended station/show: a standalone onPC and a console have returned different content for the same object name, number and software version. A shared setup row does not establish a station-local setting.

If the slot is unknown, inventory the relevant pool or resolve an unambiguous name instead of guessing successive numbers. When one object is expected, require one match of the expected class and path. An accepted selector can return a real object of the wrong kind. Discover an unfamiliar path one level at a time from an established handle; patch and DataPool objects are different trees.

Use `:Dump()` to discover properties and children, and `:Get()` only on the class that owns the property. A parent can be an organizational container rather than the physical object you expected. Reconcile conflicting IDs, addresses or types using independent identifying fields. Missing source coordinates do not match live zero coordinates.

`List` tables can wrap; names and blank fields are not reliable whitespace-delimited columns. A parenthesized display number, pool slot capacity or metadata row is not a fixture count. If the representation is ambiguous, change representation rather than inventing a column parser.

## Interpret returned data without inventing defaults

Inspect keys and types before traversing unfamiliar data; use `pairs` for keyed/sparse Lua tables. Metadata keys are not content records. Keep zero, false, an empty string, no return and a failed lookup distinct. Assign a getter result to a local before formatting: direct `tostring(h:Get(...))` can fail when no Lua value was returned. A counter initialized to zero that only counts tables will also print zero for an unavailable result; check the type first.

For exports, parse the actual format, retain the enclosing XML path and preserve identities, references, units and special values. Missing fields are unknown until their defaults are established. A task-local query is appropriate for large files: retain the raw source and compare its selection with an enclosing raw record. Reading a representation does not establish a lossless write-back contract.

## Decide whether the read finished

- Require the requested **data**, not just command acceptance. Lua feedback and runtime errors can arrive after the prompt. For multirow reads, collect through a distinct final `Printf` marker and look for its **printed output**, not its text in the echo. The marker proves control reached the end, not that every expected row was visited.
- Use `Printf`, not ordinary Lua `print`, for Terminal-visible feedback. If a reviewed query cannot fit a short Terminal line, consult `keyword_luafile` for execution of a task-local file on the target station.
- On truncation, preserve the raw result. Narrow fields or split reads into identified batches; reconcile objects and text chunks before counting. Preserve rows returned before an error. A later value-only read cannot fill in a missing reference query.
- A failed read is not evidence of absence. Resolve the specific syntax or contract gap, or choose another representation; do not change the show to make a read work.

One verified counterexample can answer “all?” without a whole-show audit. A whole-population or negative claim needs a sufficiently complete search scope, successful coverage and any unresolved cases. Stop once the requested conclusion is supported.

[Worked World/hierarchy lesson](../../references/lessons/world-hierarchy.md) · [Evidence map and case decisions](references/evidence.md)
