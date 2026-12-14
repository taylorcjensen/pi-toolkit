# Temporary programmer staging

Use this procedure when an authorized edit requires temporary programmer values. Load the [base skill](../SKILL.md) if it is not already in context. Direct preset cleanup and routine fixture levels need no staging.

## Temporary programmer staging

The local Terminal has previously used `Admin`/`Default`, separate from Taylor's `Dock`/`Programmer`. Check the current context; historical use is not proof the programmer is free. Different usernames sharing one profile do not isolate their programmer. Do not switch Dock's login or use session-shared Preview as a substitute.

1. Arrange one writer for the intended **profile**. Read its starting **Blind** state in the [Status Center](https://help.malighting.com/grandMA3/2.5/HTML/statuses.html). In a Fixture Sheet covering the whole programmer, including subfixtures, check selection and both [active and deactivated value indicators](https://help.malighting.com/grandMA3/2.5/HTML/qsg_control_fixtures.html). An empty filtered sheet, clear selection, small memory footprint or unavailable getter is not proof of an empty [programmer](https://help.malighting.com/grandMA3/2.5/HTML/operate_programmer.html). [IfProgrammer](https://help.malighting.com/grandMA3/2.5/HTML/keyword_ifprogrammer.html) changes selection and checks dimmers only. If headless, have the operator confirm that same programmer's state unless verified non-invasive checks are available. Do not stage if its mode or emptiness is unknown, or it is in use.
2. If Blind started off, send `Blind On` and confirm it is active before introducing values. If it started on, leave it on. Stage only the intended values and store only to the authorized target. Blind suppresses programmer output, not shared show-data changes.
3. Clean up only your temporary work. [ClearAll](https://help.malighting.com/grandMA3/2.5/HTML/keyword_clear_all.html) discards the whole programmer and selection: use it only in the verified initially empty, still isolated programmer when it contains only this job's work, or with explicit authorization to discard the current contents. Confirm cleanup before restoring the starting state. Send `Blind Off` only if this job turned Blind on and the programmer is again confirmed empty.
4. If context changes or cleanup/ownership is uncertain, **do not disable Blind**. Report the last confirmed mode and any values that may remain. Leaving Blind with programmer values makes them live. For another writer or a changed selection, use [shared-programmer handling](../topics/grandma3-safe-operations/SKILL.md#protect-work-already-in-the-programmer).

## Preset content removal

Use [Preset content](../topics/grandma3-preset-content/SKILL.md#moving-naming-or-deleting-pool-objects) for scoped cleanup and its partial-failure behavior.

## Track Sheet edits: check both scope controls

The calculator scopes, layers and Cue Only choices are in [Cue data](../topics/grandma3-cue-data/SKILL.md#remove-release-or-replace).

## Selection macros: navigation is not a fresh enumeration

Use [Selection and grids](../topics/grandma3-selection-grid/SKILL.md#choose-the-hierarchy-before-the-range) for navigation history and fresh branch selection, and [authoring safeguards](../plugins/references/authoring-guide.md#selection-and-hierarchy-code) for bounded generated commands.

## Custom executor commands: inspect the command MA will actually run

Use [Playback and executors](../topics/grandma3-playback-executors/SKILL.md#configure-a-key-without-changing-its-neighbors) for trigger-specific custom command composition.
