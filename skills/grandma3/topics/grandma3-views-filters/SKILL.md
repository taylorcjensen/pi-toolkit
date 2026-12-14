---
name: grandma3-views-filters
description: Resolve whose Views and screen setup are affected, trace sheet masks and Filter references, distinguish display from Store or Update scope, and transfer a workspace between shows. Not fixture-type profiles or network filters.
disable-model-invocation: true
---

# Views, profiles, sheet masks and Store filters

Use this when the question is **whose workspace**, **what this sheet shows**, or **which values an operation will write**. Load the [base skill](../../SKILL.md) if it is not already in context.

## Find the owner of the workspace

| What should differ? | Where to look |
|---|---|
| Login, rights, workspace recalled at login | **User**. In **Menu → Settings → User Configuration**, inspect that User’s **Profile**, **Screen Config** and, if relevant, **Rights**. A name is not a rights level. |
| Saved View pool, programmer, operating preferences | **User Profile**. Separate profiles give separate saved Views and programmers. A second DataPool is not a second View pool. Separate programmers still work in a shared show. |
| Visible windows, size of the user-defined areas, which objects the View Buttons call | **Screen Configuration**. Each profile owns its configurations; each User selects one. For a main and backup station that should share the programmer but show different windows/buttons, the manual’s example uses two Users, the **same profile**, and **different Screen Configs**. This does not isolate the programmer. |
| Whether a View Bar is shown, top/right position, number of rows or columns | **Configure Display on the intended display**; check the display number in the pop-up. Button assignments and bar geometry are different. Changing the login’s Screen Config is not a documented way to set per-user bar size on one shared device. |

Check the Terminal’s actual user/profile against the operator’s—not the selection, window title alone, or last session’s login. Inspect another profile’s stored settings without switching into its programmer. For temporary work, see [programmer isolation](../../references/console-operations.md#temporary-programmer-staging). Do not try to repurpose a position-locked built-in User: a reported Admin rename failed; **PL** is a software-structure lock, not something to unlock.

If behavior follows a profile, compare the *specific* settings implicated by the operator’s observation. In a historical physical **Full**-key case, two profiles had matching At Filters and Full shortcut settings despite different reported behavior; the cause was not found. Likewise, a Highlight Status Center entry with **Source = All** configures *what to display*, not who has Highlight active. On that setting, `ext` indicates activity only in another profile; `my+ext` means both here and elsewhere. Neither names that other profile or proves a command affected all profiles.

## Follow a View Button to the stored windows

A View stores a window arrangement for one or more logical screens. A button is an assignment at a particular **screen and button position**; it need not point to a View at all. Pressing it executes the assigned object’s default action. Inspect instead:

1. Identify the station/show, profile, User’s Screen Config, and the logical screen/button in question. Follow the button’s **assigned object**, not its label. Compare the actual View’s pool identity, stored screen set and window rows (`ViewWidget` in the View Editor). In a historical 2.5.1.0 show, several Views were named “3D”; one contained plugin, macro and command-line windows. A log showing a screen clear did not establish who changed a stored View, or when. Do not overwrite, relabel or restore from a backup on that evidence.
2. If the right windows land on the wrong screen, check **how the View was recalled**. For a single-screen View, the button’s screen, the tapped pool’s screen, or command-line focus can matter; the CLI can specify a destination. Multi-screen Views recall on their stored screens. When storing, the last touched screen is the default selection in Store View Options—not necessarily all screens the operator means to capture.
3. If a View move appears to do nothing, inspect the requested **source slots in the intended profile** and the **destination occupancy**. An OK listing with no rows in the Terminal profile says nothing about another profile. Moving View pool objects is not rearranging View Buttons. An occupied pool destination can displace other objects: resolve that effect before moving anything.

For login automation, distinguish recalling an assigned Screen Config, application startup, and an event on *every* login. A historical display-property dump and a successfully stored toggle macro did **not** verify a working View Bar setter, visual result, or universal login hook.

## Decide what “selected” must limit

| Operator wants to… | Use | What it does **not** do |
|---|---|---|
| See only selected fixtures in a Fixture, Content or Track Sheet | **Selection Only** as that sheet’s active mask | Does not remove hidden programmer values or restrict what Store writes. |
| Store active values for just the selected fixtures | In temporary **Store Settings**: **Data Source → Programmer**, **Use Selection → Active For Selected** | **Active** alone includes active values outside the selection; **All For Selected** includes all attributes of those fixtures. Neither means “just the highlighted sheet cells.” |
| Store only certain attributes on those fixtures | Combine that fixture scope with a suitable **static attribute filter** for the Store action | A color filter assigned only as a sheet mask does not restrict the write. Distinguish the selected Filter from a called Filter used for the next applicable action. |
| Update only an intended cue/part | **Update → Sequence Mode → Selected** narrows the *offered destinations* to the selected sequence. Also choose **Original Content Only** vs **Add New Content** deliberately. | Not a selected-fixtures switch. Original content may be in an earlier cue; Store/Merge into a specific cue is not interchangeable with updating the source. |
| Edit only highlighted attribute cells in a Track Sheet | **Destination Attribute(s) → Selection**, **Apply to → Selected Part(s)** for that narrow edit; choose Cue Only/tracking separately | Starting on a Zoom cell did not protect Dimmer with **All Fixtures** selected. See [both calculator scopes](../../references/console-operations.md#track-sheet-edits-check-both-scope-controls). |

For Store, also check **Look**, the existing destination and tracking intent: with Look and Active For Selected, an actively zero dimmer can exclude that fixture’s other active attributes. Merge preserves unrelated existing data; Overwrite replaces it. Use temporary settings for a one-off, not **Save Preferences**. The 2.0 release notes describe a CLI selection override for Update, including `/ActiveForSelected`; the archived 2.5 Update keyword does not list it. Do not promise or rule out a working Update command from this discrepancy.

## Trace a mask or Filter to its consumer

- **Which sheet, which slot, enabled or merely assigned?** On the sheet, **MA → Mask Buttons** shows assignments. A slot may point to a fixed Filter/World, follow `<Selected>` or `<Called>`, or be empty. **Mask Toolbar** controls toolbar visibility (in a Sequence Sheet, enable Track Sheet mode to display it). An active toolbar button is yellow; toggling it off leaves the assignment intact. Check the actual sheet, not just a stored View or a default window preference. For an empty Parked mask, see [parked state versus mask](../../references/console-diagnostics.md#parked-state-versus-a-sheet-mask).
- **Which rules actually apply?** Dynamic rules such as `Selected()` or `Multi Step()` are for sheet masking. Static rules can filter storage or playback. Read the rule tree, **Invert**, **Apply to Fixtures** and **Apply to Attributes**. Rules within a ruleset are **AND**; separate rulesets are **OR**. `Used In Object` links to the *particular object*. Two fixture-only, single-rule sets pointing to two Worlds mean a union of those fixture scopes; don't assume that for arbitrary filters. A fixed Group of first pixels won’t update itself when fixtures are added. A Selection Only mask can follow a newly resolved selection, but is not a persistent “first pixel of every fixture” rule.
- **Rules or programming layers?** Absolute, Relative, Timing and Phaser are layer flags; **Phaser** is not the dynamic **Multi Step()** predicate. The Filter manual excludes programming layers from sheet masking and input/output filtering. Interpret the flags for the actual operation, not as a blanket “effects only” definition. For a sequence, an **input filter** limits what may be stored; an **output filter** limits what may play. Neither inventories pre-existing direct cue data. Compare actual cue-part records and patch ancestry when asked about coverage; see [Worlds and patch hierarchy](../../references/inspection.md#worlds-and-patch-hierarchy).
- **Where used?** On the intended station/DataPool, resolve the Filter and inspect its native `GetReferences()` results. Group by actual consumer class, owning profile/path and property: a sheet setting is not a cue Break, layout filter, or sequence input/output assignment. For sheet consumers, distinguish slot, selected slot, and disabled state. A saved enabled setting in a View is still not proof that View is on screen. Count **settings references**, not distinct views or active masks. An empty backlink table does not exclude manual calls or literal commands. Before moving “one operator’s visual filters,” exclude shared/nonvisual consumers, locks and occupied destinations; resolve station identity if local and remote disagree. A successful local move cannot establish a remote one.

Two easily confused display signals: in the **default theme**, a yellow Fixture Sheet **name/ID** on gray means selected. Yellow **absolute value text** on gray means new/blocked output from a nonselected sequence; dim yellow means tracked output from one. And the yellow **temporary filter row in Patch** is a column search, not a Filter pool object. Its title-bar **Filter icon** toggles the row. Hiding it need not clear its criteria; the cited topic does not establish a persistent default-on setting.

## Transfer a workspace, not a whole show

For “bring my views and user setup over,” **Menu → Show Creator → Export / Import** explicitly supports `UserProfiles`, `Users`, `Views`, `Filters` and `Worlds`. For a profile transfer, select the source profile, include its needed dependencies, and choose an unused destination rather than assuming a matching slot is disposable. In **User Configuration**, assign the imported **Profile** to the destination User; transfer the **User** only if its login is wanted too. Check the User’s **Screen Config** separately for the login-time layout.

If the Fixture Sheet arrives without its mask, check the intended profile/View, referenced Filter or World in the destination, the specific sheet’s slot (including `<Selected>`/`<Called>`), and which slot is enabled. **Include Dependencies** is not proof every binding remapped. No successful transfer or repair was observed in these cases.

Do not infer that PSR cannot import a profile from a failed keyword search. **Partial Show Read** is a different operation: the cited manual requires matching show software versions and standalone or idle master, warns that entering Import clears the programmer, and says PSR cannot be oopsed. Do not enter it to inspect a missing button or mask.

[Official topics, historical evidence and decision ledger](references/evidence.md)
