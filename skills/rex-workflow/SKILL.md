---
name: rex-workflow
description: >-
  Use the Rex tool for visible persistent terminal jobs, interactive programs,
  dev servers, watchers, and log tails inside Rex. Not for closing the user's
  session or running one-shot commands.
---

# Rex workflow

Use the `rex` tool when Pi is running in a verified Rex pane and the user needs to see or interact with a persistent job. Use native Bash for one-shot commands, installs, and credential-bearing requests. Use `exec_command` if available for headless jobs or when no suitable Rex pane is available. Never switch tools to bypass a refusal. Do not put secrets in Rex commands, labels, or pane input. Avoid jobs that print credentials.

Open a background float by default. For example, after checking the project's dev script and working directory:

```json
{"action":"open","placement":"float","focus":false,"label":"Dev server","command":"npm run dev"}
```

Use a tab or split when the task calls for it. Save the full returned block ID. Use it as `block` on subsequent calls, not the currently focused pane. Use `read` for the current screen and `status` for the foreground process and exit code. Use `wait` for a listening port, output pattern, process exit, or agent state. For example, if the project specifies port 3000:

```json
{"action":"wait","block":"<returned block ID>","port":3000,"timeout":60}
```

Check readiness before reporting that a job is up. A timeout does not stop the process. If the wait times out or the process exits early, inspect `status` and `read` before considering a restart.

Before sending input, check the target and its current screen. If the user takes over, do not type into or close that pane unless asked. The tool does not enforce this automatically. Leave jobs running if the user still needs them.
