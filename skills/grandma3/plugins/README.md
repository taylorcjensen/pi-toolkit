# grandMA3 plugin authoring

This skill is for authoring plugins, not permission to run them on a live show. Use the connection and scope rules in [the main skill](../SKILL.md) only when the user also authorizes console interaction. A plugin that changes show data, programmer state, playback, patch, networking, or stage output requires explicit permission and an unambiguous target. Do not install, execute, or import it into an active show merely to test syntax.

## Local plugin file location

For this Mac's internal grandMA3 onPC library, put every plugin's importable XML file and any companion Lua component files directly in the root of **`/Users/tcj/MALightingTechnology/gma3_library/datapools/plugins/`**. Do not put plugin files in subfolders or in a version-specific `gma3_2.x` directory. Confirm the matching library on another machine or selected drive before copying there; plugin pool objects themselves live in the show, not as standalone files. This root-only placement is the local convention, even though MA supports component subfolder paths. [MA folder structure](https://help.malighting.com/grandMA3/2.5/HTML/fm_folder_structure.html) · [MA Plugins](https://help.malighting.com/grandMA3/2.5/HTML/plugins.html)

## Start with the right evidence

1. Identify the grandMA3 software version and whether the target is offline onPC, a console, or a live session. Avoid assuming APIs shown in a video made against older releases still work. For 2.5, the release notes say Lua 5.5.0, while a Plugins manual page linked under `/2.5/` still says 5.4.8 and labels itself 2.4. Check the target installation with the `Version` keyword and its own `HelpLua` export. Do not settle the conflict by guessing.
2. Read [references/authoring-guide.md](references/authoring-guide.md) for the documented component contract, API discovery, guarded examples, import/export, and testing checklist. Use the linked version-matched MA documentation for unfamiliar functions; distinguish documentation from community examples.
3. Read [references/series-index.md](references/series-index.md) to locate the relevant lesson, then consult the original video. The crash course compiles earlier lessons and is intentionally duplicated. The source is auto-generated English captions, not audio-verified transcription: verify identifiers and exact code against the video or official docs before copying.
4. Choose the narrowest implementation. Use a `return function(...) ... end` entry point, local names, guarded handles, explicit user input validation, and only documented/version-checked MA APIs. Start with read-only feedback. Keep MA commands out of Lua until their target and effect have been authorized; do not use an object mutation API to work around an ownership conflict.
5. Syntax-check locally when possible; this is not an MA-runtime test. Test functionality in a disposable offline show on the target version, inspect Command Line History and System Monitor, and verify both success and failure/cancel paths before offering deployment to a live show. Record the version, inputs, affected objects, expected output, rollback, and remaining risks.

## Routing by task

| Need | Read next |
|---|---|
| Getting started, Lua functions, conditions, tables, loops | [Series index](references/series-index.md), then the selected episode transcript |
| Plugin component entry, arguments, local editor, import/export | [Authoring guide](references/authoring-guide.md) and [MA Plugins](https://help.malighting.com/grandMA3/2.5/HTML/plugins.html) |
| Object handles, `ObjectList`, properties, `Dump` | [Authoring guide](references/authoring-guide.md), episode 9, and version-matched [ObjectList](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_objectlist.html) |
| `MessageBox` input/confirmation | Episode 5, [MA MessageBox](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_messagebox.html), and the authoring guide |
| Commands, execution ordering, side effects | Episode 3, [MA Cmd](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_cmd.html), and the authoring guide |
| Debugging or compatibility | Episode 10, `HelpLua`, target-version manual/release notes, and the source list in the authoring guide |

Do not rely on exact punctuation, function capitalization, property names, or displayed code from automatic captions. The video is a learning aid, not an API specification.
