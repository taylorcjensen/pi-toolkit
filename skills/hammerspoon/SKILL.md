---
name: hammerspoon
description: Build, troubleshoot, or invoke Hammerspoon automations for macOS window placement, display layouts, hotkeys, app and display watchers, or Hammerspoon alerts. Use for explicit Hammerspoon or hs CLI requests and Lua configuration in ~/.hammerspoon. Not for general computer use, browser work, or arbitrary app inspection, clicks, and typing.
---

# Hammerspoon desktop automation

Use Hammerspoon for macOS desktop routines. Use `hs -c` to invoke existing routines or inspect their inputs. Put lasting behavior in the user's Lua configuration. Do not use Hammerspoon as a general-purpose GUI driver or to bypass access restrictions.

## Choose the API

| User intent | Hammerspoon API |
|---|---|
| Move, resize, maximize, fullscreen, or rescue windows | `hs.window`, `hs.screen` |
| Match windows and react to window events | `hs.window.filter` |
| Put apps on specific monitors as displays change | `hs.screen.watcher` and window placement |
| React to application events | `hs.application`, `hs.application.watcher` |
| Show a desktop alert or native notification | `hs.alert`, `hs.notify` |
| Play a system sound | `hs.sound` |
| Add global hotkeys | `hs.hotkey` |
| Delay a layout change or retry | `hs.timer` |
| Invoke a routine from the shell | `hs.ipc` and the `hs` CLI |

Use window and screen APIs instead of synthetic clicks. If macOS requires Accessibility access, ask the user to grant it before continuing.

## Run a one-off action

Use the running Hammerspoon app with its IPC bridge and `hs` CLI configured. If either is unavailable, ask for setup rather than silently installing tools. Check connectivity and display count with `hs -c 'print(#hs.screen.allScreens())'`.

Keep Lua snippets short. Run only the requested action. For example, to maximize the frontmost window, first verify that the intended window is still frontmost. For a specific app, match it by its actual macOS name instead of relying on focus.

```bash
hs -c 'local w=hs.window.frontmostWindow(); if w then w:maximize() end'
```

Other examples, each with a visible or audible effect:

```bash
hs -c 'hs.alert.show("Ready")'
hs -c 'hs.notify.new({title="Task", informativeText="Done"}):send()'
hs -c 'hs.sound.getByName("Ping"):play()'
```

## Add persistent behavior

1. Read the active configuration, usually `~/.hammerspoon/init.lua`. If managed by a dotfiles tool, edit the maintained source and verify that new modules appear in the active directory. Preserve IPC setup and unrelated routines.
2. Put each automation in a separate Lua file. Expose `apply()` for manual use and `start()` for watchers, hotkeys, and initial setup. Keep watcher objects on a module table or global so Lua garbage collection does not stop them.
3. Require and start the module once from `init.lua`. Remember that calling `apply()` from `start()` also runs the action at startup and on reload. Omit that call if only future events should trigger the action.

For example, `display-count.lua` shows the number of displays on startup and when the screen configuration changes:

```lua
local layout = {}

function layout.apply()
  hs.alert.show("Displays: " .. #hs.screen.allScreens())
end

function layout.start()
  layout.watcher = hs.screen.watcher.new(layout.apply)
  layout.watcher:start()
  layout.apply()
end

return layout
```

In `init.lua`:

```lua
require("display-count").start()
```

### Layout considerations

- Preserve the user's focus and Space when possible. Many window operations do not require activating the app.
- Native fullscreen may switch Spaces. If focus should return, remember `hs.application.frontmostApplication()` before fullscreening and reactivate it after a short timer. Do not promise precise Space manipulation without testing it.
- Display changes and transitions out of fullscreen need settling time. Use `hs.timer.doAfter(...)` and bounded retries for windows that appear late. Handle a missing app, window, or display without moving an unrelated window.

## Activate and check

After authorized configuration changes, reload with `hs -c 'hs.reload()'`. A reload can invalidate its own IPC port. If you see `message port was invalidated`, check the Hammerspoon Console and reconnect before deciding that the reload failed.

Check the exposed function directly when its effects are authorized. For the example, `hs -c 'require("display-count").apply()'` should display the count. Check the actual event path separately; invoking `apply()` alone does not test watcher registration. For layouts, check the relevant combinations of laptop-only and external displays, missing windows, fullscreen state, and focus return. Report any cases that require a user action or physical setup you cannot test.
