---
name: hammerspoon
description: Build, troubleshoot, or invoke Hammerspoon automations for macOS window placement, display layouts, hotkeys, app and display watchers, or Hammerspoon alerts. Use for explicit Hammerspoon or hs CLI requests and Lua configuration in ~/.hammerspoon. Not for general computer use, browser work, or arbitrary app inspection, clicks, and typing.
---

# Hammerspoon Desktop Automation

Use Hammerspoon when the requested behavior is a macOS desktop routine: arranging windows and displays, defining hotkeys, or reacting to app and display events. Use `hs -c` to invoke existing routines or inspect their inputs; put lasting behavior in the stowed Lua configuration.

Do not use Hammerspoon as a substitute for a general-purpose GUI driver. Use an API or CLI first and the Debian Cua workbench when a browser or general-purpose graphical desktop is needed.

## Current setup

Dotfiles path:

```text
hammerspoon/.hammerspoon/
├── init.lua
└── discord-layout.lua
```

Stowed target:

```text
~/.hammerspoon/
├── init.lua
└── discord-layout.lua
```

CLI:

```bash
hs -c 'hs.alert.show("hello")'
hs -c 'hs.reload()'
hs -c 'require("discord-layout").apply()'
```

`hs.reload()` often invalidates its own message port during reload. Treat errors like `message port was invalidated` as possibly normal if Hammerspoon actually reloads.

## When to use Hammerspoon

Reach for Hammerspoon when the user asks for:

| User intent | Hammerspoon fit |
|---|---|
| Move, resize, maximize, fullscreen, or rescue windows | `hs.window`, `hs.screen` |
| Put apps on specific monitors | screen watchers + window placement |
| React when displays are plugged/unplugged | `hs.screen.watcher` |
| Launch, quit, focus, hide, or watch apps | `hs.application`, `hs.application.watcher` |
| Show a desktop alert or native notification | `hs.alert`, `hs.notify` |
| Play a system sound | `hs.sound` |
| Add global hotkeys | `hs.hotkey` |
| Trigger automation from pi | `hs -c` or exposed module functions |

Within these routines, use window and screen APIs instead of synthetic clicks. Use Karabiner for low-level keyboard remapping.

## One-off action workflow

For an explicitly requested Hammerspoon action or a manual run of an existing routine:

1. Use `hs -c '...'` from bash.
2. Keep the Lua snippet short.
3. Avoid destructive or surprising desktop actions unless the user explicitly asked.
4. If the snippet becomes useful twice, move it into a module and expose a named function.

Examples:

```bash
hs -c 'hs.alert.show("Pi → Hammerspoon works")'
hs -c 'hs.notify.new({title="Pi", informativeText="Done"}):send()'
hs -c 'hs.sound.getByName("Ping"):play()'
hs -c 'local w=hs.window.frontmostWindow(); if w then w:maximize() end'
```

## Persistent automation workflow

For lasting behavior:

1. Put each automation domain in its own Lua file, e.g. `discord-layout.lua`, `pi-layout.lua`, `audio-routing.lua`.
2. Keep `init.lua` small: install IPC, then `require(...).start()` modules.
3. Store watcher objects on module tables or globals so Lua garbage collection does not stop them.
4. Expose an `apply()` function for manual invocation from the CLI.
5. Expose a `start()` function for watchers, hotkeys, and initial setup.
6. Reload Hammerspoon after edits.

Recommended module shape:

```lua
local moduleName = {}

function moduleName.apply()
  -- one-shot behavior callable from hs -c
end

function moduleName.start()
  moduleName.watcher = hs.screen.watcher.new(moduleName.apply)
  moduleName.watcher:start()
  moduleName.apply()
end

return moduleName
```

`init.lua`:

```lua
hs.ipc.cliInstall()

require("module-name").start()
```

## Desktop behavior guidelines

- Preserve the user's focus and Space when possible. Many window operations can happen without activating the app.
- Native fullscreen may switch Spaces. If the user wants fullscreen but to return afterward, remember `hs.application.frontmostApplication()` before fullscreening and reactivate it after a short timer.
- Display changes need settling time. Use `hs.timer.doAfter(...)` and retries for windows that appear late.
- Moving out of fullscreen often needs a delay before the window can be moved/resized.
- Hammerspoon can only partly control Mission Control Spaces; avoid promising precise Space manipulation unless tested.
- App names must match macOS application names, e.g. `Discord`, `Ghostty`, `Google Chrome`.
- Accessibility permissions may be required for window and UI automation.

## Dotfiles and stow

Hammerspoon config belongs in the dotfiles package:

```text
/Users/tcj/.dotfiles/hammerspoon/.hammerspoon/
```

Do not edit only `~/.hammerspoon/` if the file is not stowed. Ensure new files are linked with:

```bash
stow --no-folding hammerspoon
```

Read files before editing. After editing, reload with:

```bash
hs -c 'hs.reload()' || true
```

If the reload command reports an invalidated message port, do not assume failure; Hammerspoon may have reloaded successfully.

## Useful APIs

| API | Purpose |
|---|---|
| `hs.alert` | transient on-screen messages |
| `hs.notify` | native macOS notifications |
| `hs.sound` | play system sounds |
| `hs.window` | query/move/resize/fullscreen windows |
| `hs.window.filter` | robust app/window matching and events |
| `hs.screen` | display geometry and display watchers |
| `hs.application` | app lifecycle and watchers within desktop routines |
| `hs.hotkey` | global keyboard shortcuts |
| `hs.timer` | delays, retries, polling |
| `hs.ipc` | enables the `hs` CLI bridge |

## Testing checklist

After changing Hammerspoon config:

1. Confirm stow links exist for new files.
2. Reload Hammerspoon.
3. Run the exposed function directly via `hs -c`, if available.
4. Test the event path, e.g. display change, app launch, or hotkey.
5. Check the Hammerspoon Console if behavior does not happen.

For layout scripts, test at least:

- target app already running
- target app not running or no window available
- laptop-only display setup
- external-display setup
- window currently fullscreen
- user focus should or should not return
