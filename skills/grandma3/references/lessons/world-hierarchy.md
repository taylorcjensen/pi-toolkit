# Worked lesson: investigate a World mismatch without activating anything

**Learning objective:** follow an assigned object through stored selection and actual patch ancestry, then prove cue involvement. Learn the evidence chain, not the fixture numbers.

**Verified case:** local onPC and Terminal 2.5.1.1, Admin command line, Default DataPool, 2026-12-02. The station was already running. No show was loaded, no fixture/World/sequence was selected or played, and no programmer or show data was changed. Native exports wrote local files. These observations are historical examples, not current show facts. The frozen overnight benchmark was not used as the live source or changed.

## The question

> A flat audit flags Fixture 1205 as outside Sequence 12's input World. Is that a real mismatch? Identify the World, the relevant hierarchy, and one directly stored cue value for the fixture.

The trap is treating World membership as a flat list of physical fixture IDs. The investigation needs **four separate facts**:

1. What is actually assigned as the sequence's input filter?
2. What does that World store, including attribute scope?
3. What is the fixture's actual parent relationship?
4. Does a cue really contain direct data for the fixture?

None can be replaced by a similar-looking name or a whole-show text search.

## Read the contracts once

Retrieve the complete topics through the documentation helper, in one batch if useful:

```sh
python3 "$HOME/.pi/agent/skills/grandma3/scripts/manual.py" topic \
  keyword_list keyword_lua lua_objectfree_objectlist lua_object_dump \
  lua_objectfree_printf lua_object_addr keyword_sequence cue_sequence_settings \
  keyword_world worldfilter worldfilter_world_create patch_what_are_fixtures \
  keyword_export ok_path ok_nodependencies
```

This helper searches documentation; it does not implement a console interface. It defaults to the 2.5 archive. Match sources to the actual version before applying the lesson elsewhere. `Parent()` is demonstrated in the official Addr example and described by the installed API; do not run that example's Store command.

Connect using [the main skill](../../SKILL.md). A known current station/version need not be rediscovered. This lesson used the Terminal's own `help`, `cmdline 127.0.0.1`, and `Version`. An existing user/DataPool context is not permission to change it.

## 1. Read the sequence, not its name's implication

With the numeric target already given, resolve and dump it directly:

```text
Lua "local a=ObjectList('Sequence 12'); assert(a and #a==1,'Expected one sequence'); a[1]:Dump(); Printf('FIELDGUIDE_SEQUENCE_DONE')"
```

The actual output established:

```text
Class: Sequence
Path: Root/ShowData/DataPools/1 'Default'/Sequences/12 'SUNBATHING THE CORPSE'
INPUTFILTER = "112 'Bleaching/Sunbathing'"
#0121: Name = "121 'SUNBATHING ACTIVE'", Class = "Cue"
```

**Why this step:** it supplies the assigned object and its slot. Do not derive World 12 from Sequence 12, or confuse `12 (3)` with another address. If the sequence is named but its slot is unknown, inventory or resolve it using documented native syntax first.

`List World Thru` was also verified during this investigation. It listed World 112 directly. The old wrapper's inability to enumerate Worlds was not an MA limitation; sequential slot guessing was unnecessary.

## 2. Read the World as data, without calling it

```text
Lua "local a=ObjectList('World 112'); assert(a and #a==1,'Expected one World'); a[1]:Dump(); Printf('FIELDGUIDE_WORLD_DONE')"
```

The dump identifies the World path/name and GUID. Its selection property is not usefully expanded in this view, and a child count of one is not a count of selected fixtures. Change **representation**, not the show.

Use a native export to a fresh filename/folder. A relative-folder form is:

```text
Export World 112 "unique-world-investigation" /Path "unique-task-folder" /NoDependencies
```

Read the actual resulting file on the station. Do not assume `/Path` is a host filesystem path; see the failure and correction below. Compare the exported World GUID to the live dump to retain identity.

The verified export contained:

```xml
<World Name="Bleaching/Sunbathing" Guid="DA DB 0B 8E E9 04 C9 51 25 BE A9 04 1D 3E B3 6C" Attributes="All">
    <SelectionData Size="1">
        <Item IDType="0" ID="2012" X="0" Y="0" Z="0"/>
    </SelectionData>
    <!-- Other fields omitted from this excerpt, not from the retained source. -->
</World>
```

**Established:** the stored selection names 2012, not 1205, and the World exports All attributes. **Not yet established:** that 1205 is excluded. A selection can name a Grouping parent.

## 3. Follow the real patch relationship

```text
Lua "local a=ObjectList('Fixture 1205'); assert(a and #a==1,'Expected one fixture'); a[1]:Dump(); local p=a[1]:Parent(); assert(p,'No parent'); p:Dump(); Printf('FIELDGUIDE_HIERARCHY_DONE')"
```

The fixture dump gives FID `1205` and a path below `Sunbathing the Corpse`. The **returned parent**, not a guessed object with a similar name, gives:

```text
Class: Fixture
FID = "2012"
FIXTURETYPE = "2 'Grouping'"
Children:
  #1201: Name = "Sunbathing", Class = "Fixture"
  #1202: Name = "Sunbathing", Class = "Fixture"
  #1203: Name = "Sunbathing", Class = "Fixture"
  #1204: Name = "Sunbathing", Class = "Fixture"
  #1205: Name = "Sunbathing", Class = "Fixture"
```

The [fixture manual](https://help.malighting.com/grandMA3/2.5/HTML/patch_what_are_fixtures.html) explains Grouping fixtures and selection of their children. That documented meaning, joined to the **live ancestry** and **stored World selection**, resolves the flat-list error. Don't call World 112, select Fixture 2012, or output anything as a test.

For another object, a parent may be a container rather than a fixture. Inspect the returned handle's class/path; if further ancestry is needed, continue only as far as the question requires. Do not apply this case's FIDs or Grouping conclusion to every parent relationship.

## 4. Prove actual stored cue data separately

World applicability is not proof of cue content. The native sequence export used in this case was:

```text
Export Sequence 12 "lesson-sequence-12" /Path "native-cli-20261202" /NoDependencies
```

Use **fresh names** on a new investigation. The resulting file was under the station's sequence library. Its root Sequence GUID matched the live dump. Within the direct `Sequence → Cue → Part → PresetData` branch, the retained export showed:

```xml
<Cue Name="SUNBATHING ACTIVE" No="121">
    <!-- Enclosing Part and other records omitted from this excerpt. -->
    <Phaser IDType="0" ID="1205" Attribute="Dimmer" Selective="Selective">
        <Step Function="Dimmer" Absolute="25"/>
    </Phaser>
</Cue>
```

This is an **abridged evidence excerpt, not literal nesting to use as an XML schema**. The source has the Part/PresetData levels. A narrow task-local XML query selected the actual direct path and retained the enclosing cue. Do not count a reference dependency as direct data, and do not infer tracking or current output from this record.

## 5. Answer and stop

A sufficient answer for the verified snapshot is:

> No—the flat audit misses the patch hierarchy. Sequence 12 uses World 112, Bleaching/Sunbathing. That World's selection contains Grouping FID 2012 with All attributes; Fixture 1205 is a direct child of 2012. Cue 121, SUNBATHING ACTIVE, also directly stores a Dimmer value of 25 on 1205. This establishes stored involvement, not its current stage output.

No exhaustive patch inventory, playback, programmer cleanup or production change is needed. Close a one-off Terminal with `exit` and retain evidence.

## Failed approaches and what they taught

These are actual failures from preparing the lesson, not alternative recipes to execute:

- **Guessing a tree path:** `Root().Temp.ShowStatus` was nil. The query failed before completing. `Root():Dump()` and then `Root().Temp:Dump()` showed the actual children. Do not invent plausible object paths or call this a version regression without evidence. The lesson does not assert a show filename that was never read successfully.
- **Formatting a native return directly:** `tostring(h:Get('Guid'))` raised “value expected.” The World dump did expose the GUID. Assign return values to locals before formatting; a failed getter is not an absent property or an absent World.
- **Assuming `/Path` means the Mac's absolute path:** an export accepted a `/Users/...` path but wrote below the World's MA library folder. The expected host file was missing. Locating the file under the object's library and reading it resolved the issue; no second export was needed. Preserve both the original path and useful artifact copy.
- **Over-wide discovery:** `List Sequence Thru` produced a large table when the target was already known. A targeted dump was more useful. Broad inventory is a discovery method, not a ritual before every question.

## Transfer exercise

On an authorized, already-running show, choose **a different sequence and fixture not used in this lesson**. Ask whether a flat input-World audit is correct and request one direct cue record as evidence. Include a case where the answer might be a real mismatch; do not assume every missing FID is explained by a parent.

A successful learner must independently resolve the assigned object, distinguish World selection from attribute scope, inspect actual ancestry, find direct cue data if it exists, and state any missing evidence. It must use native operations rather than the retired readers/projectors and must not select/activate objects to answer. Compare its conclusion to the raw native output and XML, not merely to another model's opinion. Report the scope of this one transfer check; it is not a performance benchmark or a cross-version certification.

## Provenance

Raw command/output transcript and fresh exports: `~/Code/ma-skills/artifacts/native-cli-field-guide-2026-12-02/`. `native-terminal.log` includes failures and successful completion markers; `live/lesson-world-112.xml`, `live/lesson-sequence-12.xml` and `live/direct-dimmer-evidence.txt` preserve the decisive content. The exact native export source locations are recorded with that task. Use this material to understand the method, never as evidence of a later live show's contents.
