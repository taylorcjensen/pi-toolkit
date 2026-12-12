const EXA_CONTEXT_URL = "https://api.exa.ai/context";
const EXA_SEARCH_URL = "https://api.exa.ai/search";
const EXA_CONTENTS_URL = "https://api.exa.ai/contents";
const DYNAMIC_HIGHLIGHTS_BETA = "dynamic-highlights-2026-08-28";

export interface ExaCodeContextResponse {
	requestId?: string;
	query?: string;
	response?: string;
	resultsCount?: number;
	costDollars?: { total?: number; [key: string]: unknown };
	searchTime?: number;
	outputTokens?: number;
}

export interface CodeContextOptions {
	query: string;
	tokensNum?: number | "dynamic";
	signal?: AbortSignal;
}

export type ExaWebSearchType = "auto" | "fast" | "instant" | "deep-lite" | "deep" | "deep-reasoning";
export type ExaWebSearchCategory = "company" | "people" | "research paper" | "news" | "personal site" | "financial report" | "pdf";
export type ExaWebContentMode = "highlights" | "text" | "summary" | "none";
export type ExaEnabledContentMode = Exclude<ExaWebContentMode, "none">;
export type ExaTextVerbosity = "compact" | "standard" | "full";
export type ExaPageSection = "header" | "navigation" | "banner" | "body" | "sidebar" | "footer" | "metadata";

export interface ExaWebSearchResult {
	id?: string;
	title?: string;
	url?: string;
	publishedDate?: string | null;
	author?: string | null;
	score?: number;
	text?: string;
	highlights?: string[];
	highlightScores?: number[];
	summary?: string | Record<string, unknown> | unknown[];
	image?: string;
	favicon?: string;
	subpages?: ExaWebSearchResult[];
	extras?: { links?: string[]; imageLinks?: string[]; [key: string]: unknown };
	entities?: unknown;
}

export interface ExaOutputGroundingCitation {
	url?: string;
	title?: string;
}

export interface ExaOutputGrounding {
	field?: string;
	citations?: ExaOutputGroundingCitation[];
	confidence?: "low" | "medium" | "high" | string;
}

export interface ExaSearchOutput {
	content?: string | Record<string, unknown> | unknown[];
	grounding?: ExaOutputGrounding[];
}

export interface ExaWebSearchResponse {
	requestId?: string;
	searchType?: string;
	results?: ExaWebSearchResult[];
	output?: ExaSearchOutput;
	searchTime?: number;
	costDollars?: { total?: number; [key: string]: unknown };
}

export interface ExaContentsStatus {
	id?: string;
	status?: string;
	source?: string;
	error?: { tag?: string; httpStatusCode?: number };
}

export interface ExaContentsResponse {
	requestId?: string;
	results?: ExaWebSearchResult[];
	statuses?: ExaContentsStatus[];
	costDollars?: { total?: number };
}

export interface SummarizeUrlsOptions {
	urls: string[];
	query?: string;
	schema?: Record<string, unknown>;
	signal?: AbortSignal;
}

export interface WebSearchOptions {
	query: string;
	type?: ExaWebSearchType;
	category?: ExaWebSearchCategory;
	numResults?: number;
	contentMode?: ExaWebContentMode;
	contentModes?: ExaEnabledContentMode[];
	contentMaxCharacters?: number;
	dynamicHighlights?: boolean;
	highlightsQuery?: string;
	summaryQuery?: string;
	summarySchema?: Record<string, unknown>;
	textIncludeHtmlTags?: boolean;
	textVerbosity?: ExaTextVerbosity;
	textIncludeSections?: ExaPageSection[];
	textExcludeSections?: ExaPageSection[];
	includeDomains?: string[];
	excludeDomains?: string[];
	includeText?: string[];
	excludeText?: string[];
	flags?: string[];
	userLocation?: string;
	startPublishedDate?: string;
	endPublishedDate?: string;
	startCrawlDate?: string;
	endCrawlDate?: string;
	moderation?: boolean;
	maxAgeHours?: number;
	livecrawlTimeout?: number;
	filterEmptyResults?: boolean;
	subpages?: number;
	subpageTarget?: string | string[];
	extrasLinks?: number;
	extrasImageLinks?: number;
	systemPrompt?: string;
	additionalQueries?: string[];
	outputSchema?: Record<string, unknown>;
	signal?: AbortSignal;
}

function getExaApiKey(): string {
	const key = process.env.EXA_API_KEY?.trim();
	if (!key) {
		throw new Error("EXA_API_KEY not set. Set it in Pi's environment and restart Pi.");
	}
	return key;
}

function buildSignal(signal?: AbortSignal): AbortSignal {
	const timeout = AbortSignal.timeout(60_000);
	return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function compactDomains(domains: string[] | undefined): string[] | undefined {
	const uniqueDomains = [...new Set((domains ?? []).map((domain) => domain.trim()).filter(Boolean))];
	return uniqueDomains.length > 0 ? uniqueDomains : undefined;
}

function buildTextContentOptions(options: WebSearchOptions): Record<string, unknown> {
	const text: Record<string, unknown> = { maxCharacters: options.contentMaxCharacters ?? 4000 };
	if (options.textIncludeHtmlTags !== undefined) text.includeHtmlTags = options.textIncludeHtmlTags;
	if (options.textVerbosity) text.verbosity = options.textVerbosity;
	if (options.textIncludeSections?.length) text.includeSections = options.textIncludeSections;
	if (options.textExcludeSections?.length) text.excludeSections = options.textExcludeSections;
	return text;
}

function buildHighlightsContentOptions(options: WebSearchOptions): Record<string, unknown> {
	const highlights: Record<string, unknown> = options.dynamicHighlights === false
		? { maxCharacters: options.contentMaxCharacters ?? 4000 }
		: { dynamic: true };
	if (options.highlightsQuery) highlights.query = options.highlightsQuery;
	return highlights;
}

function buildSummaryContentOptions(options: WebSearchOptions): true | Record<string, unknown> {
	const summary: Record<string, unknown> = {};
	if (options.summaryQuery) summary.query = options.summaryQuery;
	if (options.summarySchema) summary.schema = options.summarySchema;
	return Object.keys(summary).length > 0 ? summary : true;
}

function getEnabledContentModes(options: WebSearchOptions): ExaEnabledContentMode[] {
	if (options.contentMode === "none") return [];
	const modes: ExaEnabledContentMode[] = options.contentModes?.length
		? options.contentModes
		: [options.contentMode === undefined ? "highlights" : options.contentMode];
	return [...new Set(modes)];
}

function buildContentOptions(options: WebSearchOptions): Record<string, unknown> | undefined {
	const modes = getEnabledContentModes(options);
	if (modes.length === 0) return undefined;

	const contents: Record<string, unknown> = {};
	if (modes.includes("text")) contents.text = buildTextContentOptions(options);
	if (modes.includes("highlights")) contents.highlights = buildHighlightsContentOptions(options);
	if (modes.includes("summary")) contents.summary = buildSummaryContentOptions(options);
	if (options.maxAgeHours !== undefined) contents.maxAgeHours = options.maxAgeHours;
	if (options.livecrawlTimeout !== undefined) contents.livecrawlTimeout = options.livecrawlTimeout;
	if (options.filterEmptyResults !== undefined) contents.filterEmptyResults = options.filterEmptyResults;
	if (options.subpages !== undefined) contents.subpages = options.subpages;
	if (options.subpageTarget !== undefined) contents.subpageTarget = options.subpageTarget;
	if (options.extrasLinks !== undefined || options.extrasImageLinks !== undefined) {
		contents.extras = {
			...(options.extrasLinks !== undefined ? { links: options.extrasLinks } : {}),
			...(options.extrasImageLinks !== undefined ? { imageLinks: options.extrasImageLinks } : {}),
		};
	}
	return contents;
}

function assertSupportedCategoryFilters(options: WebSearchOptions): void {
	if (options.category !== "company" && options.category !== "people") return;

	const unsupportedFilters = [
		options.excludeDomains?.length ? "excludeDomains" : undefined,
		options.startPublishedDate ? "startPublishedDate" : undefined,
		options.endPublishedDate ? "endPublishedDate" : undefined,
		options.startCrawlDate ? "startCrawlDate" : undefined,
		options.endCrawlDate ? "endCrawlDate" : undefined,
	].filter(Boolean);

	if (unsupportedFilters.length > 0) {
		throw new Error(`Exa category ${options.category} does not support: ${unsupportedFilters.join(", ")}.`);
	}
}

function assertSupportedDeepSearchOptions(options: WebSearchOptions): void {
	if (!options.additionalQueries?.length) return;
	const type = options.type ?? "auto";
	const isDeepSearch = type === "deep-lite" || type === "deep" || type === "deep-reasoning";
	if (!isDeepSearch) {
		throw new Error("additionalQueries is only supported for Exa deep search types: deep-lite, deep, deep-reasoning.");
	}
	if (options.additionalQueries.length > 10) {
		throw new Error("additionalQueries supports at most 10 query variations.");
	}
}

export function validateSummaryUrls(urls: string[]): void {
	if (!Array.isArray(urls) || urls.length < 1 || urls.length > 10) throw new Error("Provide 1–10 public HTTP(S) URLs.");
	for (const url of urls) {
		if (typeof url !== "string" || url.length > 2048 || !/^https?:\/\//i.test(url) || /[\s\\\x00-\x1f\x7f]/.test(url)) throw new Error("Each URL must be an HTTP(S) URL of at most 2048 characters without whitespace.");
		let parsed: URL;
		try { parsed = new URL(url); } catch { throw new Error(`Invalid URL: ${url.slice(0, 100)}`); }
		const host = parsed.hostname.toLowerCase();
		if (!(["http:", "https:"].includes(parsed.protocol)) || parsed.username || parsed.password || !host ||
			!host.includes(".") || /^\d+(?:\.\d+){3}$/.test(host) || host.startsWith("[") ||
			/\.(?:local|localhost|internal|test|invalid)$/.test(host) || host === "localhost") {
			throw new Error("Only public HTTP(S) URLs without embedded credentials or IP literals are supported.");
		}
	}
}

export async function summarizeUrls(options: SummarizeUrlsOptions): Promise<ExaContentsResponse> {
	validateSummaryUrls(options.urls);
	if (options.query !== undefined && (!options.query.trim() || options.query.length > 500)) throw new Error("Focus query must be 1–500 characters.");
	if (options.schema !== undefined && (typeof options.schema !== "object" || options.schema === null || Array.isArray(options.schema) || JSON.stringify(options.schema).length > 16_384)) {
		throw new Error("Summary schema must be a JSON object of at most 16384 characters.");
	}
	const summary = options.query || options.schema ? {
		...(options.query ? { query: options.query } : {}),
		...(options.schema ? { schema: options.schema } : {}),
	} : true;
	const response = await fetch(EXA_CONTENTS_URL, {
		method: "POST",
		headers: { "Content-Type": "application/json", "x-api-key": getExaApiKey() },
		body: JSON.stringify({ urls: options.urls, summary }),
		signal: buildSignal(options.signal),
	});
	if (!response.ok) {
		const body = await response.text();
		throw new Error(`Exa contents failed (${response.status}): ${body.slice(0, 500)}`);
	}
	return response.json() as Promise<ExaContentsResponse>;
}

export async function getCodeContext(options: CodeContextOptions): Promise<ExaCodeContextResponse> {
	const response = await fetch(EXA_CONTEXT_URL, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			"x-api-key": getExaApiKey(),
		},
		body: JSON.stringify({
			query: options.query,
			tokensNum: options.tokensNum ?? 5000,
		}),
		signal: buildSignal(options.signal),
	});

	if (!response.ok) {
		const body = await response.text();
		throw new Error(`Exa Code Context failed (${response.status}): ${body.slice(0, 500)}`);
	}

	return response.json() as Promise<ExaCodeContextResponse>;
}

export async function searchWeb(options: WebSearchOptions): Promise<ExaWebSearchResponse> {
	assertSupportedCategoryFilters(options);
	assertSupportedDeepSearchOptions(options);

	const body: Record<string, unknown> = {
		query: options.query,
		type: options.type ?? "auto",
		numResults: Math.min(options.numResults ?? 10, 100),
	};
	const contents = buildContentOptions(options);
	if (contents) body.contents = contents;

	const includeDomains = compactDomains(options.includeDomains);
	const excludeDomains = compactDomains(options.excludeDomains);
	if (options.category) body.category = options.category;
	if (includeDomains) body.includeDomains = includeDomains;
	if (excludeDomains) body.excludeDomains = excludeDomains;
	if (options.includeText?.length) body.includeText = options.includeText;
	if (options.excludeText?.length) body.excludeText = options.excludeText;
	if (options.flags?.length) body.flags = options.flags;
	if (options.userLocation) body.userLocation = options.userLocation;
	if (options.startPublishedDate) body.startPublishedDate = options.startPublishedDate;
	if (options.endPublishedDate) body.endPublishedDate = options.endPublishedDate;
	if (options.startCrawlDate) body.startCrawlDate = options.startCrawlDate;
	if (options.endCrawlDate) body.endCrawlDate = options.endCrawlDate;
	if (options.moderation !== undefined) body.moderation = options.moderation;
	if (options.systemPrompt) body.systemPrompt = options.systemPrompt;
	if (options.additionalQueries?.length) body.additionalQueries = options.additionalQueries;
	if (options.outputSchema) body.outputSchema = options.outputSchema;

	const response = await fetch(EXA_SEARCH_URL, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			"x-api-key": getExaApiKey(),
			...(contents?.highlights && options.dynamicHighlights !== false ? { "Exa-Beta": DYNAMIC_HIGHLIGHTS_BETA } : {}),
		},
		body: JSON.stringify(body),
		signal: buildSignal(options.signal),
	});

	if (!response.ok) {
		const body = await response.text();
		throw new Error(`Exa web search failed (${response.status}): ${body.slice(0, 500)}`);
	}

	return response.json() as Promise<ExaWebSearchResponse>;
}
