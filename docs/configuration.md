## Shared settings file

You do not need to install a separate settings package. Use a private `pi-toolkit.json` in your Pi agent directory (default `~/.pi/agent`). To select a different file, set `PI_TOOLKIT_CONFIG` to its absolute path. Keep the file outside projects and version control. Some options let the extension run programs or send data. Never store credentials in this JSON file.

Put all extension sections in the same `options` object. For example:

```json
{
  "options": {
    "help-header": { "left": ["shortcuts", "/hotkeys active keys"] },
    "status-bar": { "gitStats": false }
  }
}
```

These example options only affect their named extensions. Use JSON booleans, not the strings `"true"` or `"false"`. Settings do not expand shell variables. Use absolute paths unless a specific option says otherwise. Restart Pi and any affected helpers after you change the file.
