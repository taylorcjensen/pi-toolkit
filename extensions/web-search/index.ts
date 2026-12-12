/**
 * Web Search extension for pi
 *
 * Tools:
 *   web_search    - Search the web via Exa
 *   code_search    - Search developer docs and code examples via Exa Code
 *   web_summarize  - Summarize exact URLs via Exa Contents
 *   parse         - Convert a local file or URL into LLM-usable content
 *
 * Remote search results are optionally scanned; parse has an explicit source-aware scan policy.
 */

import { StringEnum } from "@earendil-works/pi-ai";
import { type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import * as exa from "./exa.js";
import { scan, formatWarning } from "./scanner.js";
import { startSpinner, renderSpinner, type SpinnerDetails } from "../lib/spinner.js";
import { registerParse } from "./parse.js";
import { registerExaSummarize } from "./exa-summarize.js";

interface WebSearchDetails extends SpinnerDetails {
	resultCount?: number;
	charCount?: number;
	hostnames?: string[];
	previews?: Array<{ hostname: string; snippet: string }>;
	injection?: { risk: string };
	error?: string;
}

interface ExaWebSearchDetails extends WebSearchDetails {
	requestId?: string;
	searchType?: string;
	searchTime?: number;
	costDollars?: number;
	synthesized?: boolean;
	groundingCount?: number;
}

interface CodeSearchDetails extends SpinnerDetails {
	query?: string;
	maxTokens?: number;
	resultsCount?: number;
	outputTokens?: number;
	searchTimeMs?: number;
	costDollars?: number;
	previews?: Array<{ hostname: string; title: string }>;
	injection?: { risk: string };
	error?: string;
}

function isTwitterUrl(source: string): boolean {
	return /^https?:\/\/(?:(?:www\.|mobile\.)?(?:twitter\.com|x\.com))\//i.test(source);
}

function cleanMarkdownHeading(line: string): string {
	return line.replace(/^#+\s*/, "").replace(/[*_`~\[\]]/g, "").trim();
}

function getHostname(url: string | undefined): string {
	if (!url) return "?";
	try {
		return new URL(url).hostname.replace(/^www\./, "");
	} catch {
		return "?";
	}
}

function formatJson(value: unknown): string {
	try {
		return JSON.stringify(value, null, 2);
	} catch {
		return String(value);
	}
}

function formatExaValue(value: unknown): string {
	if (typeof value === "string") return value;
	return `\`\`\`json\n${formatJson(value)}\n\`\`\``;
}

function cleanPreviewText(text: unknown): string {
	const rawText = typeof text === "string" ? text : formatJson(text);
	return rawText
		.replace(/[#*_`~\[\]]/g, "")
		.replace(/\n+/g, " ")
		.replace(/\s{2,}/g, " ")
		.trim();
}

function extractCodeSearchPreviews(markdown: string): Array<{ hostname: string; title: string }> {
	const previews: Array<{ hostname: string; title: string }> = [];
	let pendingTitle: string | undefined;

	for (const line of markdown.split("\n")) {
		const trimmed = line.trim();
		if (trimmed.startsWith("## ")) {
			pendingTitle = cleanMarkdownHeading(trimmed);
			continue;
		}

		const urlMatch = trimmed.match(/^https?:\/\/\S+/);
		if (!urlMatch || !pendingTitle) continue;

		try {
			const hostname = new URL(urlMatch[0]).hostname.replace(/^www\./, "");
			previews.push({ hostname, title: pendingTitle });
		} catch {
			previews.push({ hostname: "?", title: pendingTitle });
		}

		pendingTitle = undefined;
	}

	const seen = new Set<string>();
	return previews.filter((preview) => {
		const key = `${preview.hostname}\n${preview.title}`;
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

function getExaResultSnippets(result: exa.ExaWebSearchResult): string[] {
	if (result.highlights?.length) return result.highlights.map(cleanPreviewText).filter(Boolean);
	if (result.summary) return [cleanPreviewText(result.summary)].filter(Boolean);
	if (result.text) return [cleanPreviewText(result.text)].filter(Boolean);
	return [];
}

function formatExaGrounding(grounding: exa.ExaOutputGrounding[] | undefined): string {
	if (!grounding?.length) return "";
	let md = "\n### Grounding\n\n";
	for (const item of grounding) {
		const field = item.field ?? "content";
		const confidence = item.confidence ? ` · confidence: ${item.confidence}` : "";
		md += `- **${field}**${confidence}`;
		const citations = item.citations ?? [];
		if (!citations.length) {
			md += "\n";
			continue;
		}
		md += "\n";
		for (const citation of citations) {
			const title = citation.title?.trim() || citation.url || "source";
			md += citation.url ? `  - [${title}](${citation.url})\n` : `  - ${title}\n`;
		}
	}
	return md;
}

function formatExaExtras(result: exa.ExaWebSearchResult): string {
	const parts: string[] = [];
	if (result.subpages?.length) parts.push(`${result.subpages.length} subpage(s)`);
	if (result.extras?.links?.length) parts.push(`${result.extras.links.length} link(s)`);
	if (result.extras?.imageLinks?.length) parts.push(`${result.extras.imageLinks.length} image link(s)`);
	return parts.length ? `   _Extras: ${parts.join(", ")}_\n` : "";
}

function getExaFreshnessHours(freshness: string | undefined): number | undefined {
	const freshnessHours: Record<string, number> = { day: 24, week: 168, month: 744, year: 8760 };
	return freshness ? freshnessHours[freshness] : undefined;
}

const exaContentMode = StringEnum(["highlights", "text", "summary"] as const);
const exaPageSection = StringEnum(["header", "navigation", "banner", "body", "sidebar", "footer", "metadata"] as const);

const exaWebSearchParams = Type.Object({
	query: Type.String({ description: "Search query" }),
	limit: Type.Optional(Type.Number({ description: "Max results (default 10, max 100)", minimum: 1, maximum: 100 })),
	context: Type.Optional(Type.Number({ description: "Max characters per result for text and regular highlights (default 4000, max 20000). Dynamic highlights choose excerpt lengths automatically; context does not cap them.", minimum: 500, maximum: 20000 })),
	freshness: Type.Optional(StringEnum(["day", "week", "month", "year"] as const, { description: "Fetch content from Exa cache no older than this window" })),
	type: Type.Optional(StringEnum(["auto", "fast", "instant", "deep-lite", "deep", "deep-reasoning"] as const, { description: "Exa search type (default auto). Deep modes synthesize output and cost more; use explicitly." })),
	content: Type.Optional(StringEnum(["highlights", "text", "summary", "none"] as const, { description: "Primary returned page content mode (default highlights). Use none to disable page contents." })),
	contentModes: Type.Optional(Type.Array(exaContentMode, { description: "Request multiple content modes at once, e.g. ['highlights','summary'] or ['text','highlights']. Overrides content unless content is none." })),
	dynamicHighlights: Type.Optional(Type.Boolean({ description: "Use Dynamic Highlights by default when highlights are requested. Set false for regular highlights with a fixed context limit." })),
	category: Type.Optional(StringEnum(["company", "people", "research paper", "news", "personal site", "financial report", "pdf"] as const, { description: "Focus search on a specific Exa content category" })),
	highlightsQuery: Type.Optional(Type.String({ description: "Custom query to direct highlight selection" })),
	summaryQuery: Type.Optional(Type.String({ description: "Custom query for per-result summaries" })),
	summarySchema: Type.Optional(Type.Any({ description: "JSON Schema for structured per-result summaries under contents.summary.schema" })),
	textIncludeHtmlTags: Type.Optional(Type.Boolean({ description: "Preserve HTML tags in text mode" })),
	textVerbosity: Type.Optional(StringEnum(["compact", "standard", "full"] as const, { description: "Text extraction verbosity" })),
	textIncludeSections: Type.Optional(Type.Array(exaPageSection, { description: "Only include these page sections in text mode" })),
	textExcludeSections: Type.Optional(Type.Array(exaPageSection, { description: "Exclude these page sections in text mode" })),
	includeDomains: Type.Optional(Type.Array(Type.String(), { description: "Only return results from these domains" })),
	excludeDomains: Type.Optional(Type.Array(Type.String(), { description: "Exclude results from these domains. Not supported with category company or people." })),
	includeText: Type.Optional(Type.Array(Type.String(), { description: "Strings that must appear in webpage text. Exa supports one short string best." })),
	excludeText: Type.Optional(Type.Array(Type.String(), { description: "Strings that must not appear in webpage text. Exa supports one short string best." })),
	flags: Type.Optional(Type.Array(Type.String(), { description: "Advanced Exa flags" })),
	userLocation: Type.Optional(Type.String({ description: "Two-letter ISO country code for localized results, e.g. US" })),
	startPublishedDate: Type.Optional(Type.String({ description: "Only return links published after this ISO 8601 date" })),
	endPublishedDate: Type.Optional(Type.String({ description: "Only return links published before this ISO 8601 date" })),
	startCrawlDate: Type.Optional(Type.String({ description: "Only return links crawled after this ISO 8601 date" })),
	endCrawlDate: Type.Optional(Type.String({ description: "Only return links crawled before this ISO 8601 date" })),
	moderation: Type.Optional(Type.Boolean({ description: "Filter unsafe content from results" })),
	maxAgeHours: Type.Optional(Type.Number({ description: "Maximum cached content age in hours. 0 always livecrawls; -1 uses cache only." })),
	livecrawlTimeout: Type.Optional(Type.Number({ description: "Livecrawl timeout in milliseconds for contents extraction", minimum: 100, maximum: 60000 })),
	filterEmptyResults: Type.Optional(Type.Boolean({ description: "Filter results with no returned contents" })),
	subpages: Type.Optional(Type.Number({ description: "Number of subpages to crawl per result", minimum: 0, maximum: 100 })),
	subpageTarget: Type.Optional(Type.Union([Type.String(), Type.Array(Type.String())], { description: "Keyword(s) to prioritize when selecting subpages" })),
	extrasLinks: Type.Optional(Type.Number({ description: "Number of URLs to extract from each page", minimum: 0, maximum: 100 })),
	extrasImageLinks: Type.Optional(Type.Number({ description: "Number of image URLs to extract from each page", minimum: 0, maximum: 100 })),
	systemPrompt: Type.Optional(Type.String({ description: "Instructions guiding synthesized output and deep-search planning" })),
	additionalQueries: Type.Optional(Type.Array(Type.String(), { description: "Extra query variations for deep-lite/deep/deep-reasoning, max 10" })),
	outputSchema: Type.Optional(Type.Any({ description: "JSON Schema for synthesized output.content. Exa returns citations/confidence in output.grounding." })),
});

const codeSearchParams = Type.Object({
	query: Type.String({ description: "Programming question, API, library, framework, error, or coding pattern to search for" }),
	maxTokens: Type.Optional(Type.Number({ description: "Maximum Exa Code context tokens to return (default 5000, max 50000)", minimum: 50, maximum: 50000 })),
});

export default function (pi: ExtensionAPI) {
	// ── web_search ────────────────────────────────────────────────────

	pi.registerTool<typeof exaWebSearchParams, ExaWebSearchDetails>({
		name: "web_search",
		label: "Web Search",
		description:
			"Search the web using Exa. Auto search and Dynamic Highlights are the defaults. Set dynamicHighlights: false for fixed regular excerpts, content: 'text' for bounded full text, or use parse for a full page. Supports deep search synthesis with grounding and multi-mode contents.",
		parameters: exaWebSearchParams,

		async execute(_id, params, signal, onUpdate, ctx) {
			const query = params.query.trim();
			const isDeepSearch = params.type === "deep-lite" || params.type === "deep" || params.type === "deep-reasoning";
			const stopSpinner = startSpinner(onUpdate, isDeepSearch ? "Deep-searching Exa…" : "Searching Exa…");
			try {
				if (!query) {
					throw new Error("Query cannot be empty.");
				}

				const res = await exa.searchWeb({
					query,
					type: params.type,
					category: params.category,
					numResults: params.limit ?? 10,
					contentMode: params.content,
					contentModes: params.contentModes,
					contentMaxCharacters: params.context,
					dynamicHighlights: params.dynamicHighlights,
					highlightsQuery: params.highlightsQuery,
					summaryQuery: params.summaryQuery,
					summarySchema: params.summarySchema,
					textIncludeHtmlTags: params.textIncludeHtmlTags,
					textVerbosity: params.textVerbosity,
					textIncludeSections: params.textIncludeSections,
					textExcludeSections: params.textExcludeSections,
					includeDomains: params.includeDomains,
					excludeDomains: params.excludeDomains,
					includeText: params.includeText,
					excludeText: params.excludeText,
					flags: params.flags,
					userLocation: params.userLocation,
					startPublishedDate: params.startPublishedDate,
					endPublishedDate: params.endPublishedDate,
					startCrawlDate: params.startCrawlDate,
					endCrawlDate: params.endCrawlDate,
					moderation: params.moderation,
					maxAgeHours: params.maxAgeHours ?? getExaFreshnessHours(params.freshness),
					livecrawlTimeout: params.livecrawlTimeout,
					filterEmptyResults: params.filterEmptyResults,
					subpages: params.subpages,
					subpageTarget: params.subpageTarget,
					extrasLinks: params.extrasLinks,
					extrasImageLinks: params.extrasImageLinks,
					systemPrompt: params.systemPrompt,
					additionalQueries: params.additionalQueries,
					outputSchema: params.outputSchema,
					signal,
				});

				const results = res.results ?? [];
				let md = `## Exa search results for: ${query}\n\n`;
				if (res.output?.content !== undefined) {
					md += `### Synthesized output\n\n${formatExaValue(res.output.content)}\n`;
					md += formatExaGrounding(res.output.grounding);
					md += "\n";
				}
				for (let i = 0; i < results.length; i++) {
					const result = results[i];
					const title = result.title?.trim() || result.url || result.id || "Untitled result";
					const url = result.url || result.id || "";
					md += url ? `${i + 1}. **[${title}](${url})**\n` : `${i + 1}. **${title}**\n`;
					if (result.publishedDate) md += `   _${result.publishedDate}_\n`;
					for (const snippet of getExaResultSnippets(result)) {
						md += `   ${snippet}\n`;
					}
					md += formatExaExtras(result);
					md += "\n";
				}

				const snippetsByResult = results.map(getExaResultSnippets);
				const charCount = snippetsByResult.reduce((total, snippets) => total + snippets.reduce((count, snippet) => count + snippet.length, 0), 0);
				const hostnames = [...new Set(results.map((result) => getHostname(result.url || result.id)))];
				const previews = results.map((result, index) => ({
					hostname: getHostname(result.url || result.id),
					snippet: snippetsByResult[index]?.[0] ?? result.title ?? "",
				}));

				const scanResult = await scan(md, ctx, signal);
				md += formatWarning(scanResult);
				stopSpinner();

				return {
					content: [{ type: "text", text: md }],
					usage: scanResult.usage,
					details: {
						requestId: res.requestId,
						searchType: res.searchType,
						resultCount: results.length,
						charCount,
						hostnames,
						previews,
						searchTime: res.searchTime,
						costDollars: res.costDollars?.total,
						synthesized: res.output?.content !== undefined,
						groundingCount: res.output?.grounding?.length,
						injection: scanResult.status !== "skipped" && scanResult.risk !== "clean" ? scanResult : undefined,
					},
				};
			} catch (e: any) {
				stopSpinner();
				return {
					content: [{ type: "text", text: `Error: ${e.message}` }],
					details: { error: e.message },
					isError: true,
				};
			}
		},

		renderCall(args, theme) {
			let text = theme.fg("toolTitle", theme.bold("web_search "));
			text += theme.fg("muted", `"${args.query}"`);
			const parts: string[] = [];
			if (args.limit) parts.push(`limit ${args.limit}`);
			const contentLabel = (mode: string) => mode === "highlights" && args.dynamicHighlights !== false
				? "dynamic highlights"
				: `${mode} ${args.context ?? 4000}`;
			if (args.content === "none") parts.push("none");
			else if (args.contentModes?.length) parts.push(args.contentModes.map(contentLabel).join("+"));
			else if (args.content) parts.push(contentLabel(args.content));
			else if (args.context || args.dynamicHighlights === false) parts.push(contentLabel("highlights"));
			if (args.type) parts.push(args.type);
			if (args.category) parts.push(args.category);
			if (args.outputSchema) parts.push("schema");
			if (args.systemPrompt) parts.push("system prompt");
			if (args.additionalQueries?.length) parts.push(`+${args.additionalQueries.length} queries`);
			if (args.subpages) parts.push(`${args.subpages} subpages`);
			if (args.extrasLinks || args.extrasImageLinks) parts.push("extras");
			const freshnessLabels: Record<string, string> = { day: "cache ≤24h", week: "cache ≤1w", month: "cache ≤1mo", year: "cache ≤1y" };
			if (args.freshness) parts.push(freshnessLabels[args.freshness] ?? args.freshness);
			if (args.includeDomains?.length) parts.push(`include ${args.includeDomains.length} domains`);
			if (args.excludeDomains?.length) parts.push(`exclude ${args.excludeDomains.length} domains`);
			if (args.userLocation) parts.push(args.userLocation);
			if (parts.length) text += theme.fg("dim", ` (${parts.join(", ")})`);
			return new Text(text, 0, 0);
		},

		renderResult(result, { isPartial }, theme) {
			if (isPartial) return renderSpinner(result.details?.spinnerFrame ?? 0, result.details?.spinnerLabel ?? "Searching Exa…", theme);

			const d = result.details;
			if (d?.error) return new Text(theme.fg("error", `✗ ${d.error}`), 0, 0);

			let text = theme.fg("success", `✓ ${d?.resultCount ?? "?"} Exa sources`);
			if (d?.synthesized) text += theme.fg("dim", ` · synthesized${d.groundingCount ? ` (${d.groundingCount} grounded)` : ""}`);
			if (d?.charCount) {
				const tokens = Math.ceil(d.charCount / 4);
				const label = tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}K` : `${tokens}`;
				text += theme.fg("dim", ` · ${label} tokens`);
			}

			if (d?.hostnames?.length) {
				const hosts = d.hostnames.slice(0, 5).join(", ");
				const more = d.hostnames.length > 5 ? ` +${d.hostnames.length - 5}` : "";
				text += theme.fg("dim", ` · ${hosts}${more}`);
			}

			const metaParts: string[] = [];
			if (d?.searchType) metaParts.push(d.searchType);
			if (d?.searchTime !== undefined) metaParts.push(`${d.searchTime}s`);
			if (d?.costDollars !== undefined) metaParts.push(`$${d.costDollars}`);
			if (metaParts.length) text += theme.fg("dim", ` · ${metaParts.join(", ")}`);

			if (d?.injection) {
				const riskLabel = d.injection.risk === "malicious"
					? theme.fg("error", "[ALERT]")
					: theme.fg("warning", "[WARNING]");
				const riskText = d.injection.risk === "malicious"
					? theme.fg("error", d.injection.risk)
					: theme.fg("warning", d.injection.risk);
				text += ` ${riskLabel} ${riskText}`;
			}

			if (d?.previews?.length) {
				const termWidth = process.stdout.columns || 80;
				const maxHost = Math.max(...d.previews.map((preview) => preview.hostname.length));
				const overhead = 2 + maxHost + 1;
				const snippetWidth = Math.max(20, termWidth - overhead - 2);
				for (const preview of d.previews) {
					const host = preview.hostname.padEnd(maxHost);
					const snippet = preview.snippet.length > snippetWidth
						? preview.snippet.slice(0, snippetWidth - 1) + "…"
						: preview.snippet;
					text += `\n  ${theme.fg("accent", host)} ${theme.fg("dim", snippet)}`;
				}
			}

			return new Text(text, 0, 0);
		},
	});

	// ── code_search ───────────────────────────────────────────────────

	pi.registerTool<typeof codeSearchParams, CodeSearchDetails>({
		name: "code_search",
		label: "Code Search",
		description:
			"Search current developer documentation, GitHub repos, Stack Overflow, changelogs, and code examples using Exa Code. Use for programming questions, APIs, libraries, framework usage, setup, errors, and implementation patterns.",
		parameters: codeSearchParams,

		async execute(_id, params, signal, onUpdate, ctx) {
			const query = params.query.trim();
			const maxTokens = params.maxTokens ?? 5000;
			const stopSpinner = startSpinner(onUpdate, "Searching code context…");
			try {
				if (!query) {
					throw new Error("Query cannot be empty.");
				}

				const res = await exa.getCodeContext({ query, tokensNum: maxTokens, signal });
				const context = res.response?.trim();
				if (!context) {
					throw new Error("Exa returned no code context.");
				}

				let md = `## Code context for: ${query}\n\n${context}`;
				const scanResult = await scan(md, ctx, signal);
				md += formatWarning(scanResult);
				stopSpinner();

				return {
					content: [{ type: "text", text: md }],
					usage: scanResult.usage,
					details: {
						query,
						maxTokens,
						resultsCount: res.resultsCount,
						outputTokens: res.outputTokens,
						searchTimeMs: res.searchTime,
						costDollars: res.costDollars?.total,
						previews: extractCodeSearchPreviews(context),
						injection: scanResult.status !== "skipped" && scanResult.risk !== "clean" ? scanResult : undefined,
					},
				};
			} catch (e: any) {
				stopSpinner();
				return {
					content: [{ type: "text", text: `Error: ${e.message}` }],
					details: { query, maxTokens, error: e.message },
					isError: true,
				};
			}
		},

		renderCall(args, theme) {
			let text = theme.fg("toolTitle", theme.bold("code_search "));
			text += theme.fg("muted", `"${args.query}"`);
			if (args.maxTokens) text += theme.fg("dim", ` (max ${args.maxTokens} tokens)`);
			return new Text(text, 0, 0);
		},

		renderResult(result, { isPartial }, theme) {
			if (isPartial) return renderSpinner(result.details?.spinnerFrame ?? 0, result.details?.spinnerLabel ?? "Searching code context…", theme);

			const d = result.details;
			if (d?.error) return new Text(theme.fg("error", `✗ ${d.error}`), 0, 0);

			let text = theme.fg("success", `✓ code context`);
			const parts: string[] = [];
			if (d?.resultsCount !== undefined) parts.push(`${d.resultsCount} results`);
			if (d?.outputTokens !== undefined) parts.push(`${d.outputTokens} tokens`);
			if (d?.searchTimeMs !== undefined) parts.push(`${Math.round(d.searchTimeMs)}ms`);
			if (d?.costDollars !== undefined) parts.push(`$${d.costDollars}`);
			if (parts.length) text += theme.fg("dim", ` (${parts.join(", ")})`);

			if (d?.injection) {
				const riskLabel = d.injection.risk === "malicious"
					? theme.fg("error", "[ALERT]")
					: theme.fg("warning", "[WARNING]");
				const riskText = d.injection.risk === "malicious"
					? theme.fg("error", d.injection.risk)
					: theme.fg("warning", d.injection.risk);
				text += ` ${riskLabel} ${riskText}`;
			}

			if (d?.previews?.length) {
				const termWidth = process.stdout.columns || 80;
				const visiblePreviews = d.previews.slice(0, 5);
				const maxHost = Math.max(...visiblePreviews.map((preview) => preview.hostname.length));
				const overhead = 2 + maxHost + 1;
				const titleWidth = Math.max(20, termWidth - overhead - 2);
				for (const preview of visiblePreviews) {
					const host = preview.hostname.padEnd(maxHost);
					const title = preview.title.length > titleWidth
						? preview.title.slice(0, titleWidth - 1) + "…"
						: preview.title;
					text += `\n  ${theme.fg("accent", host)} ${theme.fg("dim", title)}`;
				}
				if (d.previews.length > visiblePreviews.length) {
					text += theme.fg("dim", `\n  +${d.previews.length - visiblePreviews.length} more source(s)`);
				}
			}

			return new Text(text, 0, 0);
		},
	});

	registerExaSummarize(pi);
	registerParse(pi);
}
