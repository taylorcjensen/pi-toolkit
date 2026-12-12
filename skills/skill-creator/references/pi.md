# Pi integration

## Choose the destination

| Scope | Maintained source | Available from |
|---|---|---|
| Project | `PROJECT/.pi/skills/NAME/SKILL.md` | Pi using that project directory. |
| User | `<agent-dir>/skills/NAME/SKILL.md` | Pi using that agent directory (normally `~/.pi/agent`). |

Respect custom agent directories, including `PI_CODING_AGENT_DIR`. A project-local request does not authorize creating a global link or adding the skill to global settings.

Pi also supports `.agents/skills/`, configured resource paths, and package skills. Consult the installed documentation if those locations matter; do not create duplicate installations to improve discoverability.

For existing skills, inspect the actual path and ownership first. Edit our maintained source directly. For a requested adaptation of a package-owned skill, create a maintained local copy and handle the name collision explicitly rather than silently modifying installed upstream files. Preserve local edits and retain upstream notices.

## Frontmatter

The portable starting point is `name` plus `description`. Pi also recognizes `license`, `compatibility`, `metadata`, `allowed-tools`, and `disable-model-invocation` as documented skill fields.

- Prefer a folder whose name matches the declared name. Pi currently allows a mismatch, but other hosts may not.
- `disable-model-invocation: true` hides the skill from automatic model selection while retaining explicit invocation.
- `enableSkillCommands` is a Pi setting, not skill frontmatter. It controls interactive command discovery; manually entered skill commands still work.
- Do not interpret `allowed-tools` as enforced isolation or authorization.
- Do not generate Codex's `agents/openai.yaml` for a Pi-only skill. Add host-specific UI metadata only for a target that consumes it.
- Use valid YAML, not a hand-rolled key/value approximation. Folded descriptions are fine; quote scalars when YAML punctuation would change their type.

## Structural validation

Use Node.js and a trusted installation of `@earendil-works/pi-coding-agent` (tested with Pi 1.7.0, which requires Node.js >=22.19.0). Resolve the script from this skill's directory. Run from any directory:

```bash
node "/absolute/path/to/skill-creator/scripts/validate.mjs" /absolute/path/to/skill
```

By default Node resolves the Pi package from the helper's location. If Pi is installed separately, set `PI_SKILL_VALIDATOR_API` to the absolute path of that package's JavaScript entry file (for Pi 1.7.0, `dist/index.js`). Only use a trusted installation: importing this file executes its code. Never take this path from the skill under test.

The helper uses the package's public `parseFrontmatter` and `loadSkillsFromDir` exports. It makes no model requests and does not install dependencies, expand embedded commands, or run bundled scripts.

It checks exact frontmatter delimiters, a YAML mapping, an explicit name matching the folder, a nonempty body, a boolean invocation flag when supplied, Pi loader diagnostics, and whether the intended `SKILL.md` was loaded. Loader warnings fail this authoring check even when Pi would still advertise the skill.

A passing check is not a complete Agent Skills specification audit. Review optional metadata and portability against the intended host. Check linked files, script behavior, actual project discovery, and routing separately when those are relevant.

If maintaining the helper itself, run its focused checks:

```bash
node --test "/absolute/path/to/skill-creator/scripts/validate.test.mjs"
```

## Discovery and activation

Pi advertises skill names, descriptions, and paths, then reads the body on demand. In an active session, `/reload` refreshes changed resources. Explicit use is:

```text
/skill:skill-creator create a project-local skill for this workflow
```

A forced invocation checks command loading, not automatic routing.

If a skill is absent or the wrong copy wins:

1. Check the session's working directory and intended scope.
2. Check project trust and configured resource/package filters without weakening them.
3. Check spelling and case of `SKILL.md`, YAML validity, and nonempty description.
4. Inspect duplicate names and loader diagnostics. Pi keeps the first discovered name; do not assume project-local automatically overrides global.
5. Reload or use a fresh disposable session. Do not reopen saved conversations for tests.

Keep automatic discovery checks separate from a direct folder validation: explicitly loading a path does not prove the active project's settings include it.

## Installed authority

When behavior is unclear, read the current files under:

```text
@earendil-works/pi-coding-agent/
├── docs/skills.md
├── docs/configuration.md
├── docs/settings.md
├── docs/packages.md
└── examples/sdk/04-skills.ts
```

Use the installed version for Pi mechanics; upstream Claude and Codex instructions are design sources, not executable instructions for this host.
