---
name: grandma3-defaults-home
description: Recall fixture defaults, store or remove individual Default/Highlight/Lowlight overrides, distinguish fixture-type inheritance from preset links, and diagnose Home refresh or Lowlight activation. Not for preset pool preferences or appearance defaults.
disable-model-invocation: true
---

# Fixture defaults, Home, Highlight and Lowlight

Use this when an operator asks what “home” will do, where a special value comes from, or why it does not follow a preset. Load the [base skill](../../SKILL.md) if it is not already in context.

## Recall a default or change it?

**“Send these lights home”** means recall their defaults in the programmer, not redefine them. On the intended selection, **MA + dot**, then **Please**, executes `Default` (`Def`). On a computer keyboard the standard equivalent is **Shift + dot**, then **Enter**, with shortcuts enabled; bindings are profile-specific. With no attribute list this affects **all attributes**, including Dimmer: the lights may go dark. For a requested Position reset, `Fixture <FID> At Default FeatureGroup 2` addresses the Position group, not necessarily only Pan and Tilt. A named pool preset called “Home” is not required. [Default](https://help.malighting.com/grandMA3/2.5/HTML/keyword_default.html)

**“Make this the home value”** means change what a parameter defaults to. **“Restore its type default”** means remove that parameter’s individual override. Neither operation is equivalent to recalling the current default.

## Store or restore only the intended parameters

For an authorized fixture-level change, the documented forms are `Store Default`, `Store Highlight` and `Store Lowlight`. Use the intended **active absolute** programmer values. Calling a valid preset into the programmer with its reference intact lets the special-value store assign that reference in the corresponding **Preset** column; setting a hard value does not create a link. Relative values are ignored; only step one of a multi-step preset is used. Naming a preset “Home,” or storing it Global, does not assign it to all fixtures.

To restore an individual parameter, target the **special value**, not the source preset. For example, to stop overriding Zoom during Highlight, activate only the intended Zoom on the intended fixtures and use the `Store Highlight /Remove` form. For Home or Lowlight use the corresponding `Store Default /Remove` or `Store Lowlight /Remove` form. The active attribute identifies what to remove; its temporary numeric value is not the replacement. This does not edit Zoom out of a shared pool preset, clear regular defaults when removing Lowlight, or change the type’s definition. If the unwanted value comes from the mode itself, resetting the fixture override is not the same as changing the mode.

**Selection alone is not the store scope.** Check **Data Source**, **Use Selection** and **If not empty**. With Programmer as source, *Active* can include values outside the selection; *Active For Selected* restricts active values to the selection; *All For Selected* includes its inactive attributes too. Check co-activated attributes even within the right fixture. If someone else’s values appear, stop before Store; do not clear them. For Terminal use, follow the [ownership check](../../references/console-diagnostics.md#patch-mutations-ownership-scope-verification) and [staging and confirmation rules](../../references/console-operations.md#temporary-programmer-staging), including `/NC` on supported, scoped stores only after the store method is settled. [Parameter List](https://help.malighting.com/grandMA3/2.5/HTML/patch_parameter_list.html) · [Store Settings](https://help.malighting.com/grandMA3/2.5/HTML/cue_store_settings_preferences.html)

## Find the source of a special value

| Where to look | What it answers |
|---|---|
| **Fixture type → actual DMX mode → DMX channel** | What does the shared definition supply? Confirm the patched type, mode and geometry, not just the fixture label. A type edit affects other fixtures using the definition; do not make one to fix a single fixture. |
| **Patch → Parameter List**, affected fixture or cell and channel | What value and reference does this fixture show? Read the corresponding **Default**, **Highlight** or **Lowlight** column *and its adjacent Preset column*. An empty reference does not mean there is no hard override. |
| **Referenced preset content**, same fixture/attribute | Is there applicable first-step absolute data? Is the value hard or embedded from a particular other preset? Follow the actual reference, not a matching label. |
| **Effective realtime (RT) channel** | What special value is MA using? Via the native Terminal, `GetRTChannels` can return indexes or handles for the resolved (sub)fixture. `GetRTChannel` takes an RT index and exposes `dmx_default`, `dmx_highlight`, `dmx_lowlight` and the related type `dmx_channel`. These are not measurements of emitted light. |

A type channel with Lowlight `None` and a fixture channel with a Lowlight preset can both be correct. Inspect head, beam and cell channels separately where applicable; do not classify an unfamiliar raw number as “unset.” Matching effective values on several fixtures do not establish matching references across them.

If the goal is **inheritance by type**, target the shared mode definition rather than assign a fixture-level preset to today’s patch. If capturing from examples, compare both the active attribute set and the values **within each type and mode**. Conflicting examples do not define one shared value; do not pick one silently. In a 2.5.1.1 dispute, two identically labeled fixtures turned out to use different types. Scoped RT reads of the intended mode, not the labels or a macro’s completion warning, established which channels inherited the look.

## Why Lowlight can look inactive

Storing Lowlight is **not enabling it**. Highlight temporarily uses the Highlight values of the selected fixtures. Lowlight requires **both Highlight and Lowlight on** and an applicable sub-selection. On the desk, **Highlt** and **MA + Highlt** are separate toggles. Check the operator’s selection/sub-selection, mode state, relevant master level and affected channel before proposing new values. **Solo** instead suppresses unselected fixtures’ intensity; it is not a third special-value preset. These temporary output controls do not write the look into cues or the programmer. [Highlight, Lowlight, Solo](https://help.malighting.com/grandMA3/2.5/HTML/highlight_lowlight_solo.html)

In [Status Center](https://help.malighting.com/grandMA3/2.5/HTML/statuses.html), with the status source set to **All**, `ext` means another profile only; `my+ext` means both this and another profile. Neither names the other user. When Off is requested for the current profile, `Highlight Off` is explicit; bare `Highlight` toggles. Acceptance in one profile does not establish that every profile is off. Do not switch users to chase an indicator.

## When a linked Home does not follow

Compare the **child preset’s absolute value → Home’s embedded link and resolved value → fixture’s Default Preset link and effective RT default** for the same channel. If the question is about what is visible now, distinguish that default from programmer/playback and output. Do not clear the programmer to perform this comparison.

In a controlled 2.5.1.1 Pan update, the child and Home both changed; the patch still pointed to Home, but the effective default stayed at its earlier value. A fresh read after an operator-reported reboot showed the same discrepancy; the read did not establish which station restarted. Later, after the operator reported deleting Home, the inspected fixture had no default links but retained hard Pan/Tilt defaults **different from the type defaults**. The pre-master Pan signal also differed from the effective default. Neither deletion, re-storing, nor a global reference refresh is a demonstrated repair. [Related diagnostic](../../references/console-diagnostics.md#defaults-compare-reference-content-and-effective-value)

## Preserve defaults during a bulk conversion

If asked to replace individual defaults with links **without changing their values**, preservation is part of the deliverable. Record the raw effective defaults and existing links by fixture/cell and RT channel before staging. Agree which links may be replaced and what to leave untouched. Map programmable attributes to their actual channels and channel functions; a raw RT channel need not own its apparent UI index. Include zero-valued cells and distinguish channels that cannot be represented in the preset.

Pilot one representative fixture. Check both the intended new links and the before/after raw effective defaults, including non-targets. On 2.5.1.1 one pilot matched every captured programmer value yet changed the effective color-wheel mode. It was undone and checked before the conversion proceeded. The corrected store accounted for missing cell dimmers and retained raw defaults on the full RT comparison. If the pilot changes a value unexpectedly, stop; do not scale or substitute a successful recall count for that comparison. This is a preservation check for a migration, not extra verification after ordinary commands.

[Evidence and version limits](references/evidence.md)
