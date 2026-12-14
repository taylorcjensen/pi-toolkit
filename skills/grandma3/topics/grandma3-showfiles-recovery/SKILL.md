---
name: grandma3-showfiles-recovery
description: Locate, preserve, hand off or recover grandMA3 shows; distinguish native backups from SaveShowPRO delivery, portable media from embedding, and PSR from individual object transfer. Not station failover or plugin installation.
disable-model-invocation: true
---

# Show files, exports and recovery

Use this for a file on disk, a missing backup, a failed load, or moving part of a show. Load the [base skill](../../SKILL.md) if it is not already in context. Match both the station and source-file versions for recovery or transfer.

## Find the right file before changing anything

Identify the station, drive, file category and revision. In **Backup → Load**, **Show History** for the selected file includes the version in which it was saved. A directory name identifies a storage location, not the running build. On macOS the default is `~/MALightingTechnology/gma3_x.y.z/shared/shows/`; the adjacent `backups/` holds native backups. On USB the paths are `grandMA3/shared/shows/` and `grandMA3/shared/backups/`. Smaller object exports normally go to the selected drive’s `gma3_library`, not the show folder. Check the actual path rather than assuming Documents, a synced folder or the newest installed version. A matching hash proves you have the same bytes, not a readable show.

- **Save or upgrade:** keep the older-version original. Saving in a newer version moves the format forward; use a new, unused name if the old version must still open it. Saving to an external drive also saves internally. Do not add a save to a power operation, or interpret stored pool data as proof of a disk save.
- **Load a revision:** in **Backup → Load**, select the drive and toggle **Shows** to **Backup Shows** for native saved revisions. Select by show and timestamp (backup filenames use UTC). In Load, checked segments come **from the file**; unchecked segments keep their current settings. Loading show data need not replace the station’s DMX protocols or output configuration. Stop at an unresolved unsaved-changes choice; do not silently save or discard.
- **Start over selectively:** **New Show** has the *opposite* checkbox meaning: checked segments are **omitted from the new show**. Clear Show Data includes patch, pools, users and profiles. This is not a per-object keep list; CleanUp targets unused objects, not everything except the programmer’s favorites. At least one segment must be checked to enable the final New Show action. That requirement does not explain a gray entry tile on the main Backup screen. Identify which control is gray; check the actual folder and user rights rather than inferring a cause from a login name or switching users.
- **Delete an old file:** under **Backup**, select the correct drive, **Delete**, the exact file, then the bottom-right **Delete**. This deletes a file, not an object inside the current show. “Old” alone does not identify a safe batch to purge.

## Hand off the show and its media

For imported media that supports **Installed**, distinguish *where the asset lives* from *what the save exports*. With Installed off the imported asset is in the show; with it on the show relies on an external resource. **Export Media on Show Save** additionally writes used media to the save drive’s `gma3_library`. It does not convert all references into embedded bytes. A `.show` alone is sufficient for the embedded assets, not proof that every resource this show needs is embedded.

Ask the programmer on the working station to use a dedicated transfer drive, enable **Export Media on Show Save** in Backup and save under a new name there. Deliver the USB’s **whole `grandMA3/` folder**, preserving `shared/shows` and `gma3_library` in place; zipping that folder is just transport. Don’t bundle an existing drive full of other shows, network keys or unrelated exports. If portability matters, have the recipient or an authorized isolated station open the **delivered copy** without relying on the sender’s library and check the affected media. This tests the handoff, not a repair of a file that already fails to load.

## Diagnose a missing SaveShowPRO backup

**Internal → Backup Shows is native MA.** A plugin-triggered save can generate a native backup without delivering a file to the companion. Match the same save cycle across three places:

1. On the sender, distinguish a *scheduled* event from a show save and a new native backup.
2. Identify the destination actually selected by the plugin and the companion’s configured directory. A listening service or host-local connection does not prove the console reached it.
3. Look for the matching new file or transfer record **at that destination**. Compare timestamps with time zones accounted for. If the folder is stale, report the last observed delivery evidence and the missing link. An address on a different interface is a lead, not a diagnosis.

This distinction mattered on onPC 2.5.1.0 with SaveShowPRO 1.2.1.1: the schedule advanced and newer native backups existed, but the inspected companion folder had only older files. No sender-selected endpoint, transfer error or successful fix was established. Do not force a save to test a log-only request.

## When a show appears loaded but its content is missing

Preserve the exact source, any usable older revisions and current unsaved work. For a **disputed** load, read the matching System Monitor chronology through completion; compare an expected fixture or programmed object in the intended DataPool, not just the title or a pool’s slot count. In a 2.5.1.0 incident the database worker reported `malformed stream data` and `Could not load file` *before* `Show loaded` and `OK: LoadShow`. Supplying a candidate missing gobo image removed one warning, not the load error. The operator reported the same symptom in 2.4.2.2; this was neither proof of a migration-only bug nor a diagnosis of a corrupt original.

Ask the sender to reopen **the exact file sent**, not merely look at their running show. If it opens, request a freshly named, portable save. If not, seek a genuinely earlier native backup or archived revision, not another identical copy. Never save the empty/partial result over the donor. If recovery still fails, retain the original, versions and error excerpt for private support escalation with permission. PSR requires a readable, suitable source; it is not a binary repair tool. If newer work must survive, see [scoped programming recovery](../../references/console-diagnostics.md#fixture-type-changes-can-be-programming-migrations) rather than rolling the entire current show back.

## Move selected data, not an entire show

**One portable object or profile:** use **Show Creator → Export / Import**. On export select the object type, source objects, destination drive and filename; on import select the source drive/file and an intentional destination slot and DataPool where applicable. Review **Include Dependencies** on both sides. A reference being included is not proof of a correct destination assignment. For views, transfer **UserProfiles** for the saved views/preferences; the **User** holds the login, Profile and login-time Screen Config assignments. Import the account only if wanted. For a missing Fixture Sheet mask, check its actual Filter/World or dynamic assignment and toolbar in the recalled view. Don’t promise an exact clone from a User-only transfer.

**DMX curve:** use the source and destination **Patch → DMX Curves** Export/Import controls. Importing the curve into the chosen list position and accepting the intended Patch changes is distinct from assigning it to a channel or to an attribute for *every fixture of a type*. Don’t apply it just because a transfer was requested. Plugin bundles have [their own packaging rules](../../plugins/references/authoring-guide.md#source-installation-and-packaging).

**Fixture-linked programming from another show:** use **Partial Show Read (PSR)** only after protecting the destination under a separate name and resolving the effect on the programmer. The archived [PSR topic](https://help.malighting.com/grandMA3/2.5/HTML/sc_psr.html) (body labeled 2.4) requires a donor saved in the same software version and a standalone or Idle master station. **Entering Import clears the programmer; PSR cannot be oopsed.** Don’t change station role to make it possible.

- In **Prepare**, compare the left donor patch with the right local patch. Review fixture matches/conflicts, which fixtures and properties the result keeps, and the Patch Summary before proceeding. The Fixture Type filter shows *one type*, not all rows sorted by type. The historical evidence did not settle whether such sorting is available.
- In **Import**, select objects in the tree, inspect the purple reference marks and target Import Index. `<Auto>` merges a matching object; it does not promise a new slot. Selection is of objects, not a documented selective-only preset-value switch. The **PSR keyword** selects fixtures with PSR IDs in the programmer; it does not perform an import. System-locked objects cannot be imported. The archived workflow warns that phaser recipes lose referenced shape links and fixture-to-custom-Appearance links aren’t preserved.

**Oops is not a backup.** It can undo the last recorded action or a contiguous set ending there, not an arbitrary older event in isolation. Patch changes and loading a show clear the history. Deleting a fixture row and accepting the Patch changes loses that fixture’s programming and cannot be oopsed. Opening the Oops menu is distinct from undoing; its documentation does not settle which display remembers the window.

[Manual topics, historical evidence and decision ledger](references/evidence.md)
