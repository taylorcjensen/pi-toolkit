# Pi Toolkit

Install one extension at a time. Use [the source installation](#build-from-source) if the package is not on npm yet. For example, to add the Git review tools from npm and ask Pi to summarize the staged changes in a trusted repository:

```sh
pi install npm:@taylorcjensen/pi-review-git
```

Start a new session after installation. To add the [skills bundle](docs/skills.md), use `pi install npm:@taylorcjensen/pi-skills`. To remove a package, use `pi remove npm:@taylorcjensen/pi-review-git` with the appropriate package name.

These packages target [Pi](https://pi.dev/) 1.7 and Node.js 22.19 or later. Some packages require another program, service or Pi extension. Read the package guide first. The repository root is a private build project, **not** a plugin. Do not install this entire repository as a Pi package.

## Choose what Pi can access

An extension runs as your user. Install only trusted code. In particular, `pi-find-chat` indexes local session history; `pi-automations` can launch jobs; `pi-read-dir-ls` replaces the built-in read tool; and shell hooks do not sandbox commands. The guides explain required permissions, network requests, and opt-in features. [Shared settings](docs/configuration.md) stay outside this repository. Never put credentials in prompts or settings examples.

## Terminal interface

| npm package | Purpose | Setup |
| --- | --- | --- |
| [`@taylorcjensen/pi-agent-state`](https://www.npmjs.com/package/@taylorcjensen/pi-agent-state) | Publish Pi work, completion and subagent activity to tmux panes or Rex. | [Guide](docs/titles.md) |
| [`@taylorcjensen/pi-auto-name`](https://www.npmjs.com/package/@taylorcjensen/pi-auto-name) | Name terminal sessions from Pi activity, with optional model-generated titles and tmux or Rex integration. | [Guide](docs/titles.md) |
| [`@taylorcjensen/pi-help-header`](https://www.npmjs.com/package/@taylorcjensen/pi-help-header) | Display a customizable shortcut card and optional local quotes at Pi startup. | [Guide](docs/ui.md) |
| [`@taylorcjensen/pi-notify-sound`](https://www.npmjs.com/package/@taylorcjensen/pi-notify-sound) | Play an optional sound for idle Pi completions and pending approval prompts. | [Guide](docs/titles.md) |
| [`@taylorcjensen/pi-session-restore`](https://www.npmjs.com/package/@taylorcjensen/pi-session-restore) | Expose a Pi session path to tmux for an external restore tool. Never restores a session automatically. | [Guide](docs/titles.md) |
| [`@taylorcjensen/pi-spinner-verbs`](https://www.npmjs.com/package/@taylorcjensen/pi-spinner-verbs) | Vary the working message each turn and show elapsed time in Pi. | [Guide](docs/ui.md) |
| [`@taylorcjensen/pi-status-bar`](https://www.npmjs.com/package/@taylorcjensen/pi-status-bar) | Show context, token totals, branch, tool counts and optional usage meters in a two-line Pi footer. | [Guide](docs/ui.md) |
| [`@taylorcjensen/pi-system-reminder-renderer`](https://www.npmjs.com/package/@taylorcjensen/pi-system-reminder-renderer) | Render system reminder messages in a compact labeled Pi panel. | [Guide](docs/ui.md) |
| [`@taylorcjensen/pi-wolfram-renderer`](https://www.npmjs.com/package/@taylorcjensen/pi-wolfram-renderer) | Show compact, expandable Wolfram Alpha MCP results in Pi. | [Guide](docs/ui.md) |

## Maps, finance and local tools

| npm package | Purpose | Setup |
| --- | --- | --- |
| [`@taylorcjensen/pi-apple-maps`](https://www.npmjs.com/package/@taylorcjensen/pi-apple-maps) | Search Apple Maps, look up places, reverse geocode and request directions from Pi on macOS. | [Guide](docs/tools.md) |
| [`@taylorcjensen/pi-finance`](https://www.npmjs.com/package/@taylorcjensen/pi-finance) | Fetch market quotes, historical charts and FRED economic data in Pi. | [Guide](docs/tools.md) |
| [`@taylorcjensen/pi-namecheck`](https://www.npmjs.com/package/@taylorcjensen/pi-namecheck) | Check domain name availability from the Pi terminal. | [Guide](docs/tools.md) |
| [`@taylorcjensen/pi-review-git`](https://www.npmjs.com/package/@taylorcjensen/pi-review-git) | Inspect staged changes, compare commits and read historical files with bounded Git tools for Pi. | [Guide](docs/review-git.md) |
| [`@taylorcjensen/pi-show-user`](https://www.npmjs.com/package/@taylorcjensen/pi-show-user) | Open requested files and links in local viewers or show images inline in Pi. | [Guide](docs/tools.md) |

## Automation and agent connections

| npm package | Purpose | Setup |
| --- | --- | --- |
| [`@taylorcjensen/pi-automations`](https://www.npmjs.com/package/@taylorcjensen/pi-automations) | Store and run prompt jobs in Pi, with optional macOS launchd scheduling and Discord notifications. | [Guide](docs/automation.md) |
| [`@taylorcjensen/pi-claw-acpx`](https://www.npmjs.com/package/@taylorcjensen/pi-claw-acpx) | Exchange messages between Pi and a trusted OpenClaw agent over SSH and ACP. | [Guide](docs/bridge.md) |

## Prompts, context and execution

| npm package | Purpose | Setup |
| --- | --- | --- |
| [`@taylorcjensen/pi-context`](https://www.npmjs.com/package/@taylorcjensen/pi-context) | Inspect Pi context usage and adjust the active context window for supported models. | [Guide](docs/platform.md) |
| [`@taylorcjensen/pi-keyrouter-subagents`](https://www.npmjs.com/package/@taylorcjensen/pi-keyrouter-subagents) | Register Keyrouter on foreground Pi subagents, with optional quota reporting. | [Guide](docs/platform.md) |
| [`@taylorcjensen/pi-long-session`](https://www.npmjs.com/package/@taylorcjensen/pi-long-session) | Add live context estimates and working-context guidance to Pi's context editing tools. | [Guide](docs/platform.md) |
| [`@taylorcjensen/pi-prompt-rules`](https://www.npmjs.com/package/@taylorcjensen/pi-prompt-rules) | Customize the default Pi system prompt opening and remove its default brevity preference. | [Guide](docs/platform.md) |
| [`@taylorcjensen/pi-skill-expand`](https://www.npmjs.com/package/@taylorcjensen/pi-skill-expand) | Expand inline shell expressions in Pi prompts, skills and templates with confirmation by default. | [Guide](docs/platform.md) |
| [`@taylorcjensen/pi-unified-exec-bridge`](https://www.npmjs.com/package/@taylorcjensen/pi-unified-exec-bridge) | Use pi-unified-exec with Pi's built-in Bash still available and explicit job-routing instructions. | [Guide](docs/platform.md) |

## Search, retrieval and services

| npm package | Purpose | Setup |
| --- | --- | --- |
| [`@taylorcjensen/pi-find-chat`](https://www.npmjs.com/package/@taylorcjensen/pi-find-chat) | Search, preview and query a local SQLite index of Pi sessions with optional local embeddings. | [Guide](docs/history.md) |
| [`@taylorcjensen/pi-notes-search`](https://www.npmjs.com/package/@taylorcjensen/pi-notes-search) | Search a local TiddlyWiki notebook by keyword and meaning from Pi. | [Guide](docs/services.md) |
| [`@taylorcjensen/pi-paperless`](https://www.npmjs.com/package/@taylorcjensen/pi-paperless) | Search and manage Paperless-ngx documents from Pi using your own server. | [Guide](docs/services.md) |
| [`@taylorcjensen/pi-read-dir-ls`](https://www.npmjs.com/package/@taylorcjensen/pi-read-dir-ls) | Extend Pi's read tool with bounded directory listings, raw web content and images. | [Guide](docs/web.md) |
| [`@taylorcjensen/pi-trakt-mcp`](https://www.npmjs.com/package/@taylorcjensen/pi-trakt-mcp) | Connect Pi to a shared Trakt MCP worker on demand using Intercom. | [Guide](docs/services.md) |
| [`@taylorcjensen/pi-web-search`](https://www.npmjs.com/package/@taylorcjensen/pi-web-search) | Search the web and code with Exa, summarize pages and extract documents, repositories and captions for Pi. | [Guide](docs/web.md) |

## Shell and data controls

| npm package | Purpose | Setup |
| --- | --- | --- |
| [`@taylorcjensen/pi-guardrails`](https://www.npmjs.com/package/@taylorcjensen/pi-guardrails) | Apply session-scoped file rules, command approvals and optional domain checks in Pi. Independent fork of @aliou/pi-guardrails. | [Guide](docs/guardrails.md) |
| [`@taylorcjensen/pi-redact`](https://www.npmjs.com/package/@taylorcjensen/pi-redact) | Redact matching terms from Pi model context and highlight them in displayed text. | [Guide](docs/security.md) |
| [`@taylorcjensen/pi-safe-rm`](https://www.npmjs.com/package/@taylorcjensen/pi-safe-rm) | Intercept simple rm commands in Pi's Bash tool and move files to a configured recovery directory. | [Guide](docs/security.md) |
| [`@taylorcjensen/pi-secrets-inject`](https://www.npmjs.com/package/@taylorcjensen/pi-secrets-inject) | Load named exports from a trusted private file into the Pi process, with manual reload. | [Guide](docs/security.md) |
| [`@taylorcjensen/pi-slopguard`](https://www.npmjs.com/package/@taylorcjensen/pi-slopguard) | Check package install commands in Pi's Bash tool with a configurable dependency checker. | [Guide](docs/security.md) |
| [`@taylorcjensen/pi-tirith-guard`](https://www.npmjs.com/package/@taylorcjensen/pi-tirith-guard) | Check Pi Bash commands with a configured Tirith executable before execution. | [Guide](docs/security.md) |

## Skills

| npm package | Purpose | Setup |
| --- | --- | --- |
| [`@taylorcjensen/pi-skills`](https://www.npmjs.com/package/@taylorcjensen/pi-skills) | Reusable Pi skills for research, writing, code review, production workflows and creative tools. | [Guide](docs/skills.md) |

## Build from source

Use Git and Node.js. The builder reads files from **the Git index**, not from the working tree. Stage only the public source you intend to distribute. [packages.json](packages.json) defines the independent packages, dependencies and included files.

For example, install the Git review tools directly from a fresh checkout:

```sh
git clone https://github.com/taylorcjensen/pi-toolkit.git
cd pi-toolkit
build=$(node scripts/build.mjs review-git)
pi install "$build/review-git"
```

Keep that directory in place. Pi loads local packages by path. Substitute a key from `packages.json` to build another package, or run `node scripts/build.mjs` without arguments to build all of them. For a package that lists `dependencies`, run `npm install --ignore-scripts` inside its generated directory before installing it in Pi.

The builder prints a new directory under `dist/`. It does not install dependencies or publish. Pi supplies its own SDK and TypeBox. Install each package's other dependencies from its generated manifest when testing outside Pi.

## Publish from GitHub Actions

The [publish workflow](.github/workflows/publish.yml) runs only on manual dispatch by the repository owner on `main`. It uses [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) with GitHub OIDC. It needs no npm token. A push, pull request or tag does not publish anything.

1. Update the versions in `packages.json` for every package whose contents changed, including shared helpers and guides. Stage the files and run `node scripts/release.mjs`. Inspect and test the generated archives. The release digest covers every package name, version and SHA-256 of its uncompressed tar, including file modes and headers. Gzip output can vary across platforms. The workflow separately compares the registry’s SHA-512 integrity with the exact compressed archive built on the runner.
2. Push the reviewed commit to `main`. Run **Actions → Publish to npm → Run workflow** with an empty digest to check the build without publishing. Compare the digest in the workflow log with your local result.
3. Run the workflow again with the **local** digest. It checks the whole set before publishing, skips versions that match npm exactly, and verifies each new upload after npm review.

If the workflow stops after an upload, check the package's **Versions** tab on npm. Do not submit a version again while its status is **Validating**. When each submitted version is public, you can run the workflow again with the same commit and digest to finish the release. If a version is still missing after an hour, [contact npm Support](https://www.npmjs.com/support). See [npm's review guidance](https://github.com/npm/cli/issues/9889#issuecomment-7637814576).

### Trust setup

Restrict the `npm-production` GitHub environment to the `main` branch. For each existing package, authorize this repository, environment and workflow for direct publishing. For example:

```sh
npm trust github @taylorcjensen/pi-skills --repo=taylorcjensen/pi-toolkit --file=publish.yml --env=npm-production --allow-publish
```

A new package must exist on npm before it can have a trusted publisher. For its first release, inspect the archive, then run `npm stage publish . --ignore-scripts --access public --tag latest` **inside the generated package directory**. Compare the staged SHA-1 with the result of `npm pack --ignore-scripts --pack-destination .. --json` before approval. Never pass a tarball path to npm when publishing: the registry can record it in `_from` and `_resolved`.

## License

[MIT](LICENSE) for original work. See [Guardrails](notices/guardrails.txt) for upstream attribution. The adapted [skill creator](skills/skill-creator/references/sources.md) includes its [Apache 2.0 license](skills/skill-creator/LICENSE.txt). No third-party services, models, credentials or device profiles are included.
