---
name: briefkit
description: Create standalone reports, briefs, research pages, evidence packs, and comparison pages with Briefkit when Taylor requests or agrees to a reader-facing report artifact. Not for ordinary chat answers, conversational status updates, or comparison tables in chat. Honor an explicitly requested output format; do not turn a question into a report project.
---

# Briefkit

Use Briefkit for an actual standalone report artifact, not merely because an answer includes research, comparison, an audit, or status. If the intended output is chat, answer in chat. A request for a report artifact is enough; don't add another approval step. Follow an explicitly requested format instead of forcing a website. For a browser report, lead with the answer and use useful tables, sources, caveats, and navigation.

## Core rule

Briefkit reports can start as plain Markdown or MDX. Use `README.md` for the fastest portable report; use `index.mdx` when the report needs components, imported data, or local visuals. Keep local report sources in the project's `artifacts/` directory (or `~/chatting/artifacts/` outside a project). For a needed preview use `briefkit dev --no-open` unless Taylor requested opening/showing it. Plain `briefkit dev` opens the browser itself; don't open a duplicate tab.

Default report-layout pages must not start with an H1. The layout renders the page H1 from frontmatter/config title; page content should start with a callout, paragraph, table, visual, or `##` section. Briefkit warns when a default-layout page starts with Markdown `# ...` or HTML `<h1>`. Exact duplicate H1s matching the page title or report title are automatically removed from rendered output, but still indicate source cleanup is needed.

## When to use

Use this skill when requested as a standalone artifact for:

- decision briefs;
- research summaries;
- product/vendor comparisons;
- audit or evidence packs;
- progress/status reports;
- risk registers;
- technical recommendation pages;
- dense comparison tables;
- multi-section analysis meant to be read outside chat;
- any “make me a clear throwaway website/report” request.

Do not use Briefkit for:

- long-lived product sites;
- apps or dashboards;
- highly interactive data exploration;
- ordinary chat answers, comparison tables, or status updates, regardless of length;
- a different output format explicitly requested by Taylor.

## Report workflow

1. Create a durable report folder under the relevant project's `artifacts/`, or use:

   ```bash
   REPORT="$HOME/chatting/artifacts/my-brief"
   mkdir -p "$REPORT/pages" "$REPORT/data" "$REPORT/public"
   ```

2. For the fastest path, write `README.md`. For full Briefkit features, write `index.mdx` and optional `pages/*.{md,mdx}`.

3. Add `briefkit.config.js` when you need explicit title, author, page order, custom routes, or a stable backup identity. Reports created under disposable or changing paths should set a concise `backup.id` so later builds replace the same archived brief:

   ```js
   export default {
     title: 'Report Title',
     author: 'Ariadne',
     backup: { id: 'report-topic' },
     pages: [
       'index.mdx',
       { file: 'pages/details.mdx', title: 'Details', route: '/details/' },
     ],
   };
   ```

4. Start live reload:

   ```bash
   briefkit dev "$REPORT" --no-open
   ```

   If using the local repo without `npm link`:

   ```bash
   /Users/tcj/Code/briefkit/bin/briefkit.js dev "$REPORT" --no-open
   ```

5. Omit `--no-open` when Taylor asked to see/open the report. Briefkit then opens it; do not open a second tab.

6. Iterate on MDX/data files. The dev server live-reloads.

7. Use `briefkit dev` to show the user local reports. Do not run `briefkit build` just to preview or validate a local report unless the user specifically asks for a built artifact. In normal work, `build` is only needed as part of publish or when the user explicitly requests saved static output.

   If a saved artifact is explicitly requested:

   ```bash
   briefkit build "$REPORT"
   ```

   Output goes to:

   ```text
   {report-folder}/brief/
   ```

   When global backups are configured, every successful `build` and `publish` stores the latest searchable source and built site under the configured backup directory. Taylor's archive is `~/.pi/agent/briefs/`. A rebuild replaces the prior snapshot for the same `backup.id`; it does not create version history.

8. When asked to revise or reference a previous brief whose working folder is gone, search `~/.pi/agent/briefs/*/source/` and use the matching `manifest.json` for title and origin metadata.

## Folder contract

Minimum plain Markdown report:

```text
report/
  README.md
```

Minimum full-featured MDX report:

```text
report/
  index.mdx
```

Full shape:

```text
report/
  briefkit.config.js
  README.md
  index.mdx
  pages/**/*.{md,mdx}
  components/**/*.{astro,tsx,jsx}
  data/**/*.{json,yaml,yml,csv}
  public/**/*
```

Rules:

- A root page is required: `index.mdx`, `index.md`, `README.mdx`, `README.md`, or `pages/index.{md,mdx}`.
- Root page priority is `index.mdx > index.md > README.mdx > README.md`.
- `pages` in config controls display order; unlisted pages still appear alphabetically after listed pages.
- Page routes default to `/filename-without-ext/`, with root index/README pages at `/`.
- Plain Markdown tables are automatically enhanced with Briefkit table styling and content-aware widths.
- Use `hidden: true` frontmatter to keep a page out of render/nav.
- Put simple files/images/PDFs in `public/` and link them as `/file-name.ext`.

## Markdown quick-start

```md
---
title: Report Title
---

## Verdict

Lead with the practical answer.

## Comparison

| Option | Best for | Caveat |
|---|---|---|
| A | Fast decisions | Less customizable |
| B | Deep analysis | More work |
```

Use this when speed and portability matter. Use MDX when you need `Callout`, `BriefTable`, `Tooltip`, imported data, or local components.

## MDX template

```mdx
---
title: Page Title
---

import { Callout, BriefTable, Tooltip } from 'briefkit';
import risks from '@report/data/risks.yaml';

<Callout type="info" title="Verdict">
Lead with the practical answer. Say what to pick, avoid, change, or watch.
</Callout>

## Hard facts

<BriefTable caption="Hard facts" stickyHeader stickyFirstColumn>

| Fact | Value | Caveat |
|---|---|---|
| Example | Known value | Unknowns and source limits go here |

</BriefTable>

## Risk register

<BriefTable
  caption="Risk register"
  columns={[
    { key: 'risk', label: 'Risk' },
    { key: 'warning', label: 'Warning sign' },
    { key: 'mitigation', label: 'Mitigation' }
  ]}
  rows={risks}
  stickyHeader
  stickyFirstColumn
/>

A <Tooltip term="jargon term">Plain-English explanation with practical effect.</Tooltip> can explain unfamiliar terms inline.
```

## Printable figures and PDFs

Import `DocumentExhibit`, `ImagePlate`, `Atlas`, and `TypeSpecimen` from `briefkit` in MDX. Use a PDF exhibit for a legible excerpt with a link to the full page, an image plate to compare the same region in several images, an atlas for local GeoJSON or GPX, and a type specimen to print real sample strings at specified point sizes. Put public PDFs, images, and redistributable font files under `public/`. Cropping a figure is not redaction: the entire public source ships with the site.

For a requested whole-brief PDF, run `briefkit build "$REPORT" --pdf --out /path/to/report.pdf`. Add `--toc` for a linked table of contents with printed page numbers. PDF export uses local Chromium; a `DocumentExhibit` also needs Poppler on the build machine. The field-guide example shows all four components in a multi-page report.

## Components

### `Callout`

Use for verdicts, caveats, warnings, source notes, and next actions.

Types:

```text
note | tip | info | warning | danger
```

Example:

```mdx
<Callout type="warning" title="Main caveat">
This recommendation depends on the source data being current.
</Callout>
```

Use `Callout type="info" title="Verdict"` for the opening answer. There is no separate Verdict component.

### `BriefTable`

Use for important report tables. It supports inline Markdown children or data-driven rows.

Inline:

```mdx
<BriefTable caption="Decision rules" stickyHeader stickyFirstColumn>

| If you care about… | Pick | Avoid | Reason |
|---|---|---|---|
| Low maintenance | Option A | Option C | Fewer moving parts |

</BriefTable>
```

Data-driven:

```mdx
import rows from '@report/data/risks.yaml';

<BriefTable
  caption="Risk register"
  columns={[
    { key: 'risk', label: 'Risk' },
    { key: 'warning', label: 'Warning sign' },
    { key: 'mitigation', label: 'Mitigation' }
  ]}
  rows={rows}
  stickyHeader
  stickyFirstColumn
/>
```

Prefer tables over prose when rows/columns make scanning easier.

### `Tooltip`

Use for jargon, acronyms, products, mods, systems, and ambiguous shorthand.

```mdx
<Tooltip term="Frostfall">Cold/exposure survival mod. Tracks warmth, wetness, shelter, fires, and exposure risk.</Tooltip>
```

Tooltip text should explain practical effect, not just define the term.

## Writing standards

Good reports:

- lead with the decision;
- for product, service, software, vendor, or project comparisons, put canonical links in the opening shortlist/comparison table by linking each item name on first appearance;
- if an item URL is unknown, look it up or mark it `Unknown` rather than leaving the reader without a path to the option;
- separate facts from interpretation;
- use inline footnote citations whenever citing sources, including in tables;
- use `Unknown` instead of inventing missing facts;
- preserve source caveats and conflicts;
- use risk registers for failure modes;
- use decision rules for “pick this if…” logic;
- explain jargon inline;
- avoid marketing language and vague praise;
- keep a single vertical reading flow.

Bad reports:

- bury the answer;
- use decorative cards instead of useful tables;
- flatten uncertainty;
- put everything in prose paragraphs;
- over-schema nuanced analysis;
- make the user horizontally scroll by default.

## Citations

**Whenever citing a source, use an inline Markdown footnote reference next to the supported claim**, with the linked source in a footnote definition at the bottom of the page. This renders as a clickable superscript citation rather than a plain bracketed number or a parenthetical source link.

- Use descriptive footnote keys and reuse the same key when citing the same source again; let the renderer number citations.
- Put references in the relevant table cell when citing a table entry. Attach separate references to separate claims when their sources differ.
- Include the source title, URL, and relevant date, page number or section in the definition. Preserve important source limitations.
- Do not use unlinked markers such as `[1]` or `[2–4]`, or a standalone source list without inline references. For multiple sources, use adjacent references such as `[^guide][^disclosure]`.
- Keep canonical product/provider links on first mention for navigation; these do not replace evidence footnotes.
- Remove unused definitions. Verify that the preview renders superscript links, source footnotes and working return links—not literal footnote syntax.

Example:

```md
The provider supports automatic rebalancing.[^provider-guide]

| Feature | Availability |
|---|---|
| Automatic rebalancing | Supported.[^provider-guide] |

## Sources

[^provider-guide]: [Provider guide](https://example.com/guide.pdf), publication date, p. 3 — feature availability and applicable limitations.
```

## Recommended sections

Use only the sections that fit the task:

1. Verdict
2. Hard facts
3. Good fit / bad fit
4. Comparison matrix
5. Score matrix
6. System-by-system analysis
7. Risk register
8. Source audit / caveats
9. Decision rules
10. Next steps

## Data files

Use `data/*.yaml` when rows are reused or easier to generate as structured data.

Example `data/risks.yaml`:

```yaml
- risk: Schema prison
  warning: The report cannot express nuance
  mitigation: Keep MDX freeform and components optional
- risk: Source conflict
  warning: Official docs and local notes disagree
  mitigation: Preserve both claims and mark confidence
```

Import with:

```mdx
import risks from '@report/data/risks.yaml';
```

## Local extensions

For one-off visuals or modules, create local components:

```text
report/components/CustomMatrix.astro
```

Import them with:

```mdx
import CustomMatrix from '@report/components/CustomMatrix.astro';

<CustomMatrix />
```

Keep local components report-specific. Only upstream patterns that are broadly reusable.

## Publishing discipline

- Use the publish server's default duration unless the user explicitly requests a different expiration.
- Do not pass `--duration` to `briefkit publish` by habit or from examples; only pass it when the requested duration matters.

## Dev-server discipline

- `briefkit dev` opens the browser in the background on macOS.
- Do not call `show_user` or manually open the URL after starting dev.
- If a dev server is already running and needs restart, kill only that port/process.
- Use `--no-open` unless Taylor requested opening/showing the report.
- For multiple reports, use separate ports:

  ```bash
  briefkit dev "$HOME/chatting/artifacts/report-a" --port 4331 --no-open
  briefkit dev "$HOME/chatting/artifacts/report-b" --port 4332 --no-open
  ```

## Validation

For user-facing local previews, `briefkit dev "$REPORT"` is the normal validation path. Do not run `briefkit build` unless the user specifically asks for a static artifact or you are publishing.

For local repo development, run code checks as appropriate:

```bash
npm run typecheck
```

If dev/build/publish fails, fix the source or component; do not hand-edit generated `brief/` output.

## Common fixes

| Symptom | Fix |
|---|---|
| Page has no styling | Use current Briefkit core; styles are inlined from `ReportLayout`. |
| Sidebar lacks headings | Use Markdown `##` headings or HTML `<h2 id="...">`. |
| Page should not render | Add `hidden: true` to frontmatter. |
| Need a custom route | Add `{ file, title, route }` in `briefkit.config.js`. |
| Table feels bad | Prefer `BriefTable`; give clear column headers; move caveats/reasons to the last column. |
| Jargon clutters prose | Wrap first occurrence in `Tooltip`. |

## Final response to user

Keep the response short. Give:

- report path;
- dev URL if running;
- build output path only if the user specifically requested a build or publish;
- any important caveats.
