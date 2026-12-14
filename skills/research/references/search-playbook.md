# Search playbook

Use this reference for Exa options, query examples, source-specific tactics, and archive limitations. Pick the section that answers the current question; this is not a sequence of required searches.

## Hidden and Community Knowledge

Some critical knowledge is not on the open web. It may live in Discord support channels, modding servers, small project communities, issue comments, forum threads, or chat archives.

Use this path when the user asks about esoteric troubleshooting, niche game modding, Wabbajack/modlist support, Discord-first projects, vanished docs, small OSS/dev communities, or anything where official docs and web search are likely incomplete.

Recommended order:

1. Search public web/docs first with `web_search`, `parse`, `code_search`, GitHub/GitLab search, and project sites.
2. Use the [Discord search skill](../../discord-search/SKILL.md) when Discord/community knowledge is likely relevant.
3. Resolve server and channel IDs before searching when server or channel scoping would improve results.
4. If Discord cache misses or looks incomplete, say that explicitly and ask Taylor to poke around likely helpful servers or allow UI automation for targeted Discord search.

Important limits:

- Discrawl only sees the local discrawl archive: Discord Desktop cache fragments, DMs cached locally, and any bot-authorized archives. It is not a complete search of every server Taylor has joined.
- Wiretap/cache results are opportunistic. A miss means “not in the local cache,” not “not in Discord.”
- Prefer server/channel filters when known: `server`, `servers`, `channel`, `channels`.
- If likely servers are known but not cached, ask Taylor to open/search those servers or channels in Discord, then rerun cache search if useful.
- Treat Discord excerpts as informal community evidence. Prefer official docs, maintained guides, source code, or maintainer statements when they exist.

Example workflow for Skyrim/Wabbajack/modlist issues:

```text
web_search official docs/guides/GitHub/Nexus first
→ Find archived channels matching “skyrim”
→ Search each channel for “dyndolod grass cache” and merge by message ID
→ if weak: ask Taylor to check/open Lost Outpost, Modding Guild, Wabbajack, or the relevant modlist server
```

## Exa-backed `web_search`

`web_search` is now Exa-backed and should be the default for source discovery.

Exa is strongest when the task benefits from semantic search, official-source discovery, technical documentation, research papers, current events with filters, or compact inline context for an agent.

### Default presets

For normal source discovery, use:

```json
{
  "query": "...",
  "limit": 10,
  "type": "auto",
  "content": "highlights"
}
```

For a quick grounded answer, use `deep-lite` with a small schema:

```json
{
  "query": "...",
  "type": "deep-lite",
  "limit": 5,
  "content": "highlights",
  "systemPrompt": "Answer directly. Prefer official or primary sources. Mark uncertainty.",
  "outputSchema": {
    "type": "object",
    "required": ["answer", "uncertainty", "sourceQuality"],
    "properties": {
      "answer": { "type": "string" },
      "uncertainty": { "type": "string" },
      "sourceQuality": { "type": "string" }
    }
  }
}
```

`highlights` uses Dynamic Highlights by default: Exa allocates excerpt lengths across results, so `context` does not constrain them. Set `dynamicHighlights: false` for regular highlights with a fixed per-result `context` budget. Use `content: "text"` with `context` for bounded full text, or `parse` for a complete source. Dynamic Highlights requires Exa's beta header, which the adapter sends only when dynamic highlights are requested.

Why: `auto` + `highlights` is the default source-discovery path; `deep-lite` is the quick synthesized-answer path because it is Exa-native, grounded, controllable, and cheap in local comparisons.

### Broad-first source strategy

Default to broad search without `includeDomains` or `excludeDomains`. Let Exa rank relevant results, then judge source quality during triage and synthesis.

Use domain filters as a follow-up tool, not as the first search habit. The first pass should usually encode source preferences in the query text, for example “official docs”, “Reuters”, “IAEA”, “court opinion”, or “manufacturer manual”.

Start with domain filters only when the task is inherently source-specific: official product/API behavior, a user-requested site, a known canonical document, or a verification pass where broad search would add noise.

### Query writing

Write natural-language queries with enough semantic detail. Exa handles longer conceptual descriptions better than traditional keyword engines.

Good:

```text
Kubernetes Gateway API production status official docs migration from Ingress 2026
```

Less good:

```text
gateway api status
```

For source-sensitive work, put source intent in the query first. Let ranking surface the best pages before narrowing:

```text
Iran nuclear program IAEA safeguards report current status Reuters IAEA official
```

Add domain filters only after the broad pass is weak/noisy, or when the task is explicitly about a known source.

### Key parameters

| Parameter | Recommended use |
|---|---|
| `limit` | 3-5 for quick triage, 5-10 for normal research, 10-20 for broad source discovery. Avoid 20+ unless intentionally gathering a source set. |
| `context` | Per-result character limit for `text` or regular highlights (`dynamicHighlights: false`); default 4000. Dynamic Highlights ignores this limit. |
| `type` | Use `auto` by default, `fast` for interactive work, `instant` for real-time UI-like needs, deep modes only for complex research. |
| `content` | Use `highlights` by default, `text` when page context matters, `summary` for per-result overviews, `none` to return only URLs/metadata. |
| `contentModes` | Request multiple content modes at once, e.g. `['highlights','summary']` or `['text','highlights']`. Overrides `content` unless `content` is `none`. Dynamic Highlights applies only when highlights are included. |
| `dynamicHighlights` | Defaults to true for highlights; set false for regular fixed-length excerpts controlled by `context`. |
| `freshness` / `maxAgeHours` | Controls Exa content cache age; use date filters for publication dates. Use `maxAgeHours: 0` only when a fresh fetch is worth extra latency. |
| `includeDomains` | Use sparingly. Prefer broad search first; add domain filters for targeted follow-up, known-source verification, official-doc-only tasks, or polluted results. |
| `excludeDomains` | Remove noisy sources such as low-quality blogs or content farms. |
| `category` | Focus by source type: `company`, `people`, `research paper`, `news`, `personal site`, `financial report`. |
| `userLocation` | Two-letter country code for localized results. |
| `moderation` | Enable for safe/general searches; avoid when filtering could hide relevant security/policy content. |
| `systemPrompt` | Instructions for synthesized output and deep-search planning, e.g. “prefer official sources; avoid duplicates.” |
| `additionalQueries` | Extra query variants for `deep-lite`, `deep`, or `deep-reasoning`; max 10. |
| `outputSchema` | JSON Schema for synthesized `output.content`. Do not add citation/confidence fields; Exa returns them in `output.grounding`. |
| `summarySchema` | JSON Schema for per-result summaries under `contents.summary.schema`. |
| `subpages` / `subpageTarget` | Crawl linked subpages from each result; useful for docs sites or company research. |
| `extrasLinks` / `extrasImageLinks` | Extract links or image links from result pages. |
| `includeText` / `excludeText` | Require or reject short strings in page text; Exa supports one short string best. |

### Search type guidance

| Type | Use | Caution |
|---|---|---|
| `auto` | Default source discovery and most normal searches | Best quality/speed balance; no synthesized answer unless `outputSchema` is supplied |
| `fast` | Interactive searches, quick comparisons | May trade some relevance for speed |
| `instant` | Real-time chat/autocomplete-like needs | Lowest-latency mode; not necessary for most agent work |
| `deep-lite` | Quick answers and light synthesis | Use for direct factual answers when you want citations/grounding without full deep research |
| `deep` | Multi-step research, structured extraction, higher-confidence synthesis | Slower and costlier; use for substantive research answers |
| `deep-reasoning` | Hard research requiring maximum reasoning or complex tradeoff analysis | Highest latency/cost; avoid for normal lookup |

Local tests showed normal searches around `$0.007`; deep modes cost more, but `deep-lite` is now the default quick-answer path because it is cheap, controllable, and grounded. Use `deep`/`deep-reasoning` only when the task itself requires deeper planning/synthesis or ordinary search fails.

### Quick answers with `deep-lite`

Use `deep-lite` when the user wants an answer, not a source list. Keep schemas small. Ask for one answer field plus uncertainty/source-quality fields, then inspect `output.grounding` before relying on it.

Good quick-answer pattern:

```json
{
  "query": "current legal status of FTC noncompete rule United States",
  "type": "deep-lite",
  "limit": 5,
  "content": "highlights",
  "systemPrompt": "Answer directly. Prefer official sources and court opinions. Distinguish legal effect from pending appeals.",
  "outputSchema": {
    "type": "object",
    "required": ["answer", "legalEffect", "uncertainty"],
    "properties": {
      "answer": { "type": "string" },
      "legalEffect": { "type": "string" },
      "uncertainty": { "type": "string" }
    }
  }
}
```

For quick answers, use Exa `web_search` with `deep-lite`.

### Deep research and grounded output

Use Exa deep modes through `web_search`; do not add a separate tool. Deep modes can synthesize an answer and, with `outputSchema`, return structured JSON plus field-level `output.grounding` citations and confidence.

Example deep research answer:

```json
{
  "query": "compare latest frontier AI model releases official announcements",
  "type": "deep",
  "systemPrompt": "Prefer official release notes and model cards. Avoid duplicate sources.",
  "outputSchema": {
    "type": "object",
    "required": ["models"],
    "properties": {
      "models": {
        "type": "array",
        "items": {
          "type": "object",
          "required": ["name", "releaseDate", "notableClaims"],
          "properties": {
            "name": { "type": "string" },
            "releaseDate": { "type": "string" },
            "notableClaims": { "type": "array", "items": { "type": "string" } }
          }
        }
      }
    }
  }
}
```

Use `additionalQueries` only with `deep-lite`, `deep`, or `deep-reasoning` when you know useful alternate phrasings. Otherwise let Exa plan query expansion.

Schema caveat: Exa may omit fields even when marked `required`. Treat `outputSchema` as a strong steering hint, not a local validator. If a missing field matters, say so and rerun with a simpler schema or parse primary sources.

### Content mode guidance

| Mode | Use | Notes |
|---|---|---|
| `highlights` | Default Dynamic Highlights for factual questions and source discovery | Exa selects excerpt lengths across results; use `dynamicHighlights: false` for fixed regular excerpts |
| `text` | When snippets may miss important context | Cap with `context`; use `parse` for the full page |
| `summary` | Compact page overviews | Adds synthesis latency; not ideal for strict evidence |

### Categories

| Category | Use |
|---|---|
| `company` | Company discovery, vendor profiles, company pages |
| `people` | Public people/profile discovery; LinkedIn-heavy |
| `research paper` | Academic papers, arXiv, scholarly reviews |
| `news` | Journalism/current events |
| `personal site` | Blogs, essays, personal technical posts |
| `financial report` | SEC filings, annual reports, earnings documents |
| `pdf` | PDF documents and reports |

Category is a focus, not a quality guarantee. For high-stakes work, combine category with domain filters.

Restrictions: `category: "company"` and `category: "people"` do not support `excludeDomains` or date filters. The local client validates this before calling Exa.

### Domain filters

Domain filters are a second-pass quality control, not the default first move.

Default to broad search and let relevant results rank up. Filter during synthesis by preferring official, primary, academic, and reputable sources. Use `includeDomains` only when:

- The user asks for a specific source or source class.
- The question is explicitly about official product/API/manual behavior.
- You are verifying a known canonical source after a broad search.
- The initial results are polluted by SEO, aggregators, or duplicates.
- A high-stakes answer requires primary-source confirmation.

Official-doc-only follow-up:

```json
{
  "query": "Kubernetes Gateway API production status official docs",
  "includeDomains": ["kubernetes.io", "gateway-api.sigs.k8s.io"]
}
```

Remove noisy sources:

```json
{
  "query": "best Node.js framework benchmark",
  "excludeDomains": ["medium.com", "dev.to"]
}
```

Do not deduplicate merely by domain. Multiple pages from the same source can be valuable. Deduplicate only canonical equivalents: tracking params, print/mobile variants, HTTP/HTTPS variants, or the same article under alternate URLs.

### Date and freshness filters

Use `startPublishedDate` / `endPublishedDate` when source publication date matters:

```json
{
  "query": "FTC noncompete rule status",
  "startPublishedDate": "2026-01-01"
}
```

Use `freshness` when you want Exa's cached content to be recent. `freshness` is not a substitute for publication-date filtering.

## Recommended Exa Patterns

### Official docs and product behavior

```json
{
  "query": "Figma MCP server setup official docs tools prompts",
  "type": "auto",
  "content": "highlights",
  "limit": 5,
  "includeDomains": ["figma.com", "developers.figma.com", "help.figma.com"]
}
```

Then `parse` the best official URL before giving product/UI/feature guidance.

### Current events with reputable sources

```json
{
  "query": "Iran nuclear program IAEA safeguards current status Reuters AP official",
  "category": "news",
  "content": "highlights",
  "limit": 10,
  "startPublishedDate": "2026-01-01"
}
```

If Exa returns an official PDF or primary report, parse/read it before making high-confidence claims.

### Academic/research question

```json
{
  "query": "lithium iron phosphate battery recycling methods review",
  "category": "research paper",
  "content": "highlights",
  "limit": 10,
  "context": 4000
}
```

Use `content: "text"` with `context: 8000` if abstracts/highlights are not enough.

### Technical docs and engineering decisions

For implementation details, start with `code_search`. Use `web_search` when you want broader non-code sources or official docs:

```json
{
  "query": "Fastify Hono Express TypeScript benchmark production developer experience",
  "content": "highlights",
  "excludeDomains": ["medium.com", "dev.to"],
  "limit": 10
}
```

### Consumer or product recommendations

```json
{
  "query": "best induction range reliability safety lab tested reviews 2026 Consumer Reports Yale Appliance Wirecutter",
  "content": "highlights",
  "limit": 10
}
```

For product research, do **not** rely on aggregate star ratings or retailer review summaries as evidence of quality. Treat them only as weak signal for ownership volume and common complaint discovery. Read and synthesize substantive review sites, lab tests, long-form owner reviews, forums, Reddit/forum threads, repair/reliability discussions, and recurring failure reports yourself. Aggregate those findings manually: what independent testers found, what owners repeatedly praise or complain about, how failures show up over time, and whether complaints are isolated or pattern-level. Prefer tested reviews, teardown/repair evidence, and detailed owner/forum reports over ratings averages.

For product UI/features/settings, search official manuals or support pages and parse them before answering.

### Legal, government, benefits, or policy

For source discovery:

```json
{
  "query": "Medicare Part D 2026 out of pocket cap official Medicare.gov CMS Federal Register",
  "type": "auto",
  "content": "highlights",
  "limit": 10
}
```

For a quick grounded answer:

```json
{
  "query": "Medicare Part D 2026 out of pocket cap official",
  "type": "deep-lite",
  "content": "highlights",
  "limit": 5,
  "systemPrompt": "Answer directly using official sources such as Medicare.gov, CMS, and Federal Register. Include effective dates and uncertainty.",
  "outputSchema": {
    "type": "object",
    "required": ["answer", "effectiveDate", "caveats"],
    "properties": {
      "answer": { "type": "string" },
      "effectiveDate": { "type": "string" },
      "caveats": { "type": "string" }
    }
  }
}
```

Use official sources first during triage and synthesis. Use news/legal analysis only for interpretation or current litigation status. If broad results miss the primary sources, run a second domain-filtered verification search.

### Finance and market data

Use Exa for articles, filings, and source discovery, not prices or precise market metrics.

```json
{
  "query": "BlackRock IBIT spot bitcoin ETF flows official filing",
  "category": "financial report",
  "content": "highlights",
  "limit": 10,
  "includeDomains": ["sec.gov", "blackrock.com"]
}
```

Use `finance_quote` for quotes and finance APIs for market data.

## Code Research

When looking for code examples, libraries, implementations, or how others solved a specific problem, **start with GitHub search or `code_search` before general web search**. Real code beats blog posts about code.

```bash
gh search code "pattern"
gh search code "pattern" -l typescript
gh search repos "query" --sort stars
gh search issues "query" -R owner/repo
```

Use `web_search` for docs, discussions, release notes, comparisons, and context beyond raw code.
