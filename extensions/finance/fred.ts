/**
 * FRED (Federal Reserve Economic Data) API client
 *
 * Endpoints used:
 *   GET /fred/series?series_id=                — series metadata
 *   GET /fred/series/observations?series_id=   — data values
 *   GET /fred/series/search?search_text=       — search for series
 *
 * All require &api_key= and &file_type=json.
 * Free tier: 120 requests/minute.
 * Docs: https://fred.stlouisfed.org/docs/api/fred/
 */

const BASE = "https://api.stlouisfed.org/fred";

function getKey(): string {
	const key = process.env.FRED_API_KEY;
	if (!key) throw new Error("FRED_API_KEY not set. Set it in Pi's environment. See https://fred.stlouisfed.org/docs/api/api_key.html");
	return key;
}

async function get<T>(path: string, params: Record<string, string> = {}, signal?: AbortSignal): Promise<T> {
	const url = new URL(`${BASE}${path}`);
	url.searchParams.set("api_key", getKey());
	url.searchParams.set("file_type", "json");
	for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

	const res = await fetch(url.toString(), { signal, redirect: "error" }).catch(() => {
		signal?.throwIfAborted();
		throw new Error("FRED request failed");
	});
	if (!res.ok) {
		await res.body?.cancel().catch(() => {});
		throw new Error(`FRED request failed (HTTP ${res.status})`);
	}
	return res.json().catch(() => { throw new Error("Invalid FRED response"); }) as Promise<T>;
}

// ── Types ────────────────────────────────────────────────────────────

export interface Series {
	id: string;
	realtime_start: string;
	realtime_end: string;
	title: string;
	observation_start: string;
	observation_end: string;
	frequency: string;
	frequency_short: string;
	units: string;
	units_short: string;
	seasonal_adjustment: string;
	seasonal_adjustment_short: string;
	last_updated: string;
	popularity: number;
	notes: string;
}

export interface Observation {
	realtime_start: string;
	realtime_end: string;
	date: string;
	value: string;
}

export interface SearchResultItem {
	id: string;
	title: string;
	frequency: string;
	units: string;
	seasonal_adjustment: string;
	last_updated: string;
	popularity: number;
	observation_start: string;
	observation_end: string;
	notes?: string;
}

// ── API functions ────────────────────────────────────────────────────

/** Get metadata for a FRED series. */
export async function series(seriesId: string, signal?: AbortSignal): Promise<Series> {
	const data = await get<{ seriess: Series[] }>("/series", { series_id: seriesId }, signal);
	if (!data.seriess?.length) throw new Error(`No series found for ID: ${seriesId}`);
	return data.seriess[0];
}

/** Get observations (data values) for a FRED series. */
export async function observations(
	seriesId: string,
	opts: {
		start?: string;
		end?: string;
		limit?: number;
		sort?: "asc" | "desc";
		frequency?: string;
		units?: string;
	} = {},
	signal?: AbortSignal,
): Promise<{ info: Series; observations: Observation[] }> {
	const params: Record<string, string> = { series_id: seriesId };
	if (opts.start) params.observation_start = opts.start;
	if (opts.end) params.observation_end = opts.end;
	if (opts.limit) params.limit = opts.limit.toString();
	if (opts.sort) params.sort_order = opts.sort;
	if (opts.frequency) params.frequency = opts.frequency;
	if (opts.units) params.units = opts.units;

	// Fetch metadata and observations in parallel
	const [meta, obs] = await Promise.all([
		series(seriesId, signal),
		get<{ observations: Observation[] }>("/series/observations", params, signal),
	]);

	return { info: meta, observations: obs.observations };
}

/** Search for FRED series by text. */
export async function search(
	query: string,
	opts: {
		limit?: number;
		orderBy?: "search_rank" | "series_id" | "title" | "units" | "frequency" | "seasonal_adjustment" | "realtime_start" | "realtime_end" | "last_updated" | "observation_start" | "observation_end" | "popularity" | "group_popularity";
	} = {},
	signal?: AbortSignal,
): Promise<SearchResultItem[]> {
	const params: Record<string, string> = { search_text: query };
	if (opts.limit) params.limit = opts.limit.toString();
	if (opts.orderBy) params.order_by = opts.orderBy;

	const data = await get<{ seriess: SearchResultItem[] }>("/series/search", params, signal);
	return data.seriess ?? [];
}

// ── Well-known series for quick lookup ───────────────────────────────

export const POPULAR_SERIES: Record<string, string> = {
	// Interest rates
	"fed funds rate": "FEDFUNDS",
	"federal funds rate": "FEDFUNDS",
	"10 year treasury": "DGS10",
	"10y treasury": "DGS10",
	"2 year treasury": "DGS2",
	"2y treasury": "DGS2",
	"30 year mortgage": "MORTGAGE30US",
	"mortgage rate": "MORTGAGE30US",

	// Inflation & prices
	"cpi": "CPIAUCSL",
	"inflation": "CPIAUCSL",
	"pce": "PCEPI",
	"core pce": "PCEPILFE",
	"core cpi": "CPILFESL",

	// Employment
	"unemployment": "UNRATE",
	"unemployment rate": "UNRATE",
	"nonfarm payrolls": "PAYEMS",
	"payrolls": "PAYEMS",
	"initial claims": "ICSA",
	"jobless claims": "ICSA",

	// Output
	"gdp": "GDP",
	"real gdp": "GDPC1",
	"industrial production": "INDPRO",

	// Money supply
	"m1": "M1SL",
	"m2": "M2SL",

	// Markets & financial conditions
	"sp500": "SP500",
	"s&p 500": "SP500",
	"vix": "VIXCLS",
	"yield curve": "T10Y2Y",
	"10y-2y spread": "T10Y2Y",

	// Housing
	"housing starts": "HOUST",
	"case shiller": "CSUSHPINSA",
	"home prices": "CSUSHPINSA",

	// Consumer
	"consumer sentiment": "UMCSENT",
	"retail sales": "RSAFS",
	"personal income": "PI",
	"personal savings": "PSAVERT",
	"savings rate": "PSAVERT",

	// Dollar
	"dollar index": "DTWEXBGS",
	"trade weighted dollar": "DTWEXBGS",
};

/**
 * Check if the input looks like a FRED series ID (all uppercase, possibly with numbers).
 */
export function looksLikeSeriesId(input: string): boolean {
	return /^[A-Z][A-Z0-9]{1,30}$/.test(input);
}
