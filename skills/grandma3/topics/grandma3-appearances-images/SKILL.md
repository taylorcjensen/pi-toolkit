---
name: grandma3-appearances-images
description: Prepare transparent MA artwork, import Image Pool media, create or assign Appearances, distinguish foreground tint from background fill, and revise linked artwork without breaking consumers. Not fixture color or cue programming.
disable-model-invocation: true
---

# Images and Appearances

Use this for artwork on the desk. Load the [base skill](../../SKILL.md) if it is not already in context. A **library file** is available to import; an **Image Pool object** holds or references media; an **Appearance** combines that media with tint, fit and background; an **assignment** puts the look on a particular object. Deliver the layer requested. “Put it in the import folder” needs no show connection. “Make an Appearance on MA” does not end at a PNG on disk, or authorize assigning it to a cue.

## Prepare the artwork

- For a fixture photo, match the actual model, not a mode suffix, generic patch label or first search thumbnail. Disclose a representative model; use a recognizable pictogram for a generic type rather than asserting a hardware identity. Retain the source and applicable license with the master.
- Design icons at pool-button size. Favor a distinct silhouette over small details; for a family, keep scale and line weight consistent while making the members distinguishable. For a combined icon, use identifying features of both subjects in one composition. A mockup is a design proof, not an edited MA layout.
- Keep the editable SVG or original photo in project artifacts. For alpha, deliver a **transparent PNG**. The [2.5 format list](https://help.malighting.com/grandMA3/2.5/HTML/file_formats.html) lists JPG and PNG for images, not SVG. Check that the file decodes; a `.png` download has returned HTML. For a cutout, look at its edges and enclosed openings on a contrasting background at intended size. Non-opaque file metadata won't reveal white inside a yoke or a dark halo. Don't erase white lens highlights to remove the matte. A revised preview isn't a fix until the actual delivery file is updated.
- For local MA import, the [Images](https://help.malighting.com/grandMA3/2.5/HTML/images.html) library on this Mac is `~/MALightingTechnology/gma3_library/media/images/`, not Desktop or a ZIP. Avoid overwriting an unrelated asset. Custom Images, Symbols and Gobos are distinct media pools; the Shapes pool holds phaser recipes, not artwork.

## Create and assign a new Appearance

Use the version-matched Terminal and actual target drive, pool and objects. In 2.5, `Image 3.<slot>` addresses the custom Images pool. For a new object, identify a genuinely free destination; an empty filtered range with no result rows is not enough. After a show reload, recheck what's missing: intact library files may be reused even though show objects and assignments are gone.

1. **Import the image.** The [2.5 reference-object option](https://help.malighting.com/grandMA3/2.5/HTML/ok_createrefernceobject.html) documents direct image import with automatic Appearance creation. Use that effect only if wanted. A headless alternative when the raw-name import fails is to inspect the [native library listing](https://help.malighting.com/grandMA3/2.5/HTML/keyword_list.html) and use the exact indexed filename. On macOS onPC 2.5.1.0 and 2.5.1.1, a listed `.png.xml` descriptor with `UserImage FileName` pointing to its sibling PNG worked where a raw PNG name did not. Do not guess how MA normalized the name. A descriptor contains a reference, not necessarily the pixels. The 2.5 manual describes `UpdateContent` for creating descriptors; one 2.5.1.0 Images-context attempt returned `Not implemented`. That was not a successful rescan.
2. **Make the Appearance.** [Assigning media to an empty Appearance](https://help.malighting.com/grandMA3/2.5/HTML/appear_create.html) creates it. Label it for the operator. Choose **Bar** to show the entire image without distortion, **Crop** for full coverage at the cost of edges. Direct Image-to-Group assignment can open an Appearance picker; separate image creation and Appearance assignment when you need an explicit result.
3. **Assign only the requested consumers.** For “appropriate groups without one,” inspect existing assignments and **stored group membership** without selecting the group. Map actual member fixture types to the artwork; preserve existing looks and skip mixed, unidentified or unresolved groups. A group and a sequence with similar names are not interchangeable. Resolve each target in its own pool. A sequence icon labels the sequence; it doesn't change timing or playback.

Observed 2.5.1.x forms for the **new-object** path (placeholders, not a batch; omit the last step unless assignment is requested):

```text
List Image Library If Drive <drive>
Import Image Library "<exact descriptor filename>" At Image 3.<free-image> If Drive <drive> /NC
Assign Image 3.<image> At Appearance <free-appearance> /NC
Assign Appearance <appearance> At Group <verified-group> /NC
```

## Choose the layer to change

| Request | Change | Preserve |
|---|---|---|
| Fill the whole tile behind an icon | Native **background** color and opacity (`BackRGBA` / `BackAlpha` observed on 2.5.1.1); use transparent foreground art. A baked rectangle only fills its image bounds. | Image aspect, image link and tint |
| Mute or recolor the mark | **Image** tint (`ImageRGBA`); for image opacity alone, `ImageAlpha`. White areas take tint; black areas don't turn light. | Existing alpha on an RGB-only change; background and source pixels |
| Provide two requested looks for one logo | Use one tintable base image with its alpha intact and distinct Appearances. A white base with different tints can serve both looks. | Existing Appearance identity and intended consumers; no duplicate PNG per tint |

Use explicit properties from the target's native property dump; a listing's `Color` column is not sufficient to identify the background. Changing a shared Appearance affects its users. Default appearance backgrounds and white icon/logo artwork to muted light gray (`#D6D6D6`), not pure white. Preserve opacity, already-muted elements, deliberate high-contrast whites, colored artwork and neutral white image tints. This preference concerns interface appearances, not fixture/cue colors. A more saturated background isn't necessarily more legible: inspect the actual mark against the requested fill, especially if the operator reports poor contrast. Stored RGBA is not a visual verdict.

## Revise a linked background without replacing its identity

Follow [Artwork is not patching](../../layouts/references/live-layouts.md#artwork-is-not-patching). Trace the layout's **Canvas Appearance** (the pool appearance can supply it when no dedicated canvas appearance is set), then its image. The pool button and individual layout elements are different targets. Use the current fixture rectangles as input to artwork revisions; don't move controls to fit labels.

Replace the artwork **in the existing Image Pool object**, preserving its identity and the Appearance/layout links. Before replacing the disk source, distinguish an archive-backed Image (**Installed** enabled) from an embedded one. The [Images manual](https://help.malighting.com/grandMA3/2.5/HTML/images.html) says Installed updates from the import archive: overwriting that source can affect the show, so keep unapproved artwork outside its bound path and resolve shared consumers first. Conversely, copying a PNG alone does not prove that an embedded image changed. The manual does not establish refresh timing or a GUID-preserving overwrite for arbitrary populated slots. Keep rollback artwork in artifacts, not duplicate live slots. **Same slot ≠ same object**: before/after dependency exports in one 2.5.1.1 revision showed that reimporting to the same number retained the Appearance and links but changed the UserImage GUID. A separate layout rollout copied the Appearance and repointed the canvas; it kept fixture geometry, not pool identity. Neither is an in-place procedure. If you cannot establish a target-version operation that preserves identity, stop at the prepared artwork and state the gap.

For an explicitly requested migration or removal, inspect the **image's** native referencing objects, not just the Appearance. In one 2.5.1.1 migration, changing the Appearance's image left two fixture types directly referencing the old Image until reassigned. Do not delete a pool image on the strength of a changed Appearance link. Deleting from the pool is distinct from deleting a library file; neither is implicit cleanup.

## Diagnose a missing image

Check only the layer in doubt. The following are for a discrepancy, a portable export, or an identity-sensitive revision.

- **File exists, import cannot find it:** compare the drive, actual library listing, descriptor filename, and referenced PNG. MA resolves paths on the station, not necessarily as host-absolute paths. Following an error, a previously free slot has contained a blank `UserImage`; neither retry blindly nor assume an occupied slot is yours.
- **Appearance has a name and link but seems blank:** inspect the linked image, stream/file size and the Appearance's image and background alpha. In one 2.5.1.1 subfolder import MA accepted the descriptor, but the image listed `0B`, `InStream No`, and its dependency export had no pixels. Conversely, `0×0` dimensions appeared on populated streamed images. Neither a single flag nor a thumbnail name settles payload integrity.
- **Need the actual pixels or a self-contained export:** locate the native Image export and accompanying PNG, or export the Appearance **with dependencies** and decode its UserImage payload. Compare the full image with the intended asset when exact identity matters. A historical `FileContent` getter returned only the eight-byte PNG signature. XML parsing, signatures or a size alone are not a usable backup. On 2.5.1.1 embedded XML recovered newly allocated blank images; this does not establish an overwrite method for a populated background. For a flash drive, resolve the actual MA drive and inspect the delivered file, not a local staging copy. A portable artifact is not proof of reimport or rendering.

## Video is not a Bitmap preview

A video Appearance plays the **source**; the Selection Grid canvas describes mapping geometry; a Bitmap transforms media and maps it to fixture attributes. Putting the source on a layout does **not** show the Bitmap's current zoom, pan or mapped result. No working dynamic overlay was established in the reviewed case. Don't change output to test an artwork question. For a pixel-map demo, broad moving regions of distinct color read better than fine detail or identifiable subjects on sparse fixtures. The 2.5 formats topic lists VP8/VP9 WebM; local file probes or stills don't establish MA playback or a seamless loop.

[Evidence, manual topics and limits](references/evidence.md)
