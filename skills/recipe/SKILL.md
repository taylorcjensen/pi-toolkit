---
name: recipe
description: >-
  Convert a cooking recipe from a URL, pasted text, image, or file into a
  left-to-right ingredient-and-step chart and a print-ready landscape PDF.
  Use for recipe flowcharts, printable recipes, and recipe cards in the
  Dillon Mulroy format. Not for general cooking questions or meal planning.
---

# Recipe

Turn the source into a Briefkit cooking chart and PDF. The [reference chart](https://x.com/dillon_mulroy/status/2126007076111679631) is not a conventional ingredients list beside instructions: each step box joins only the ingredient and prep boxes touching its left edge. The assembled dish finishes at the far right. The `Recipe` component derives the merged cells; don't draw the grid by hand.

## Convert the recipe

1. Read the actual recipe, not a search snippet. For web recipes, check the recipe card and any relevant notes; structured Recipe data can help locate the card, but don't let incomplete metadata override it. If the quantities or directions are inaccessible or unreadable, ask for the recipe text or images instead of filling gaps.
2. Preserve the yield, amount and unit, ingredient prep, order of operations, equipment, times, temperatures, resting, and sensory or doneness cues. Keep ranges, “to taste,” and optional items explicit. Don't add unsupported values or silently scale or substitute. Put preheating and other early setup above the chart; keep essential instructions in their step boxes rather than burying them in notes.
3. Work backward from the last action. Give each step a short imperative label and put the cooking cues in `detail`. Nest exactly the operations and ingredients that feed it under `inputs`. Group independent branches by bowl, pan, or mixture. Introduce ingredients at first use so they stretch to the correct step. List divided amounts separately when the source states them; if the split is unspecified, say “divided” and describe the source's instructions rather than guessing. For a mixture used twice, name and reserve the portion at the split, then refer to that named portion where it's used. Do not duplicate the full quantity.
4. For a wide or crowded recipe, use titled panels separated at a real handoff (e.g. “Make the dough,” then “Shape & bake” starting from “prepared dough”). Keep source credit and optional notes outside the main chart.

## Build the PDF

Use the local checkout at `~/Code/briefkit`: [component contract and examples](/Users/tcj/Code/briefkit/docs/recipe.md). A working example is `~/Code/briefkit/examples/recipe/`.

Make a recipe folder in the requested location, or in the relevant project's `artifacts/`; for general use, put it under `~/chatting/artifacts/`. Put plain recipe data in `data/recipe.json` and this wrapper in `index.mdx` (customize the title in both places; quote the frontmatter value when needed):

```mdx
---
title: Recipe title
layout: none
---

import { Recipe } from 'briefkit';
import recipe from '@report/data/recipe.json';

<Recipe {...recipe} />
```

Keep source text in the JSON, not executable MDX. Build with the installed local CLI and an unused output name:

```bash
"$HOME/Code/briefkit/bin/briefkit.js" build "$RECIPE_DIR" --pdf --out "$RECIPE_DIR/recipe.pdf"
```

The exporter uses a local Chromium-compatible browser; see `~/Code/briefkit/docs/pdf.md` if it can't find one. It does not overwrite an existing PDF. If the user requests a web preview, use `briefkit dev "$RECIPE_DIR"` instead of hand-building HTML.

## Check and deliver

Trace the chart against the source before export: every ingredient has a destination and every join uses the intended branches. Use `pdfinfo` and `pdftotext -layout` to check the landscape export and its readable text. Aim for one sheet per panel. If a chart spills, wraps awkwardly, or is dense enough to hide a mistake, inspect a rasterized PDF page and shorten the copy or split at a handoff; don't shrink the directions to force a fit. Give the user the PDF and editable source path. Don't print, publish, upload, or open it unless asked.
