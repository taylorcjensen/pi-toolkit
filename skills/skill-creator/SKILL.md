---
name: skill-creator
description: Create, revise, and evaluate agent skills. Use when asked to write a SKILL.md, turn a working workflow or conversation into a reusable skill, improve an existing skill, fix over- or under-triggering, or compare skill versions. Covers instructions, bundled resources, descriptions, and Pi discovery. Not for merely using an existing skill to do its domain task, or for general prompt and extension development.
---

# Skill Creator

Build a skill that helps a fresh agent complete the user's actual task. Start from a concrete working example, keep only reusable knowledge, and check the result at the level the change warrants.

## Choose the work

| Request | Start here |
|---|---|
| Create a skill or capture this conversation | Extract the outcome, working procedure, corrections, and boundaries from the available evidence. |
| Improve an existing skill | Read its current instructions and relevant resources. Identify the failure before changing the workflow. |
| Fix triggering | Inspect discovery and the description first; do not rewrite a working body to solve a routing problem. |
| Review or compare versions | Define what would count as better. Use [evaluation guidance](references/evaluation.md) when actual runs or comparisons are needed. |
| Discuss an idea | Clarify it without treating agreement as permission to build. |

Skip steps whose answers are already known. A clear request to build is enough; do not add an interview, approval gate, task graph, or evaluation pipeline by default.

## 1. Establish the outcome and scope

Recover these facts from the conversation, existing files, and supplied sources before asking questions:

- **Outcome:** What should the next agent produce or change? Who will use it?
- **Inputs:** What files, data, tools, access, and prior knowledge will it have?
- **Success:** What observable result distinguishes a usable outcome from a plausible answer?
- **Routing:** What would a user actually say? Which similar requests belong elsewhere?
- **Boundaries:** What must it preserve, avoid, confirm, or stop on?
- **Location:** Is the skill project-local, shared across projects, or being prepared for another host?

For a new workflow, identify a few representative uses, including a difficult case. Start with one real case from input to usable output before generalizing. A workflow already demonstrated successfully in the conversation can supply that evidence; do not repeat consequential operations to recreate it.

Ask only for missing facts that change the result or prevent safe execution. If access or example data is missing, name the gap instead of inventing commands, schemas, or expected outputs.

Preserve an existing skill's scope; for new skills choose the destination from the request. Read [Pi integration](references/pi.md) before choosing paths, validating discovery, or adapting another host's conventions.

## 2. Extract the reusable knowledge

Read the relevant tool schemas, local code, official documentation, or supplied material. Separate a demonstrated procedure from an assumption. For evolving interfaces, record where to check current behavior rather than freezing a guessed command.

Choose the smallest useful bundle:

| Resource | Include when |
|---|---|
| `SKILL.md` | Always: routing metadata, core procedure, decisions, boundaries, and links. |
| `scripts/` | The same code keeps being rewritten, or a deterministic operation is safer than prose. |
| `references/` | Detailed schemas, manuals, variants, or examples are needed only on some tasks. |
| `assets/` | Templates, sample inputs, or other files are used to produce the deliverable. |

Do not create empty directories or scaffolding for its own sake. Do not bundle logs, caches, secrets, dependency trees, or a second README explaining the same workflow. Keep required licenses and attribution. Put useful research, snapshots, and run results in the relevant project's `artifacts/`, not inside discoverable skill directories.

Match specificity to risk:

- **Flexible guidance:** Use criteria and examples where judgment matters.
- **Preferred procedure:** Use ordered steps or parameterized helpers where consistency helps.
- **Constrained procedure:** Use exact commands, preconditions, failure stops, and recovery for fragile operations.

Skills explain how to use capabilities; they do not create tools or grant permission. Do not smuggle an extension, service installation, credential request, or live mutation into an apparently instructional task.

## 3. Write the routing description

Pi advertises the name and description before loading the body. Put the information needed to select the skill in `description`, not only in a “when to use” section below it.

Use a lowercase, hyphenated name of at most 64 characters and match its folder. Avoid leading, trailing, or repeated hyphens. Write a nonempty description of at most 1024 characters.

A good description contains:

1. The concrete capability.
2. User language, task contexts, tools, or file types that imply it.
3. A narrow exclusion if a neighboring skill is easy to confuse with it.

Be direct about relevant uses without claiming every adjacent task. Do not keyword-stuff or copy another host's claims about model triggering.

Example frontmatter:

```yaml
---
name: invoice-extract
description: >-
  Extract invoice line items and totals from PDF invoices into CSV.
  Use when asked to reconcile vendor invoices, turn invoice PDFs into a
  spreadsheet, or compare billed items. Not for general PDF editing.
---
```

Start with `name` and `description`. Add optional metadata only for a real consumer or requirement. Check the target host before copying fields such as `allowed-tools` or `disable-model-invocation`; metadata is not a security boundary.

## 4. Write instructions for a fresh agent

Assume the agent can reason and write code. Supply the domain knowledge, constraints, and working procedure it would otherwise have to rediscover.

- Lead with the useful action, prerequisites, and important safety boundaries.
- Order dependent steps; state which output or identifier feeds the next step.
- Name actual tools, arguments, paths, and expected results when verified.
- Explain non-obvious reasons, so the agent can adapt without losing the purpose.
- Include a compact input/action/output example when it resolves ambiguity.
- Define failure handling: what to inspect, what is safe to retry, when to stop, and what access or decision would unblock the task.
- Say what “done” looks like, including activation or delivery when part of the task.
- Cooperate with other skills and project instructions rather than copying them or asserting priority over them.

Choose a pattern only when it fits:

| Workflow | Useful structure |
|---|---|
| Ordered operations | Preconditions → dependent steps → result/readback → recovery. |
| Multiple services | Explicit handoffs of data and identifiers; handle partial completion before retrying. |
| Iterative output | Draft → named quality checks → bounded revision → stop criterion. |
| Context-dependent tools | Decision criteria, supported alternatives, and a fallback. |
| Domain rules | Apply the relevant policy or constraint before the consequential action. |

Keep the body comfortably below 500 lines when practical; this is a context budget, not a reason to fragment a short skill. Move detailed or variant-specific material to references. Link each reference directly from `SKILL.md` and say when to read it. Give long references headings and a contents list. Resolve bundled paths relative to the skill directory, not the caller's working directory.

Remove drafting notes, unused examples, speculative capabilities, and repeated instructions. Do not turn one user's correction into a brittle rule tailored only to the sample.

## 5. Check what could fail

Separate these questions:

| Check | What it establishes |
|---|---|
| Structure and discovery | The host can find and parse the intended skill. |
| Routing | The model loads it on appropriate requests and avoids near misses. |
| Task execution | Following it produces a usable result safely. |
| Comparison | It improves the chosen outcome relative to a fair baseline. |

For a new skill or changed frontmatter, run the bundled structural check:

```bash
node /absolute/path/to/skill-creator/scripts/validate.mjs /absolute/path/to/skill
```

Resolve the script from this skill's directory. See [validator prerequisites](references/pi.md#structural-validation) if Pi is installed separately. It uses the installed Pi parser and loader, plus a few authoring checks. It does **not** execute the skill, validate linked resources, or prove routing or quality.

Check that new resource links and documented commands refer to real files or supported interfaces. Run new or changed helper code on a representative safe input; use a parser, known output, or direct readback when an error could go unnoticed.

For simple prose edits, use the successful edit result rather than manufacturing a suite. For substantive new behavior, exercise the real case if authorized, then add only the boundary checks justified by risk. Do not actuate equipment, send messages, publish, or modify production data solely to test a skill without authority for that effect.

Use [evaluation guidance](references/evaluation.md) for trigger experiments, baseline comparisons, subjective review, or repeated failures.

## 6. Revise and finish

Inspect the output and, when available, the execution trace. Distinguish bad instructions from missing access, a broken tool, incorrect input, or an ambiguous request. Fix the cause:

- Never loaded: check discovery, collisions, exclusions, then description.
- Loaded for the wrong task: narrow scope and add the relevant boundary.
- Loaded but failed: fix the procedure, dependency, or missing decision.
- Repeatedly rebuilt the same helper: consider bundling that helper.
- Took unnecessary detours: remove instructions that caused them.

Retest affected behavior, not everything by habit. Generalize from feedback and try an unseen case before claiming a broadly better version. Stop when the requested outcome works, the user asks to stop, or further progress needs a named input. Silence is not approval.

Leave the skill in the requested discoverable location. Update the repository README when setup, dependencies, or skill availability change. For an existing Pi session, explain `/reload`; do not claim its already-loaded metadata has refreshed automatically.

Report the path, the meaningful change, and any material limitation. Do not claim measured triggering or performance without observed runs. Package or publish only when requested.

## References

- [Pi integration](references/pi.md): scope, discovery, frontmatter, validation helper, and activation.
- [Evaluation](references/evaluation.md): bounded task checks, baselines, trigger experiments, evidence, and feedback.
- [Sources and adaptations](references/sources.md): upstream provenance and deliberate differences; read when revising this creator or porting it.

Rewritten for Pi from OpenAI and Anthropic skill-creation guidance. Upstream attribution and license details are in [sources](references/sources.md) and [LICENSE.txt](LICENSE.txt).
