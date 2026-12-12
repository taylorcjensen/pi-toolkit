# Guardrails

This independent fork of [@aliou/pi-guardrails](https://github.com/aliou/pi-guardrails) binds file rules, command approvals and optional domain checks to each Pi session. **Do not load it alongside the original.** They use the same settings and command name. Back up existing settings before installation. The loader can migrate older settings.

Start Pi and run `/guardrails:settings`. Review the rules for your tools. Global settings live in `~/.pi/agent/extensions/guardrails.json`. The extension only loads project settings from `.pi/extensions/guardrails.json` after Pi reports the project as trusted. A policy that fails to load can block tool calls.

The default policy protects selected environment files and asks for confirmation for some destructive commands. This is not a sandbox. Other programs, shell constructs and tools can perform actions outside these checks. Review the commands you approve. Optional model explanations can send the command to a provider.

URL checking is off by default. If you enable `features.urlDenylist` in the guardrails settings, the extension checks the local list at `urlDenylist.path`. If it is missing, the first tool call requests the list from `https://big.oisd.nl`. Refresh it manually. A failed download does not block access. To change the default before guardrails settings are applied, set `options.guardrails.defaultUrlDenylist` in the shared settings file.

See `notices/guardrails.txt` for attribution and license terms.
