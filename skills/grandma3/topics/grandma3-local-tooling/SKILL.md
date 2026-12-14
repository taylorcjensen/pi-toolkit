---
name: grandma3-local-tooling
description: Prepare and stage grandMA3 media or plugin files, locate the right onPC library, and preserve show assets in archives or source control. For MVR/GDTF edits use mvr; for an active show import or assignment use the target object's guide.
disable-model-invocation: true
---

# Local tooling and show assets

Use this for work on **files**. Load the [base skill](../../SKILL.md) if it is not already in context. “Put it in my library” can end at a file; “assign it to these sequences” cannot.

## Find the destination before moving the file

Start with the selected drive and the asset type, not a home-wide search or the newest installed application. In the [2.5 folder structure](https://help.malighting.com/grandMA3/2.5/HTML/fm_folder_structure.html), the internal macOS data root is `~/MALightingTechnology/`; a USB drive uses `grandMA3/` at its root. **`gma3_library/` is shared across version roots on this Mac**; `gma3_x.y.z/shared/shows/` is for that version's internal shows, not its reusable media library. Do not rearrange application/runtime files in the version tree.

| Deliverable | Inside the selected drive's `gma3_library/` |
|---|---|
| Video or image for import | `media/videos/` or `media/images/` |
| Plugin for import | `datapools/plugins/`; on Taylor's Mac, XML and required Lua companions go directly in that directory, not in a plugin subfolder. This is a local convention. |
| MVR for import | `mvr/`. Moving one selected archive there does not require rewriting it or importing its patch. |

Resolve only the requested source when several files match. Check for an existing file or link of the same name before replacing it: it may belong to source control or feed an existing object. A directory listing or an XML sidecar is not a pool inventory. If an external drive is missing, distinguish volumes the OS mounts from drives MA offers in **Backup**. Identify the station, version and volume actually selected; one report about a partition disappearing did not establish a partition-order rule or justify repartitioning a show drive.

## Prepare video for its actual use

- Choose the stream, not just the extension. The [2.5 format table](https://help.malighting.com/grandMA3/2.5/HTML/file_formats.html) lists **VP8 and VP9 in WebM**. Prefer VP8 when decode load matters (e.g. simultaneous videos); VP9 when video memory is the constraint. Other containers appearing in an import picker is not a promise that their contents decode.
- Size to the canvas and pool budget; preserve intended aspect and timing. The archived [Videos](https://help.malighting.com/grandMA3/2.5/HTML/videos.html) and [Bitmap](https://help.malighting.com/grandMA3/2.5/HTML/bitmap.html) bodies are labeled **2.4** under the 2.5 branch. They recommend no more than 1920 × 1080 and warn about high-resolution preview overload. For **Bitmap** they recommend 30 Hz and say not to exceed 60 Hz; that is not a global frame-rate requirement for every video. Videos gives **100 MB for the entire Videos Pool** and **300 MB for all media pools combined**, not per file. Check the target release before relying on those figures.
- For a sparse pixel-map demo, judge the clip at the scale of the fixture grid. Taylor rejected technically valid footage with detailed people or characters and wanted large, distinct moving regions of color. That correction applies to this kind of demo, not to all source video. Check each clip's license for the intended use; keep its source and license with the project.
- Probe the input first. Encode to a new output, refuse overwrite, and keep the original. For silent Bitmap content, select the intended video stream; do not discard required audio or alpha from a different deliverable. In a batch reading names from standard input use ffmpeg's `-nostdin` so it cannot consume the next record. Inspect the **final** encode, after any trim, for codec, dimensions, frame rate, duration and size. For example:

  ```sh
  ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,width,height,pix_fmt,r_frame_rate:format=duration,size -of default=noprint_wrappers=1 "$output"
  ```

- Report what passed: **encoded and probed** is not **played in MA**. If seamless motion matters, watch the end-to-start join in the final clip; stills, a reverse filter or a duration check cannot establish that. For a requested MA import, the Videos topic distinguishes selecting the drive/file, previewing it and importing it; playback requires the third-party software agreement. Don't change settings or launch MA to certify a conversion-only job.

## Distinguish the file from the show object

**Video:** `Installed` on an imported Video links it to updates from the archive file of the same name. It is not a success indicator. Overwriting that file can therefore affect consumers; choose a new name for genuinely new material. For an existing **layout background revision**, follow the [layout guide](../../layouts/README.md#choose-the-job): replace the existing asset **in place**, preserve Image Pool identity and Appearance/layout links, resolve shared consumers first, and keep rollback artwork in artifacts rather than duplicate pool objects.

**Image:** An allocated slot, a slot with a payload, and an Appearance referencing it are different results. In one 2.5.1.1 case a failed addressed import left a 0-byte image. A later native read showed a populated image and links, but not how it rendered. If an import fails this way, inspect the specific destination before retrying or claiming nothing changed. Do not reproduce the failure as an allocation trick.

**Plugin:** Deliver an importable **XML** and every companion it references. A standalone `.lua` is source, not the plugin import bundle. A local syntax check does not prove that a particular show loaded those bytes. When an edited plugin still reports the old error, compare the in-show component's source, version and actual diagnostic with the release you staged before changing executor assignments or rewriting code. An embedded component isn't refreshed by editing the library file. Use the [plugin packaging guide](../../plugins/references/authoring-guide.md#source-installation-and-packaging) for external vs embedded components. If the offline `plugins` article ends after the Lua introduction, read the stored source HTML: the **Import a Plugin** and **Export a Plugin** sections are present there but missing from the extracted text. Don't import or run the plugin as a side effect of delivering its files.

**Show with media:** On the working source station, [Export Media on Show Save](https://help.malighting.com/grandMA3/2.5/HTML/shf_organize.html) exports used media, including `Installed` media, to the selected drive's library. For a portable handoff, request a separately named save on clean transfer media and the **whole `grandMA3/` folder**, not just the `.show` or an entire workstation archive. Export alongside is not “embed everything.” A meaningful portability check uses a compatible station without the sender's library, when authorized. This handoff does not repair a show that already fails to load at the source.

## Preserve the maintained copy

- Resolve the **individual path** before editing. A real library directory can contain links to authored XML/Lua beside ordinary vendor files, caches and untracked exports. Keep one maintained source for each file; do not initialize a repo around the whole installed plugin directory or assume every plugin there belongs to the same project. Publishing a plugin is a separate decision from preserving it privately.
- Follow the local grandMA3 package policy for exact selections and deployment/rollback. The selected show directories are linked **as directories** so new saves land in the package. Mixed library directories, including selected nested video folders, stay **real**, with only the chosen files linked. New exports there do not automatically become tracked. A file replaced by an MA export may no longer be a link: preserve both versions and compare before restowing. Neither blanket folding nor blanket `--no-folding` implements both layouts. For an authorized migration, stop MA/MATools first, preserve conflicts and follow the package's bootstrap and simulation instructions; never adopt the whole MA root.
- Keep vendor/licensed plugins, runtime data, keys, certificates and credentials out of the managed selection. Check rights before sharing media, profiles or private shows. Keep project masters, licenses, checksummed rollback files and a map of original paths in project artifacts. An ignored local revision or a same-disk rollback is not protected by cloning the repo.
- **An LFS pointer is not the show.** For archive/recovery work, match the actual file's SHA-256 and size to the pointer and verify the retained payload. A Git bundle alone does not contain those LFS bytes. Distinguish “present locally” from “retrievable elsewhere”; preserve newer or ignored saves separately. Do not infer a successful show load from a byte match, or permission to rewrite history, remove revisions or push from a request to back up files.

## MVR and adjacent tools

Use the [MVR skill](../../../mvr/SKILL.md) for archive changes or its Python environment. Keep the original; make a named variant with a stated difference. Parsing a scene and an embedded GDTF does not prove lossless writing, correct type mapping on import or physical fixture behavior. In particular, adding purpose metadata to an MVR is not a safe way to rename fixtures in an already remapped show. For a label-only request, keep the patch intact and route the live task through the parent skill.

For environment compatibility, distinguish **declared Python support**, **installed wheel versions** and **successful real-file parsing**. Use the MVR skill's stable interpreter path and reviewed wheel procedure, not the host `python` or a new CLI. For a migration, compare the same archive and embedded profile in a side-by-side environment before switching; retain the previous environment. Importing code from a checkout is execution, not a static check or a workaround for package screening. A prior exception does not authorize a new install.

[Evidence and case decisions](references/evidence.md)
