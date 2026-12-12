# Automations

Use the `automations` tool to store a prompt and run it in a new Pi process. Manual runs work without a scheduler. Calendar scheduling requires macOS and explicit opt-in. Use a Unix-like system, a compatible `pi` on `PATH`, and a provider that works without interactive sign-in. The CLI instructions also require Node.js and `tsx` on `PATH`.

**Only use trusted definitions and working directories.** The tool can write jobs and execute shell commands as your user. A run inherits the environment and loads normal Pi resources, including extensions and project instructions. `--no-session` does not limit tool access. Do not enable the tool in an untrusted session. Do not put secrets in prompts, command arguments, definitions, or settings.

## Try a manual run

1. Enable the `automations` extension in Pi.
2. Ask Pi to call `automations` with this input:

   ```json
   {
     "action": "add",
     "definition": {
       "version": 1,
       "name": "sample",
       "prompt": "Reply with OK. Do not use tools.",
       "schedule": { "Hour": 9, "Minute": 0 }
     }
   }
   ```

3. Check for `reconciliation: "launchd-off"` on a default installation. The definition is saved but not scheduled.
4. Use `{"action":"run","name":"sample"}`. This starts a real Pi request and can incur provider charges.
5. Use `{"action":"history","name":"sample"}` to inspect the result. Use `{"action":"remove","name":"sample"}` to remove the definition before you enable scheduling, unless you want it to run each day.

Use `list` for summaries and `get` with a name for a definition. Use `update` with `name` and `changes` to edit fields. Use `disable` or `enable` with a name to stop or resume runs. Disabled jobs also skip manual execution.

Definitions are `<agent>/automations/<name>.json`. The agent directory is `PI_CODING_AGENT_DIR` (absolute) or `~/.pi/agent`. Use lowercase letters, digits, and interior hyphens for names. A schedule is required even for manual runs. Use a calendar object or an array of them. Keys: `Month` (1–12), `Day` (1–31), `Weekday` (0–6), `Hour` (0–23), `Minute` (0–59). Unspecified fields are wildcards.

- Use an absolute `cwd` or `~/…` for consistent results. The default is the home directory. Set `model` to override the Pi default. Each `skills` entry names a local `<agent>/skills/<name>/SKILL.md`.
- `condition.command` runs under `/bin/sh -lc` before the overlap lock. Keep it safe to repeat. A nonzero exit or timeout skips Pi. `condition.timeoutSeconds` defaults to 60. Pi's `timeoutSeconds` defaults to 900.
- `once: true` disables a job after success. Sync to remove its remaining launch agent.
- Treat `~/.local/share/pi-automations` as sensitive. It holds locks, JSONL history, logs with process output, and launchd logs. Removing a job does not erase history. Set `options.automations.dataDir` to an absolute path to use a different location.
- Discord is off by default. To send a status and output or error excerpt to a trusted channel, supply `PI_AUTOMATIONS_DISCORD_WEBHOOK_URL` in the runner environment and set `notify.discord: true` in the definition. Delivery failure is logged separately. Optional `options.automations` keys: `discordWebhookEnv` (variable name only), `discordUsername` (default `Pi Automations`), `discordByDefault` (default `false`), `conditionShell` (executable that accepts `-lc`).

## Set up the CLI and optional macOS scheduling

1. Locate the installed toolkit directory that contains `extensions/automations/cli.ts`. Use `command -v` to locate `node`, `tsx`, and `pi`.
2. Create `<agent>/bin/pi-automations` as a private executable file (`chmod 700`). Replace the example paths below with absolute paths. Include the directories for all three commands. Do not overwrite an existing wrapper.

   ```sh
   #!/bin/sh
   set -eu
   umask 077
   export PATH="/absolute/path/to/bin:/usr/bin:/bin"
   exec tsx "/absolute/path/to/toolkit/extensions/automations/cli.ts" "$@"
   ```

   For a custom profile, export the same `PI_CODING_AGENT_DIR` and, if applicable, `PI_TOOLKIT_CONFIG` in the wrapper as in Pi. Use a separate `dataDir`, wrapper and `labelPrefix` for each profile. Make sure scheduled processes have the necessary provider access without an interactive shell.
3. Test `~/.pi/agent/bin/pi-automations validate /absolute/path/to/definition.json` with just the definition object. This prints the validated definition, not a run result. Use the actual wrapper path for custom profiles. `run <name>` executes a stored job.
4. **For scheduling only**, review all definitions and check `~/Library/LaunchAgents` for conflicts. Sync manages all matching `<labelPrefix>.<name>.plist` files, including removal of obsolete jobs. Choose a unique prefix with at least three dot-separated components. Merge this setting into `<agent>/pi-toolkit.json` or the file selected by `PI_TOOLKIT_CONFIG`:

   ```json
   { "options": { "automations": { "launchd": true, "labelPrefix": "local.pi-toolkit.automation" } } }
   ```

   If the wrapper is elsewhere, set `options.automations.entrypoint` to its absolute path. Restart Pi. With launchd enabled, **every tool mutation** reconciles all jobs. A definition change can persist even if reconciliation fails.
5. In your macOS GUI login, run `~/.pi/agent/bin/pi-automations sync --dry-run`. Review all adds, changes, and removals before you run `~/.pi/agent/bin/pi-automations sync`. The tool equivalents are `{"action":"sync","dryRun":true}` and `{"action":"sync"}`. Use `status` to compare the schedule with the loaded service. Identical plists are not reloaded by sync.
6. Before changing the prefix, uninstalling, or turning scheduling off, disable the scheduled jobs while launchd is still enabled. Check `status` and sync to remove pending jobs. Setting `launchd` to `false` alone does not unload installed agents. It blocks scheduled CLI runs, sync, and service inspection.
