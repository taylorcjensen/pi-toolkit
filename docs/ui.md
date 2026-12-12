# Terminal UI extensions

Select only the extensions you need. Use Pi 1.7.0 and Node.js 22.19.0 or later with `node:sqlite`. Use a font with Nerd Font symbols for the icons. Other extensions that set the same header, footer or working message can replace these displays.

| Extension | What you see |
| --- | --- |
| `help-header` | A shortcut card at startup. The columns stack in a narrow terminal. Use `/hotkeys` for the active bindings. |
| `status-bar` | A two-line footer with the model, context use, branch token totals, current directory, Git branch from Pi and available mode indicators. |
| `spinner-verbs` | A new working verb each turn and elapsed time since the agent started work. |
| `system-reminder-renderer` | A labeled box for `system-reminder` custom messages. The renderer hides the outer message tags. |
| `wolfram-renderer` | A compact answer for `mcp__wolfram__WolframAlpha`. Expand tool output to see the text. Requires Pi's `registerToolRenderer` API. This extension does not install or call the tool. |

## Configure the display

Merge the options you need into `pi-toolkit.json` in the Pi agent directory. Restart Pi after changes. These settings are optional.

```json
{
  "options": {
    "help-header": {
      "left": ["input", "enter submit", "", "help", "/hotkeys show shortcuts"],
      "quotesFile": "/absolute/path/to/quotes.json"
    },
    "status-bar": {
      "gitStats": false,
      "omlxPort": 0,
      "chatgptUsage": false,
      "keyrouterUsage": false,
      "legacyUsageHistory": false
    }
  }
}
```

`left` and `right` replace the corresponding shortcut columns. Use a single word for a heading, an empty string for a blank line, or a key followed by a space and a description. Use trusted text only.

`quotesFile` must be an absolute path to a local JSON array of objects, for example `[{"quote":"Check the active shortcuts.","author":"Demo"}]`. The header selects a random entry with nonempty, single-line text. If no entry is available, the header displays a shortcut tip. No quote file is included.

## Optional footer data

By default, the footer does not run Git, read credentials or poll services. For live meters, enable an Intercom extension that supports owner election. Without it, the footer cannot request fresh samples.

- `gitStats`: Set to `true` only in trusted repositories. Runs `git diff --numstat` for staged and unstaged changes and `git rev-list` for upstream counts. Requires Git on `PATH`. Repository configuration can run external programs.
- `omlxPort`: Set to the port of a trusted local oMLX dashboard. The meter reads `http://127.0.0.1:<port>/admin/api/activity` without credentials and shows the aggregate generation rate across active requests. Set to `0` to disable it.

### ChatGPT plan usage

Only enable this for accounts you are authorized to monitor. The meter sends a bearer access token and account ID to `https://chatgpt.com/backend-api/wham/usage`. This endpoint can change. The meter does not renew credentials. Requests can occur while another model is selected.

1. For standalone usage, set `chatgptUsage` to `true` to use stored `openai-codex` OAuth credentials from the Pi agent directory's `auth.json`. This requires Pi to identify the built-in provider and stored authentication.
2. If you want weekly usage for **all** eligible Keyrouter accounts, set `keyrouterUsage` to `true`. This reads `PI_KEYROUTER_CONFIG` or `pi-keyrouter.json` in the Pi agent directory. The file must have no group or other permissions. Account names appear in the footer. Keyrouter can request weekly usage through `pi-keyrouter:quota`. If both sources are enabled, Keyrouter rows take precedence.
3. To authorize polling, set `"enabled": true` in `~/.local/state/pi-usage-meter/companion.json`. If the file does not exist, create it with `{"enabled":true}`. To replace account names in the display, add a `keyrouterLabels` object that maps account names to short aliases. Do not put credentials in either settings file.

The meter coordinates polling across sessions and caches usage windows and recent history in `~/.local/state/pi-usage-meter/usage.sqlite3` under a hashed identity. Keep this directory private. `legacyUsageHistory` also reads `~/.pi/agent/usage-cache.json` for standalone usage projections. Leave it off for a new installation. To stop plan requests, disable both usage options and restart all participating sessions.
