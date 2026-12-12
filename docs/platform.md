# Session and execution extensions

Enable only the extensions you need. These integrations target Pi 1.7.0. They use Pi's extension loader for TypeScript. Put settings under `options` in `pi-toolkit.json` in the Pi agent directory. Each extension has its own key. For example:

```json
{
  "options": {
    "prompt-rules": { "preamble": "You are a coding assistant. Explain changes in plain language." }
  }
}
```

Restart Pi after you change settings. Treat this file and the agent directory as trusted code. Some options select executable files or permit shell commands.

## context

- While Pi is idle, run `/context 256K` or `/context 50%` to set the context window for the current model. Use `/context` to select the maximum. The window must fit the model and exceed the active auto-compaction reserve. This does not change the provider's limits or prices.
- Use `/context-info` for a local estimate of token use, cost and loaded resources. It reads project instructions, registered commands and session data. It can record a skill name and file path in the session when a read matches a skill. Counts depend on the metadata Pi supplies and may omit skills, extensions or usage.

The maximum comes from the model catalog by default. For the standard OpenAI and OpenAI Codex endpoints only, `options.context` accepts a positive integer under the exact `provider/model-id` key. Set this only if the provider supports that limit. Do not assume the window survives a restart. Stock Pi can log model and thinking changes. Suppressing those entries requires host support for `recordSession: false`. An optional compaction integration can check `model[Symbol.for("pi-toolkit.explicit-context-window")]`. Set `context.windowSymbol` only to match that integration. This extension does not disable compaction.

## long-session

Enable Pi's `context_outline` and `edit_context` tools to include the review instructions in `extensions/long-session.md`. They ask the model to review and prune stale working context without a separate approval. They do not delete the session file. The extension supplies tool renderers and estimates outline sizes from the current session projection. On supported OpenAI models it can use `gpt-tokenizer` with `o200k_base` locally. Otherwise it uses Pi's estimator. These estimates are not billing data.

## prompt-rules

This extension removes Pi's default instruction to be concise when Pi supplies the default rules. `prompt-rules.preamble` replaces the default opening. It does not replace custom system prompts or unfamiliar openings. Pi receives the complete updated system prompt, which can affect prompt caching.

## skill-expand

**Shell execution is not sandboxed.** Enable this only for trusted skills, templates, inputs and projects. For example, type `` !`pwd` `` in a prompt. Check the command list and working directory before you confirm. If the display is incomplete, decline. Without UI confirmation the extension leaves shell expressions as text by default. This does not prevent another extension, a modified Pi host or the model from acting on the text.

The extension checks prompts, slash-command skill bodies, prompt templates and `read` results for paths ending in `SKILL.md`. Skill bodies run in the skill directory. Prompt templates and prompt arguments use the invocation directory. Template arguments are substituted **before** execution, without shell escaping. The helper uses the system shell with the Pi process environment and a 30-second timeout per command. Native Bash tool hooks do not run. Output and errors can enter the model input and session history. Never use commands that print secrets.

`skill-expand.allowUnattended` defaults to `false`. Setting it to `true` permits automatic execution, even on model-initiated reads and in noninteractive sessions. Leave it off unless all inputs are trusted and execution has been authorized. The standalone `expand.cjs` helper does **not** ask for permission. Do not combine this extension with a host that calls the helper directly if you require confirmation.

## keyrouter-subagents

This bridge uses two separate packages: `@jeryjs/pi-keyrouter` (1.12.0) and `pi-subagents` (0.89.1). Install and configure them in Pi's agent npm environment. The bridge resolves them from the agent directory's `npm` folder. It does nothing if the modules are missing. It requires the `pi-subagents/required-child-extensions` API.

On session start, the bridge registers the router for child sessions, including children that skip ambient extensions. On shutdown, it removes the registration. Children can then use the router's configured account pool. Enable this only if that access is intended. To add a compatible quota feed, set `keyrouter-subagents.quotaExtension` to the trusted extension's absolute path or a path relative to the agent directory. The default is no feed. The bridge does not supply credentials or implement quota events.

## unified-exec

Use Node.js 22.19.0 or later and install `pi-unified-exec` (0.13.1) with its peers, including `typebox`, in the Pi agent npm environment. The wrapper resolves `pi-unified-exec/src/index.ts` from the agent directory's `npm` folder. Do not load the upstream extension separately. Its entry path is version-dependent. Interactive PTYs require its native PTY dependency.

Use `exec_command` for a managed job and `write_stdin` with the returned session ID to send input or wait. A wait can return before the process exits. Request an exit wake only with explicit user authorization. The wrapper keeps the built-in Bash tool enabled by default (`keep-builtin-bash`). Use native Bash for one-shot commands, installations and credential-bearing requests. Managed processes inherit the environment and bypass Bash-specific hooks. Never use them to bypass a refusal. Do not enable them if those hooks must cover all commands. The upstream package handles process state and output; tool results can enter session history. `unified-exec.persistentGuideline` changes the model's job-routing instructions, not enforcement.
