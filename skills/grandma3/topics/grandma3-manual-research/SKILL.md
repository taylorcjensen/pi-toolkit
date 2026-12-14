---
name: grandma3-manual-research
description: Find and cite version-matched MA documentation; use when a command, API, UI path or compatibility claim depends on what the manual actually says. Not a live-show inspection or a grandMA2 operating guide.
disable-model-invocation: true
---

# Manual research and version discipline

Use this for difficult source discovery, product-generation questions or release comparisons. Load the [base skill](../../SKILL.md) if it is not already in context; it owns the documentation policy. Use the [lookup guide](../../references/manual.md) for archive search, topic retrieval and source fallback.

## Choose the manual by software, not by faceplate

[Mode2](https://help.malighting.com/grandMA2/en/help/grandma3_mode2/key_mode2_introduction.html) runs grandMA2 software on supported grandMA3 hardware. For mixed-hardware compatibility, identify the bundled MA2 release, its session requirements and the Mode2 specifications for the actual models. Native MA3 capacity figures do not describe Mode2, and dot2 procedures do not describe grandMA2.

When a general question leaves the release unspecified, state the documented branch or ask for the version if it materially changes the answer. For changes between releases, find the named change in release notes and the procedure in the target branch. A bug-fix mention or older embedded page label does not date a feature's introduction. See [version provenance and discrepancies](../../references/versions.md).

## Find the topic that owns the operation

For example, distinguish the operator's desk lock from an object lock with:

```sh
manual="$HOME/.pi/agent/skills/grandma3/scripts/manual.py"
python3 "$manual" search 'lock screen'
python3 "$manual" topic ws_ui_desk_lock
```

Follow cross-references when the operation moves between topics. The 2.5 [MVR article](https://help.malighting.com/grandMA3/2.5/HTML/patch_mvr.html) describes export in Patch but refers import to [Partial Show Read](https://help.malighting.com/grandMA3/2.5/HTML/sc_psr.html). The linked page contains the programmer-clear warning and the fixture/property choices that determine the resulting patch. The [patch topic](../grandma3-patch-profiles/SKILL.md) owns the operating guidance.

Likewise, [Screen Configuration](https://help.malighting.com/grandMA3/2.5/HTML/user_screen_config.html) covers View Button assignments, while [View Bar and View Buttons](https://help.malighting.com/grandMA3/2.5/HTML/ws_ui_view_bar_and_buttons.html) places bar visibility and row/column controls in Configure Display. Similar nouns can refer to different operations.

## When the article looks incomplete

Use the [archive source fallback](../../references/manual.md#archive-provenance-and-source-fallback). A guessed URL returning a branded 404 is not a retrieved article. If a similar reference replaces an inaccessible one, identify it as a substitute. Attribute a forum workaround to its author or thread rather than presenting it as the official contract.

[Evidence and case decisions](references/evidence.md)
