# pyMVR and pyGDTF recipes

These examples target the pinned versions in `../requirements.txt`. Run them with the Python interpreter in the prepared virtual environment. The libraries are useful for modeling and inspection; their writers do not guarantee an unchanged show plot outside an explicitly verified edit.

## Read an MVR with pyMVR

```python
from pathlib import Path
import pymvr

source = Path("/path/to/plot.mvr")
with pymvr.GeneralSceneDescription(str(source)) as mvr:
    print("MVR version:", mvr.version_major, mvr.version_minor)
    for layer in mvr.scene.layers:
        print("Layer:", layer.name)
        for fixture in layer.child_list.fixtures:
            print(fixture.name, fixture.uuid, fixture.fixture_id,
                  fixture.gdtf_spec, fixture.gdtf_mode)
            for address in fixture.addresses.addresses:
                print("  break/universe/address:", address.dmx_break,
                      address.universe, address.address)
```

This loop visits only fixtures directly under layers. Grouped/truss/nested fixtures also exist. For a complete audit, walk the original XML recursively rather than counting only `layer.child_list.fixtures`:

```python
from xml.etree import ElementTree as ET
from zipfile import ZipFile

with ZipFile(source) as archive:
    if archive.testzip() is not None:
        raise ValueError("Damaged MVR ZIP")
    root = ET.fromstring(archive.read("GeneralSceneDescription.xml"))
    fixtures = list(root.iter("Fixture"))
    print("All fixture nodes:", len(fixtures))
    for node in fixtures:
        print(node.get("uuid"), node.findtext("FixtureID"),
              node.findtext("GDTFSpec"), node.findtext("GDTFMode"),
              [(a.get("break"), a.text) for a in node.findall("./Addresses/Address")])
```

`pymvr.Address` exposes `universe`, `address`, and `dmx_break`, decoded from MVR's absolute address. In XML the text is generally a one-based absolute DMX address; the MVR reader also accepts dotted input. Keep the raw text when comparing archives so format changes are visible.

## Inspect an embedded GDTF with pyGDTF

A GDTF referenced by `GDTFSpec` may be packed in the MVR. Do not assume it is there: check the exact member name. Put its bytes in a temporary `.gdtf` so pyGDTF can read its contained `description.xml` and resources.

```python
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import pygdtf

mvr_path = Path("/path/to/plot.mvr")
member_name = "Manufacturer@Fixture.gdtf"  # exact GDTFSpec value from XML
with ZipFile(mvr_path) as mvr_archive:
    if member_name not in mvr_archive.namelist():
        raise ValueError(f"Missing embedded GDTF: {member_name}")
    gdtf_bytes = mvr_archive.read(member_name)

with TemporaryDirectory() as temporary_dir:
    profile_path = Path(temporary_dir) / "profile.gdtf"
    profile_path.write_bytes(gdtf_bytes)
    with ZipFile(profile_path) as profile_archive:
        if profile_archive.testzip() is not None:
            raise ValueError(f"Damaged embedded GDTF: {member_name}")
        profile_archive.read("description.xml")
    with pygdtf.FixtureType(str(profile_path)) as profile:
        print(profile.manufacturer, profile.name, profile.fixture_type_id)
        for mode in profile.dmx_modes:
            print(mode.name, mode.dmx_channels_count, mode.virtual_channels_count)
```

Use `pygdtf.FixtureType(str(path))` for a standalone `.gdtf`, or `pygdtf.FixtureType(dsc_file=str(path))` for a standalone `description.xml`. For attributes, DMX channels, geometry, physical emitters, and defaults, inspect the exact mode and objects; see the [pyGDTF README](https://github.com/open-stage/python-gdtf#usage) and source for the installed version. Profile defaults are not evidence of the fixture's actual DMX behavior: cross-check the manufacturer's DMX map.

## Writers: only after a round-trip test

The pyMVR writer serializes a scene and user data into a **new** archive. It does not automatically copy the source ZIP's other members:

```python
writer = pymvr.GeneralSceneDescriptionWriter()
writer.serialize_scene(mvr.scene)
if hasattr(mvr, "user_data"):
    writer.serialize_user_data(mvr.user_data)
writer.files_list = [(str(path), name) for path, name in resources]
writer.write_mvr(str(new_output_path))
```

This fragment assumes an open `mvr`, a fresh `new_output_path`, and `resources` containing a local path and exact archive name for each retained resource. Avoid this route for lossless edits to an existing plot without a semantic fixture-by-fixture diff: pyMVR can reorder child nodes and inserts zero IDs for fixtures missing IDs. It also requires every retained resource to be supplied explicitly and its file-pack errors need checking. A valid ZIP alone does not establish equivalence.

The pyGDTF writer can serialize a modified profile and copy other original GDTF archive members:

```python
from pathlib import Path
import pygdtf

with pygdtf.FixtureType("/path/to/source.gdtf") as profile:
    # Apply only the specifically approved changes to profile here.
    writer = pygdtf.FixtureTypeWriter(profile)
    writer.write_gdtf(Path("/path/to/new-revision.gdtf"))
```

It reserializes `description.xml`; check XML semantic differences, member inventory, GDTF identity/revision, exact mode names, and untouched resource bytes before embedding it into a new MVR. The writer cannot validate an interpretation of shutter or color-channel semantics against a physical fixture.

## Release gate for a revised archive

Compare original and output by ZIP member name and by scene node. Demand that every changed member and fixture falls in the user-approved allowlist. Confirm unique UUIDs, intended ID/address policy, exact mode/profile references, matrix and hierarchy preservation, all non-target member bytes, and `testzip()` for the MVR and embedded GDTFs. For changed GDTFs compare `description.xml` and every retained resource. Keep the source intact and report what only a grandMA3 import/3D test can verify.
