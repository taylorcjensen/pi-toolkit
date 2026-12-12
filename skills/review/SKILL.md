---
name: review
description: Review a concrete code, configuration, or documentation change for correctness, regressions, security risks, and missing tests or checks. Use for diff, commit, pull request, pre-merge, or follow-up reviews. Return evidence-backed feedback without implementing fixes. Not for general explanation, proofreading, or open-ended audits.
---

# Review a change

1. Start with the exact diff, ref, or files and the intended behavior. Use the supplied acceptance criteria and project contracts. If the scope or expected behavior is materially unclear, name the gap instead of guessing. Use `git_diff` and `git_show` if available to inspect the exact staged or committed change and baseline. Ask the caller for unstaged or untracked changes if you cannot inspect them directly. Use current files for context, not as a substitute for the assigned revision. Read surrounding code, callers, or documentation when a finding depends on them.
2. Look for reachable failures first: incorrect behavior, regressions, security risks, and missing checks that could let a real failure slip through. Flag complexity only when it creates a concrete maintenance or behavior risk. Skip style nits and unrelated improvements.
3. Reuse test evidence for the same revision. If you have execution tools, run safe, focused checks only to verify a finding, close a meaningful coverage gap, or check changed behavior. Avoid altering the worktree or live state. Distinguish an introduced regression from a pre-existing issue; check the unchanged baseline when that distinction is uncertain and matters. If you lack a necessary diff or cannot run a useful check, ask the caller or supervisor to supply it. For a check, name the revision and what the result would confirm. Interpret the result yourself and report any remaining verification gap.
4. On follow-up, review the accepted fixes and the behavior they could affect, not the entire project again.

Report findings in severity order: **blocker** (must not proceed), **fix** (actionable issue to correct), or **optional** (concrete improvement that need not hold the change). For each, give `path:line` when available, the evidence or condition that makes it reachable, the impact, and the smallest useful correction. Then state checks performed, material gaps, and a verdict: **blocked**, **ready**, or **ready with notes**. Honor an explicit output format. If there are no material findings, say so rather than inventing one. A review verdict is not permission to publish or deploy.
