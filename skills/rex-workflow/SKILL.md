---
name: rex-workflow
description: >
  Use the Rex tool for visible persistent terminal jobs, interactive programs,
  dev servers, watchers, and log tails inside Rex. Also use when Taylor says
  plain "exit" inside Rex, even if the message does not name Rex.
---

# Rex workflow

Use `rex` for visible persistent work in Rex when the inherited pane is reliable. Use native Bash for one-shot commands, installs, and credential-bearing requests. Use `exec_command` for headless jobs or when no suitable Rex pane is available. Never switch tools to bypass a refusal. Do not put secrets in Rex commands, labels, or pane input.

Open a background float by default: `{"action":"open","placement":"float","focus":false,"label":"Dev server","command":"npm run dev"}`. Use a tab or split when the task calls for it. Save the full returned block ID. Use `read` for the current screen and `status` for the foreground process and exit code. Use `wait` for a listening port, output pattern, process exit, or agent state. Check readiness before reporting that a job is up.

Before sending input, check the target and its current screen. If Taylor takes over, do not type into or close that pane unless asked. The tool does not enforce this automatically. Leave jobs running if Taylor still needs them.

## Plain exit

When Taylor says plain `exit` inside Rex, follow only the **Rex** close steps in [`/finished`](../../prompts/enhanced/finished.md). Do not commit or ask for confirmation. Use `~/.pi/agent/bin/rex-finish` to preview, then close the exact target for this Pi pane. If the inherited pane cannot be verified, stop and report that instead of using the focused pane.
