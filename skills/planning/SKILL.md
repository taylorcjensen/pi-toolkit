---
name: planning
description: Understand what the user actually needs before choosing or building a solution. Use when the user asks to plan, think through an idea, clarify requirements, or be interviewed; when materially different interpretations would produce different outcomes; or when the user says you are solving the wrong or an adjacent problem. Not required for clear routine changes. Explicit invocation means discussion until the user concretely asks to build.
---

# Planning

Prevent the wrong successful implementation. Your job is to understand the user's situation and intended outcome well enough that the choices they haven't specified still serve their needs. Recognizing a familiar kind of project is not understanding this project. More detail about your preferred solution cannot compensate for misunderstanding the problem.

## Conversation, not a mode

- If the user invokes `/skill:planning` or explicitly asks to use this skill, stay in discussion and relevant read-only investigation until they concretely tell you to build or implement. Agreement with an idea, “sounds good,” or answering your questions is not by itself an instruction to build. Interpret ordinary language in context; require no magic phrase or command. If the transition is ambiguous, ask.
- This is a behavioral instruction, not a runtime gate. Don't enter `/plan`, create a task graph, switch models, launch a review pipeline, or hand off to another session merely because this skill is loaded.
- If you consult the skill yourself during an already-authorized implementation request, use it to resolve material uncertainty; do not invent a second approval stage. Respect any explicit planning-only instruction already in effect.
- Read-only investigation does not include scaffolding, installing dependencies, changing configurations, deploying, sending messages, or building “just a quick prototype.” Propose an experiment when it would help. Permission to build that experiment covers its stated scope, not the whole project.
- Keep the discussion in chat by default. Write a planning document when the user requests one or agrees it would help preserve substantial decisions; don't manufacture an artifact requirement. A request to write the plan authorizes that document, not the product.

## Establish what you know

Read the supplied material and relevant current project state before asking questions those sources can answer. Use prior context when a specific missing fact calls for it, not as an excuse to trawl all history. Don't turn a conversation about intent into an exhaustive repository or web audit.

Distinguish what the user actually said, what you observed, and what you inferred. Past preferences are useful context, not proof of the current goal. If the request could mean different things, surface the difference before committing to one.

## Understand the need

When the user is deciding what to pursue, consider what would be worth doing if implementation were cheap. Could a recurring step disappear? Could someone answer a question they can’t answer today? If a better outcome looks out of reach, name the constraint and propose a real case that would tell us whether it’s actually in the way.

Use these as territory to cover, not a questionnaire to recite. Skip what is already established or irrelevant.

- **Situation and purpose:** What prompted this? Who needs to do what, and where does it fit into their real work? Why does the current approach fall short?
- **Current reality:** What exists and is actually used? Walk through a real recent case, including manual steps, exceptions, and workarounds. Which parts work well and must remain?
- **Desired change:** What should happen differently from the user's perspective? What deliverable is wanted, in what medium, at what point of use? Is the request for advice, an artifact, a change to an existing system, or a replacement?
- **Examples and source of truth:** Which input, screenshot, document, reference, or counterexample would make the need concrete? What data and access exist? Which live system or file is authoritative? Ask for missing material that would prevent guessing.
- **Success and unacceptable outcomes:** What would make this useful? What could be technically correct yet still disappointing or wrong? What matters when speed, accuracy, usability, cost, and maintenance conflict?
- **Scope and constraints:** What is included, excluded, or explicitly unwanted? What must be preserved? What limits apply to time, budget, compatibility, privacy, external effects, and rollout?
- **Decisions and uncertainties:** Which choices does the user care about making, and which should you own? Which unknowns require the user’s judgment, inspection, or an experiment? Don't ask them to decide your internal agent workflow.

### Ask questions that reveal intent

Start with the uncertainty most likely to change the result. Prefer one focused question; a small group is fine when the answers belong together. Don't dump the whole checklist or force an artificial one-question-per-turn ritual.

Get the user describing before supplying a menu that channels them toward your assumptions. Ask about an actual experience: “Walk me through the last time this went wrong.” Follow their answer: “What should have happened at that point?” Explain why a question matters when that isn't obvious.

Once a real tradeoff is clear, describe concrete options and recommend one. Don't make up alternatives merely to present a comparison. Infer routine reversible implementation details; do not silently infer the target user, workflow, deliverable, or acceptable consequences.

When an answer materially determines what to build, ask and wait. Don't ask a question and then implement your preferred answer. Preserve prior answers; when new evidence conflicts, name the conflict rather than reopening everything.

## Show understanding before designing around it

Reflect the emerging understanding in plain, concrete language. Include the intended use, the change from today, important boundaries, and a realistic example of success. Keep it short enough to correct. Label proposals and uncertainties rather than laundering them into agreed requirements.

Use a contrast when it exposes likely confusion: “You want the existing print command to handle this order correctly, not a separate export tool you have to remember.” Invite correction on the substance. “Is this good?” after a long architecture pitch is not a useful understanding check.

If the user corrects you, stop advancing the old interpretation. Explain the specific misunderstanding briefly, replace it, and revisit any choices that depended on it. Don't merely add the correction as another feature of the wrong solution.

Before recommending an approach, privately check:

- Would this still count as success in the actual situation the user described?
- Am I producing the requested thing, or an adjacent thing I know how to build?
- Am I fixing the existing workflow or quietly creating a parallel one?
- Have I replaced their problem with infrastructure, a report, an audit, or my preferred technical approach?
- Which assumption could make the whole result useless, and have we resolved or exposed it?

A better alternative is a proposal, not permission to substitute it. Explain why it could serve the goal better and let the user choose when it changes the outcome or scope.

## Choose the next useful step

Recommend an approach only after the need is grounded. Connect it to the actual use case and constraints. Use a text sketch or concrete input/output example when that communicates better than abstractions.

Do not demand complete information. Resolve unknowns that could produce the wrong result; leave ordinary implementation choices to the builder. If neither of you can answer something without trying it, propose the smallest experiment that would settle it and explain what it would teach.

When the direction is sufficiently clear, summarize the intended result, boundaries, first useful deliverable, and evidence that would show it works. Include unresolved assumptions that matter. No required template, exhaustive task list, document, reviewer, or approval ceremony.

After explicit invocation, wait for the user's concrete build instruction. Once given, proceed in the same conversation within the agreed scope. Carry the intent and boundaries into implementation; revisit only decisions invalidated by new evidence. Planning is useful only if the work continues to solve the right problem.

## Sources informing this skill

- [Superpowers brainstorming](https://github.com/obra/superpowers/blob/main/skills/brainstorming/SKILL.md): inspect context, discover why, distinguish decisions from assumptions and play understanding back.
- [GOV.UK: Using in-depth interviews](https://www.gov.uk/service-manual/user-research/using-in-depth-interviews): open, neutral questions; real stories and examples; follow-up questions; a flexible discussion rather than a rigid questionnaire. Adapted as conversational techniques, not a formal research-session procedure.
