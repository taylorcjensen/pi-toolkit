# Security extensions

Enable only the extensions you need. Set their keys under `options` in the agent's `pi-toolkit.json`, then restart Pi. File paths accept absolute paths or `~/`. Use private files outside the project and trusted executables. The checker and interpreter settings for `slopguard` and `tirith-guard` also accept command names on `PATH`. Keep relative paths and untrusted directories out of `PATH`.

## Bash tool checks

These hooks inspect the agent's `bash` tool, not `!` commands, other tools or arbitrary processes. They can't parse every shell expression or enforce a sandbox. A checker receives the full command as an argument and inherits Pi's environment. Commands may appear in process listings. Diagnostics may enter the session and model context. Never put credentials in a command.

For example, create a private recovery directory first, then configure `safe-rm`:

```json
{
  "options": {
    "safe-rm": { "trashDir": "~/pi-recovery" }
  }
}
```

- **safe-rm** blocks detected removals without a configured directory. With one, it rewrites simple `rm` commands to move paths into that directory. It blocks detected unsupported forms. Requires a local POSIX-style shell, `basename`, `date`, `mv -n` and Pi support for modifying tool inputs. Moves can include entire directories and don't reproduce `rm` flag semantics. Recover files manually. This doesn't create desktop trash metadata or guarantee recovery.
- **slopguard** blocks nonempty commands until configured. Set `slopguard.checker` to an executable that takes one command string and exits 0 to allow, 2 to block. `SLOPCHECK_BIN` overrides it. Alternatively set `slopguard.useBundledChecker` to `true` to opt into **public registry queries** when a custom checker isn't set. This runs `bin/slopcheck` with `slopguard.python` (default `python3`, use Python 3.9+). Provide `phantom-guard` on PATH or set `PHANTOM_GUARD_BIN` to its executable. The helper targets the 0.2.0 `validate` and `check` CLI. It detects common Python, npm and Cargo install commands and can pass dependency files to the checker. Suspicious verdicts alone don't block. For unsupported names such as scoped npm packages, it checks only existence via HTTPS at PyPI, npm or crates.io. On macOS without Python HTTPS support it uses `curl` (`SLOPCHECK_CURL` overrides it). **Don't use this helper for private package names.** Relative dependency files resolve from the checker process directory, not from shell directory changes. `SLOPCHECK_DEBUG` can expose full commands.
- **tirith-guard** blocks nonempty commands until you set `tirith-guard.binary` to a trusted executable path or command name, such as `tirith`. `TIRITH_BIN` overrides it. Requires `check --json --non-interactive --shell posix` with a `findings` array on denial or warning. Warnings block by default. `TIRITH_HOOK_WARN_ACTION=allow` and the boolean options `ignorePrivateIp`, `ignoreInsecureTls` and `ignoreInlinePipe` weaken checks. Leave these exceptions off unless you have reviewed the matching rules.

The external checks normally block on checker errors. Review inherited environment settings: `SLOPGUARD=0` disables slopguard; `SLOPGUARD_FAIL_OPEN=1` and `TIRITH_FAIL_OPEN=1` can allow commands when checks fail.

## Redaction and environment variables

**redact** reads `redact.txt` in the Pi agent directory by default. Set `redact.termsFile` to override it. Use one literal or `/pattern/` per line; blank lines and `#` comments are ignored. Matching is case-insensitive. Literals also match across separators. Invalid patterns can be skipped. If you set `redact.projectTerms: true`, Pi must also report the project as trusted before the extension reads `.pi/redact.txt` at startup or reload. Expensive patterns can stall Pi. To match exported values without injecting them, set `redact.exportsFile` to a trusted export file. Run `/redact` to reload terms.

Matches appear struck through in input and tool output. That text is **still readable**. The extension replaces matches with `[REDACTED]` in the system prompt and context hooks and in structured tool result values where supported. This can change program inputs. It doesn't erase session data or protect all provider requests, logs or tool calls.

**secrets-inject** does nothing until you set `secrets-inject.file`. Use a restricted, user-owned file with one `export NAME=value` per line. Use uppercase identifiers; simple surrounding quotes are stripped. No shell evaluation occurs. Pi loads nonempty values into its own environment, replacing existing values. **All extensions and child processes may gain access**, including external checkers. Use only with trusted code and narrowly scoped credentials. This doesn't enable redaction.

`secrets-inject.listNames: true` sends variable names to the model in the system prompt. `secrets-inject.shellPath` selects a local shell executable for user `!` commands. By default these commands inherit the exports through Pi's shell environment. Leave it unset to keep Pi's normal user shell handling. `/secrets-reload` refreshes exports but doesn't unset removed keys. Restart Pi from a clean environment to clear them.
