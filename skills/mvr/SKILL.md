---
name: mvr
description: Inspect, troubleshoot, and cautiously edit MVR (My Virtual Rig) show/plot archives and embedded GDTF fixture profiles using pyMVR and pyGDTF. Use whenever the user mentions an .mvr or .gdtf file, MVR import/export, fixture profiles or modes inside an MVR, DMX patch/addresses in an MVR, scene positions, or grandMA3 fixture-type problems tied to an MVR. For hardware DMX behavior, also consult the production-reference skill and the manufacturer's DMX map.
compatibility: Libraries require Python 3.8+; tested on Homebrew Python 3.14. Isolated venv at ~/.dotfiles/tools/mvr/venv; reviewed wheel hashes in requirements.txt.
---

# MVR and GDTF

An `.mvr` is a ZIP containing `GeneralSceneDescription.xml` plus referenced resources such as `.gdtf` fixture types and geometry. A `.gdtf` is itself a ZIP with `description.xml` and potentially models, thumbnails, and other resources. Changing the MVR's `GDTFSpec` reference, changing an embedded GDTF, and setting a grandMA3 show default are different operations. Establish which one the user wants.

Read [Python API recipes](references/python-api.md) for runnable pyMVR/pyGDTF examples, the round-trip hazards, and validation checks. Source documentation: [pyMVR](https://github.com/open-stage/python-mvr), [pyGDTF](https://github.com/open-stage/python-gdtf), and the [MVR specification](https://github.com/mvrdevelopment/spec/blob/main/mvr-spec.md). Check these when an API or format rule is uncertain.

## Environment

Use `~/.dotfiles/tools/mvr/venv/bin/python` for the recipes. On this Mac the path selects a tested Homebrew Python 3.14 environment, not Apple’s Command Line Tools Python. When migrating an existing installation, build alongside it and read a real MVR and its embedded GDTF before switching the path.

For a **new installation**, set `wheelhouse` to the local directory containing the reviewed pyMVR and pyGDTF wheels. The hashes in `requirements.txt` apply to those wheels, not source builds:

```bash
(
  set -eu
  : "${wheelhouse:?Set wheelhouse to the local reviewed wheel directory}"
  venv="$HOME/.dotfiles/tools/mvr/venv"
  test ! -e "$venv"; test ! -L "$venv"
  "$(brew --prefix python@3.14)/bin/python3.14" -m venv "$venv"
  "$venv/bin/python" -m pip install --no-index --find-links "$wheelhouse" --no-deps \
    --only-binary=:all: --require-hashes -r "$HOME/.pi/agent/skills/mvr/requirements.txt"
  "$venv/bin/python" -IB -c 'import pymvr, pygdtf; from importlib.metadata import version; print(version("pymvr"), version("pygdtf"))'
)
```

Check the new venv’s own pip with `/update-env`; a fresh venv can inherit an older installer. Keep package screening enabled. If it blocks a reviewed wheel, stop for authorization specific to that installation and digest. The November migration was a one-time exception, not a standing allowance. Do not substitute the generic `mvr` package.

## Start read-only

1. Keep the original archive untouched; record its path and SHA-256. Confirm the intended output location and whether this is a disposable test or a production plot.
2. Check `ZipFile.testzip()`, `GeneralSceneDescription.xml`, and the exact ZIP member names. Parse the scene and count all nested `Fixture` nodes, not just direct layer children. Inventory UUID, `FixtureID`, `FixtureIDNumeric`, `Matrix`, `Color`, `GDTFSpec`, `GDTFMode`, and every `Addresses/Address` including DMX break. Note un-ID'd, unaddressed, multipatch, and unknown elements rather than discarding them. Explicit black MVR `Color` is not a harmless placeholder: grandMA3 may import it as a black patch `GelColor` and suppress an otherwise working beam.
3. Inspect each referenced embedded GDTF using pyGDTF. Match the `GDTFMode` to a mode in that exact profile; check channel footprint and any proposed default against the manufacturer's DMX chart and the target MA3 version. pyGDTF describes profiles; it cannot prove a grandMA3 3D beam will render.
4. For an MA3 import, distinguish the MVR's absolute DMX address from the console's `universe.address` display. Do not treat FixtureID as a universe number: IDs can exceed MA3's universe range. Matrix values are 4×3 transforms in millimeters; preserve orientation and hierarchy unless the user explicitly requests a move.

## Make changes only with a diff contract

- Name a new output file; never overwrite the source. State exactly which fixture IDs/UUIDs, XML nodes, ZIP members, or GDTF revisions may change. Require expected match counts. Preserve unaddressed fixtures without IDs when that is the requested import behavior.
- Prefer targeted edits of the original ZIP member bytes for surgical changes to an existing show plot. pyMVR and pyGDTF are excellent inspection/modeling aids, but **neither writer is a proven lossless round-trip for arbitrary production archives**. pyMVR's writer requires explicitly supplying every non-scene resource, may reserialize/reorder XML, and supplies `FixtureID=0`/`FixtureIDNumeric=0` for missing IDs. pyGDTF's writer retains other original members but reserializes `description.xml`. Test the exact output, not merely whether a writer returns successfully.
- When replacing an embedded GDTF, ensure the `GDTFSpec` filename resolves to the member actually packed and the selected `GDTFMode` exists. Do not silently rename a manufacturer's original type as if unchanged; follow the MVR spec's revision requirement for modified GDTFs.
- Prefer an MA3 show-level default or preset for programming preferences. Use a test-only GDTF for diagnostic defaults; change fixture semantics only when the manufacturer map and the model support it. An open shutter/default white can make a diagnostic work while hiding a separate show-level problem.
- Validate the source hash unchanged, output ZIP integrity, all embedded GDTF ZIPs, reference resolution, fixture count, UUID/ID/matrix invariants, patch breaks/footprints, and a semantic before/after diff limited to the declared changes. Compare the MVR `Color` distribution with the successful test archive; preserve intentional gels but flag explicit black on emitting fixtures and any unexpected outlier colors before import. Then import the new file into a disposable MA3 show and check live patch `GELCOLOR` and 3D output. Do not call XML validity a successful MA3 test. For live MA3 checks, use the `grandma3` skill; the incident is recorded in `~/Code/notes/tiddlers/grandMA3 MVR Black Gel Color Import Trap.tid`.

For the Music for 18 Light plot, a prior session observed 397 fixture nodes, 386 numeric IDs, and 11 fixtures without IDs/addresses. Those figures are **a sample baseline, not an MVR rule**; re-inventory the actual input before every change. Its experimental fixture profiles and address variants are not authoritative originals.
