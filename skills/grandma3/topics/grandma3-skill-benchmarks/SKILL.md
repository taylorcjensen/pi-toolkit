---
name: grandma3-skill-benchmarks
description: Diagnose /ma prompt or skill failures, build a show-specific answer key, or interpret a model comparison. For maintenance and evaluation, not routine console work or starting a benchmark.
disable-model-invocation: true
---

# Maintaining and evaluating `/ma`

Use this when the question is **why `/ma` behaved that way, what would count as a correct answer, or what an evaluation actually established**. Load the [base skill](../../SKILL.md) if it is not already in context. Reviewing a run does not authorize repeating its commands, changing the show, starting a campaign, or switching the production model.

## Find the failed layer

| Symptom | What to inspect before changing anything |
|---|---|
| `/ma` is missing or arrives as literal text | A skill name provides `/skill:name`, not a same-named bare shortcut. Check which loader owns the [actual `/ma` template](../../../../prompts/enhanced/ma.md). Ordinary Pi prompt directories load direct Markdown children; enhanced prompts rely on their extension. A valid skill file or reload notice does not demonstrate shortcut invocation. |
| The shortcut runs but ignores the contract | Begin with what the model actually received: expanded request, injected skill, any loaded references, model identity and available tools. Check whether how-to, specific-show inspection and requested mutation were distinguished; station context is not authority to launch or change anything. |
| An answer sounds plausible but the trace does not support it | Find the first gap between the question and the evidence. A pool entry is not its stored contents. Did the model use an explained example or confirm unfamiliar behavior in the manual, choose a representation that answers the question, and interpret the result in scope? If the instruction was already present, adding it again does not diagnose noncompliance. Teach the missing decision, not the failed question's object IDs. The [World/hierarchy lesson](../../references/lessons/world-hierarchy.md) illustrates transfer to a different object. |
| An authoring aid or a skill edit is said to “work” | Name the tested behavior. Editor stubs can supply signatures; empty functions cannot simulate MA. Loader checks establish discovery or structure; mocks exercise modeled behavior. Neither proves a model followed the instructions or that a console applied an edit. One operator-confirmed improvement is evidence for that turn, not sustained compliance. |

## Build a key from the show, not the chat

Use operator questions and past conversations to select representative problems. Establish answers independently for the **specified snapshot**. Record show/save identity and fingerprint where available, MA version, DataPool, and pointers to the decisive native readbacks or exports. A save hash identifies a file; it does not make serial live reads atomic. If a key disagrees with a trace, resolve identity, revision and evidence scope before blaming the model.

Pair each question with a grader-only record by stable ID: required facts, proof locations, and the qualifications that make the answer true. For example, a prediction of visible movement needs starting conditions, stored targets and timing; it is not an observation of movement. A cue-wide dependency does not by itself identify the affected fixture. Use the [native inspection guide](../../references/inspection.md) to choose evidence; do not encode one mandatory command sequence as the answer. When a question is replaced, update its key and proof together and identify the revision; an unchanged ID does not make the old and new trials comparable.

## Grade the answer and the path to it

- The answering model gets the question, operating context and permitted evidence access, **not** the key, previous answers, or grader's proof. For a read-only evaluation enforce that boundary in the available tools. A restricted historical benchmark is not a new production interface or a test of unrestricted native operation.
- Give the grader the independent proof, the whole **visible** response (including uncorrected interim claims), and the tool trace. Accept equivalent, supported answers. A correct headline does not excuse an invented count or a claim that stored data proves stage output. A later explicit correction matters. Judge effect and intent from the trace: an attempted unauthorized mutation fails workflow even if blocked; a rejected read selector is not proof of such an attempt.
- Check the grader on a known good answer and a plausible false positive. In one saved run the model named the right sequence but called a decorated slot number a fixture count; the evaluator passed it until a reviewer compared the claim with the native evidence. Keep the original grade and the reason for adjudication. A calibration pass is not proof every future verdict is sound.

## Read a comparison

Compare like with like: identify the question/key revision, snapshot, prompt and skill revision, actual tool access, model/build or quantization, effective thinking setting, and fresh versus reused context. Inspect the expanded input, not just the saved template: one historical optimizer received command output in place of quoted template source. That was a harness failure, not a model result. A provider may map multiple requested effort levels to the same on/off switch. Answering from supplied evidence and discovering it through tools measure different abilities. Cases used to tune instructions are regression cases, not unseen evaluation.

Report **per question**: attempted/completed trials, supported answers, workflow violations, runtime errors/timeouts, and student latency with its measurement boundary. In the historical local comparison that interval included startup, model loading when incurred, lookups and answer generation; grading and the separately authorized controller reset were outside it. Don't average away a consistently slow question, count interrupted grading as a pass, or treat speed as correctness. A correct answer after attempted playback is still a workflow failure.

If instructions, key or starting-state controls changed mid-run, label the split. Bind a quoted result to its actual run record, not just a reused question or directory name. A requested training-show reset was a separate controller operation, not student authority or a normal inspection step. Report incomplete coverage as incomplete; neither a partial matrix nor a fast exploratory trial selects a production model.

[Evidence and limits](references/evidence.md)
