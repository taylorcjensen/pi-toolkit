# Sources and adaptations

Adapted for Pi on 2026-11-29. This is a rewritten synthesis, not an unmodified upstream installation.

## Requested sources

| Source | Reviewed revision | Used here |
|---|---|---|
| [OpenAI skill-creator](https://github.com/openai/skills/blob/49f948faa9258a0c61caceaf225e179651397431/skills/.system/skill-creator/SKILL.md) | `49f948faa9258a0c61caceaf225e179651397431` | Concise context, degrees of freedom, concrete examples, reusable resources, progressive disclosure, and structural validation. |
| [Anthropic skill-creator](https://github.com/anthropics/skills/blob/e4bb5d960d87126ff3b3a8af1a104b7db67560ba/skills/skill-creator/SKILL.md) | `e4bb5d960d87126ff3b3a8af1a104b7db67560ba` | Intent capture, realistic task cases, baseline comparisons, evidence-based grading, human feedback, generalization, and trigger evaluation. |
| [The Complete Guide to Building Skills for Claude](https://resources.anthropic.com/hubfs/The-Complete-Guide-to-Building-Skill-for-Claude.pdf) | Retrieved 2026-11-29 | Use-case-first design, one challenging case before expansion, skill/tool separation, composability, workflow patterns, and troubleshooting. |

The PDF's design and testing guidance is in chapters 1–3 and 5. Its product interfaces and distribution notes are host-specific and time-sensitive, not Pi configuration guidance.

## Deliberate adaptations

- Resolve the validator relative to this skill; allow separate Pi installations.
- Use the installed Pi documentation and parser for loading behavior. Do not copy Codex UI metadata or Claude CLI assumptions.
- Start from a working case and use proportional checks. Creation is not permission for mandatory parallel baselines, graders, browser viewers, paid optimization, or a formal task graph.
- Retain rigorous comparisons when they answer the user's question. Distinguish smoke checks, routing predictions, observed loading, and controlled comparisons.
- Treat held-out prompts as a final check, not as a repeated description-selection target.
- Save valuable sources and evaluation evidence in project artifacts, not temporary folders or discoverable skill snapshots.
- Keep readable reports in the requested format, and open them only on request.
- Preserve authorization boundaries and live-system restrictions. A reusable procedure never grants itself access or permission.

The supplied sources are not completely consistent: OpenAI's body recommends only name/description while its own example contains metadata; the older PDF describes a creator without automated quantitative tests, while Anthropic's current skill includes them. Resolve those differences through the actual target host and the task's evidence needs, not by combining every instruction into a mandatory workflow.

## Attribution

OpenAI's and Anthropic's skill-creator instructions are distributed under Apache-2.0. The bundled [LICENSE.txt](../LICENSE.txt) preserves the Apache license and Anthropic's notice:

Copyright 2026 Anthropic, PBC.

The main instructions and evaluation guidance have been rewritten and adapted for Pi. The local validator is new code; no upstream Python runners or viewer assets are vendored. The PDF informed the design; it is linked rather than redistributed in the skill.
