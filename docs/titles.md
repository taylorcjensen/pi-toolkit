# Terminal titles, activity and notifications

Select the extensions separately. For example, use `auto-name` for local task titles in tmux and `agent-state` to expose progress to a status bar. Neither requires a naming model. `notify-sound` and `pi-session-restore` do nothing until configured.

Put settings in `pi-toolkit.json` in the Pi agent directory (normally `~/.pi/agent`), or set `PI_TOOLKIT_CONFIG` to an absolute file path. Restart Pi and any separate monitor after changes. Use trusted settings only: some options select executables or load code. This example enables a local sound on macOS. Replace the file path first.

```json
{
  "options": {
    "notify-sound": {
      "soundFile": "/absolute/path/to/chime.wav",
      "player": "afplay"
    }
  }
}
```

## auto-name

Start Pi in a tmux pane with `tmux` on `PATH`. The extension uses the project directory and the first submitted task to name the window and pane. Set a Pi session name to override the generated label. A manual name can also rename a single-pane tmux session. On exit the extension turns automatic window renaming on. A Nerd Font can display the Pi glyph.

**Local does not mean private.** Task text can appear in titles, in Pi custom entries and in tmux `@pi_auto_name_*` options alongside paths and title history. Anyone with access to the server can see them. Redaction is partial. Do not use this extension for sensitive work if the titles or stored metadata would expose it.

The following `options.auto-name` switches default to `false`:

- `draftPreview`: show a title from unsent editor text on tmux pane focus loss before the first user message. Requires a tmux build with `wait-for -E -F` support for `pane-focus-out`.
- `paneBorders`: set **global** tmux pane borders to show titles at the top. Shutdown sets the border status to off, not its previous value.
- `renameSeedSession`: allow the first single-pane window to replace a generated session name ending in `-DDDDDD-N` (six digits, then one or more digits) or one previously set by this feature.
- `rex`: outside tmux, publish titles and the working directory to Rex and inspect the workspace for session naming. Requires a TTY, `REX_BLOCK` and a compatible `rex do` CLI with `pi_title` and `pi_session_name` actions. This can change the workspace label even without model calls.

### Optional naming requests

These permissions are independent and off by default. They can send private content to a provider and incur charges. Titles can contain prompt text even if conversation sharing is off. Do not rely on filtering to remove secrets.

- `shareConversation`: send the first prompt, up to ten recent user and assistant text messages, working directory, project, persona and current task to review a title. This can include existing branch history at session start. When Pi expands input, the extension can store the redacted original in a custom entry. Tool results are not included directly.
- `shareWorkspace`: send the current tmux session or enabled Rex workspace for session naming. Evidence can include other windows, session labels, title history, active commands and paths. The built-in tmux monitor summarizes multi-window sessions.

For these requests, omit both `provider` and `model` to use the active Pi model. To restrict requests to one model, set both to its registered provider and model ID. A missing model then skips the request unless `fallbackToActive` is `true`. A partial pair disables requests. Use Pi's provider authentication, not credentials in this file.

Optional text rules: `greetingPattern` removes a greeting. `actionPattern` and `questionPattern` identify templates with `## Requested action` or `## User's question` headings. Supply valid case-insensitive JavaScript regex source strings without delimiters. `setupPatterns` accepts an array of regex sources matched against lowercase alphanumeric words separated by spaces. Matches suppress setup-only labels. `examples` replaces the example text in the model's window naming instructions.

### Separate tmux monitor

Only use this if you want to share **all multi-window sessions on the tmux server**, including non-Pi sessions. Set `shareAllTmuxSessions` to `true` and set both `provider` and `model`. This permission is independent of `shareWorkspace`. With `tmux`, `node` and `pi` on `PATH`, run from the package directory:

```sh
node extensions/auto-name/standalone-monitor.mjs
```

The monitor checks for changes every 15 seconds. It records session leases and title history, can enforce a manual single-pane name, and can rename multiple sessions in one pass. It passes workspace evidence to `pi -p` **as a process argument**, visible to process inspection. It requests no tools, sessions, skills, context files or automatically discovered extensions. If a provider requires extensions, set `standaloneExtensions` to an array of trusted absolute paths. They run as code with the child process environment. Do not include the naming extension. Stop the monitor with Ctrl-C.

## agent-state

In an interactive tmux pane the bundled Bash helper sets `@sesh_pi_working` (PID or `0`), `@sesh_pi_partial` and `@sesh_pi_unread`. Use these pane options in your status bar. Completion in a focused pane clears the unread flag. Other consumers must acknowledge unread completions and handle stale state after a crash. To replace the helper, set `options.agent-state.paneHelper` to a trusted executable that accepts `pi`, pane ID, PID or `0`, and `working`, `partial`, `finished` or `reset` as separate arguments.

Outside tmux, `options.agent-state.rex: true` enables background subagent activity reports in a Rex TTY that supports OSC 7501. This does not add root-agent reporting to Pi. Subagent tracking uses compatible `subagent:*` events and `subagents:rpc:v1` status replies.

## notify-sound

Set `soundFile` to an absolute audio file path. `player` defaults to `afplay`; use a player that takes one file argument. After a 15-second wait, the extension can play a sound for an idle completion or an unresolved permission prompt. Permission prompts must emit `notify-sound:permission-prompt:start` and `:end` via the bundled helper. Editor changes or new work can cancel a pending notification. On macOS, set `focusApp` to a frontmost application name substring to suppress the sound when you return during the wait. This uses Bash, `lsappinfo` and `grep`. Print mode and Rex outside tmux skip sound notifications.

## pi-session-restore

This extension **never opens or restores sessions**. In a tmux TUI, `options.pi-session-restore.publishPath: true` publishes the current Pi session file path and process ID as JSON in the pane option `@pi_restore_session`. This exposes the path to tmux clients. Inspect it with `tmux show-option -p -v @pi_restore_session`. A clean shutdown clears the process's own marker. A crash can leave stale data. Do not use the marker as authorization to open a file.
