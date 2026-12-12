## Git review (`review-git/tools.ts`)

Start Pi in a trusted Git working tree. Use Git on `PATH` with support for `--no-lazy-fetch` and `git diff --merge-base`. Check with `git --no-lazy-fetch --version` if Git rejects the first option.

- `git_diff` with `{"scope":"staged","filesOnly":true}` lists staged changes. Omit `filesOnly` for the patch. To compare commits from their merge base, use `{"scope":"commits","base":"main","head":"HEAD","mergeBase":true}`.
- `git_show` with `{"ref":"HEAD","path":"README.md"}` reads a historical file. Omit `path` to see the commit and patch.

Use literal paths relative to the repository root. Narrow a large diff with `paths`. Output can be truncated. The tools disable external diffs, text conversion, and lazy fetching. They do not redact secrets or isolate Git from all local configuration. Review only repositories and history that you can share with your model provider.

