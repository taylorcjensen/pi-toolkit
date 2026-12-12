# Evaluate a skill

Use this when behavior is uncertain, triggering is wrong, a helper changed, or the user wants evidence that one version is better. A minor wording edit does not need a benchmark.

## Contents

- [Choose the evidence](#choose-the-evidence)
- [Run a task check](#run-a-task-check)
- [Compare versions fairly](#compare-versions-fairly)
- [Check automatic triggering](#check-automatic-triggering)
- [Review and revise](#review-and-revise)

## Choose the evidence

Write down the question before choosing the machinery.

| Question | Smallest useful evidence |
|---|---|
| Is the YAML valid and loadable? | Bundled validator and relevant discovery diagnostics. |
| Does the procedure work? | A representative authorized task with an independently checkable result. |
| Does the output suit the user? | The actual output and specific human feedback. |
| Is a revision better? | Candidate and baseline on equivalent inputs, evaluated against the same criteria. |
| Does it trigger correctly? | Fresh prompts with the skill advertised normally and observed load behavior. |

Choose a stopping point before repeated runs: the cases to try, the uncertainty they address, and a bounded time or run budget. Do not launch a large model experiment just because upstream provides scripts.

Use a durable workspace such as `PROJECT/artifacts/skill-NAME-evaluation-DATE/`. Keep candidate and baseline snapshots, input fixtures, actual prompts, outputs, and useful traces there. Do not place snapshots under `.pi/skills/`, where they can collide with the live skill.

## Run a task check

Start with a realistic request, not a prompt that recites the desired solution. Use representative files and record the expected outcome before seeing the answer.

For example, an invoice extraction case might require:

- A CSV that a CSV parser can read.
- Every source line item represented with its identifier intact.
- Totals consistent with an independently computed result.
- A clear warning for unreadable source fields rather than invented values.
- No overwrite of the supplied invoice.

Use deterministic checks for facts and file structure. Use human judgment for style, usability, and design. “Looks good” is not a substitute for a parser; a parser cannot decide whether prose suits its audience.

Run in a fresh, disposable context when independence matters. A same-session walkthrough is still useful, but label it a smoke check: the author knows the intended workflow and has context the next agent may lack.

Never treat an evaluation prompt as expanded authority. Use safe fixture copies, read-only operations, or a dry run when needed. Do not create test deployments or automated suites for live automations unless explicitly requested.

A simple record is enough; do not build a schema system unless a consumer needs one:

```json
{
  "case": "invoice-with-unreadable-field",
  "prompt": "Please turn this vendor invoice into a CSV for reconciliation.",
  "inputs": ["inputs/invoice.pdf"],
  "expected": ["Every legible line item is present", "Unreadable values are flagged"],
  "checks": [
    {
      "criterion": "Every legible line item is present",
      "status": "not-run",
      "evidence": null
    }
  ]
}
```

Record pass, fail, blocked, or not-run separately. Cite the actual file, parser result, readback, or trace that supports a grade; the agent saying it succeeded is not evidence.

## Compare versions fairly

For a new skill, use a no-skill baseline. For an update, preserve the previous version and compare against that version. State which baseline was used and keep it fixed for the comparison.

Hold the prompt, input files, model, tools, permissions, and relevant settings constant. Isolate outputs so neither run reads the other's work.

A no-skill baseline must neither advertise nor load the candidate, and must not inherit the author's conversation. An old-version run must not accidentally discover the new version as well. If isolation cannot be established, describe the comparison as informal rather than reporting a controlled improvement.

Use Pi-native execution when runs are justified; do not assume `claude -p`, Claude-specific stream events, or another vendor's model names. For SDK or CLI isolation, consult the installed Pi documentation before constructing a runner.

For independent comparisons, specify the skill version, evidence question, permitted effects and output directory.

Inspect process as well as output:

- Did the agent actually read the intended skill?
- Which user corrections or unnecessary detours disappeared?
- Did an assertion pass equally without the skill, making it uninformative?
- Did a failure come from the skill or from missing access/tool errors?
- Did quality improve at the expense of extra time, calls, or tokens?

Record only metrics the runtime actually supplies. Missing usage or duration is unknown, not zero. For numeric comparisons or statistics, use a computation tool rather than mental arithmetic. Small samples and variable runs do not justify broad performance claims.

For subjective comparisons, hide which output came from which version when practical. Supply a rubric based on the user's goal, allow ties, and explain the preference with evidence from the outputs.

## Check automatic triggering

First verify discovery. Then build realistic positive requests and close negative cases:

| Kind | Example for an invoice-extraction skill |
|---|---|
| Direct positive | “Extract the line items from this invoice PDF into CSV.” |
| Paraphrased positive | “Can you put these vendor bills into a spreadsheet so I can reconcile them?” |
| Near-miss negative | “Rotate the pages in this invoice PDF.” |
| Neighboring workflow | “Draft an email disputing this invoice.” |

Include different phrasing and complexity, plus cases where adjacent skills compete. Do not make every positive name the skill or every negative obviously unrelated. If a boundary is genuinely ambiguous, resolve the intended scope before scoring.

For an observed trigger run:

1. Advertise the candidate through normal discovery with the relevant competing skills.
2. Use a fresh context and the natural task prompt. Do not force `/skill:NAME` or tell the model to read its file.
3. Observe the actual skill load/read in the trace.
4. Record whether it loaded, whether that was appropriate, and any blocking error.

Asking an agent “Would you use this skill?” or classifying descriptions is a design review, not a measured trigger test. Forced invocation tests execution, not selection. A current conversation that already contains the skill body cannot measure fresh automatic loading.

Change the description to address observed misses or false positives without broadening its mandate. Keep the working body unchanged unless the task behavior also needs repair.

For a substantial optimization effort, separate development prompts from a held-out final set. Use development results to choose wording; evaluate the final candidate on held-out prompts afterward. Once those prompts influence a revision, they are no longer unseen tests. Avoid optimizing against the same tiny set until it appears perfect.

## Review and revise

Show the output or summarize the specific evidence the user needs to judge. For requested browser-readable evaluation reports, follow the requested format; open them only when explicitly asked. Do not install or launch the upstream HTML viewer by default.

Ask for feedback where human judgment matters, not as a ritual after an obvious fix. Empty feedback or silence does not mean approval.

Convert the observed failure into a general correction:

- Missing prerequisite → state the prerequisite and the unblock path.
- Wrong branch → make the decision criterion explicit.
- Repeated hand-written utility → consider a bundled helper.
- Correct but wasteful execution → remove the instruction causing the detour.
- Example-specific success → try a different case before claiming generality.

Rerun the affected cases after revision. Stop when the requested outcome is supported, the user stops the work, the budget is reached, or a concrete blocker prevents progress. Report what was observed and what remains untested.
