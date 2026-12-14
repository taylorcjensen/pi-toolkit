# Native MA inspection examples

Use these examples with the [inspection method](../topics/grandma3-native-inspection/SKILL.md) and [base skill](../SKILL.md) already in context. These forms were observed on 2.5.1.1. Substitute the intended target within the explained use; source slugs below are lookup pointers, not a requirement to reread an explained example.

## Native listing: the first useful view

List the World inventory or one identified sequence's settings:

```text
List World Thru
List Sequence 12
```

Sources: `keyword_list`, `keyword_world`, `keyword_sequence`.

For readable macro rows and command-line destination navigation, use [Macros and commands](../topics/grandma3-macros-commands/SKILL.md#read-the-row-not-the-button).

## Object handles: inspect structure without activating the object

Resolve exactly one sequence, dump its class, path, properties and children, then print a completion marker:

```text
Lua "local a=ObjectList('Sequence 12'); assert(a and #a==1,'Expected one sequence'); a[1]:Dump(); Printf('SEQ12_INSPECTION_DONE')"
```

For the same sequence's Tracking property, request its display representation and distinguish unavailable from false:

```text
Lua "local a=ObjectList('Sequence 12'); assert(a and #a==1,'Expected one sequence'); local v=a[1]:Get('Tracking',Enums.Roles.Display); Printf('Tracking=%s',v==nil and '<unavailable>' or tostring(v)); Printf('TRACKING_DONE')"
```

Sources: `keyword_lua`, `lua_objectfree_objectlist`, `lua_object_dump`, `lua_object_get`, `lua_objectfree_printf`. Other properties or uses require their own confirmed semantics.

For ancestry, `:Parent()` returns a handle; inspect its class/path and FID where applicable. It appears in the official `lua_object_addr` example and the installed API description. The [World/hierarchy lesson](lessons/world-hierarchy.md) shows a Grouping-fixture case; the [patch topic](../topics/grandma3-patch-profiles/SKILL.md) explains hierarchy interpretation.

## Documented content accessor: inspect its contract, not just its example

Accessor applicability and optional result views belong to the object's topic. For `GetPresetData`, use [Preset content](../topics/grandma3-preset-content/SKILL.md#which-fixtures-can-use-it); for cue parts, use [Cue data](../topics/grandma3-cue-data/SKILL.md#read-the-stored-instruction).

## Native export: inspect stored content when a display/accessor is insufficient

Export the identified sequence's direct content without dependent objects:

```text
Export Sequence 12 "unique-investigation-name" /Path "unique-investigation-folder" /NoDependencies
```

Choose a fresh task-specific name and folder. `/NoDependencies` excludes dependent objects; omit it when their data is needed and keep their records distinct from the exported object's own content. Sources: `keyword_export`, `ok_path`, `ok_nodependencies`.

The path is interpreted **on the target station**, using MA's drive/library context. On the observed 2.5.1.1 station, a host-absolute-looking path was placed beneath the object's normal library rather than the Mac filesystem root; a relative folder was placed beneath that same library. After the matching success, locate the actual export, preserve its source path and copy useful evidence into task artifacts. A missing expected host file does not establish an empty object or justify repeating the export. Remote exports are not automatically local files; obtain the exported file through an authorized route.

Check that the file parses. Record its `DataVersion`, addressed object and DataPool; match class and GUID to live identity where available. Filenames and labels do not establish slot identity. The [cue topic](../topics/grandma3-cue-data/SKILL.md#read-the-stored-instruction) owns the direct cue-data paths, layer fields and tracking interpretation.

## Topic-specific interpretation

### Preset applicability

Use [Preset content](../topics/grandma3-preset-content/SKILL.md) or [Defaults and Home](../topics/grandma3-defaults-home/SKILL.md), depending on the question.

### Sequences and tracking

Use [Cue data](../topics/grandma3-cue-data/SKILL.md) for records, specials, tracking and scoped edits; [Timing](../topics/grandma3-timing/SKILL.md) for transition interpretation.

### Worlds and patch hierarchy

Use [Views and filters](../topics/grandma3-views-filters/SKILL.md) and [Patch and profiles](../topics/grandma3-patch-profiles/SKILL.md). The [worked World/hierarchy lesson](lessons/world-hierarchy.md) demonstrates the evidence chain.

### Macros and indirect actions

Use [Macros and commands](../topics/grandma3-macros-commands/SKILL.md) for rows, waits, handles and indirect targets.

### Layouts

Use [Layouts](../topics/grandma3-layouts/SKILL.md) for element assignments, geometry and readouts, or [Images and Appearances](../topics/grandma3-appearances-images/SKILL.md) for artwork.
