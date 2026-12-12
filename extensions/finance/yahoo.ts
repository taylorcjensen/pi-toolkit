/**
 * Yahoo Finance unofficial API client
 *
 * Endpoints:
 *   GET /v8/finance/chart/{symbol}          — OHLCV chart data + basic quote (no auth)
 *   GET /v10/finance/quoteSummary/{symbol}  — deep fundamentals (cookie+crumb)
 *   GET /v1/finance/search?q=               — symbol search + news (no auth)
 *
 * No API key required. Cookie+crumb auth needed only for quoteSummary.
 * Crypto symbols use {SYMBOL}-USD format (e.g. BTC-USD, ETH-USD).
 */

const CHART_BASE = "https://query1.finance.yahoo.com/v8/finance/chart";
const SUMMARY_BASE = "https://query2.finance.yahoo.com/v10/finance/quoteSummary";
const SEARCH_BASE = "https://query1.finance.yahoo.com/v1/finance/search";
const CRUMB_URL = "https://query2.finance.yahoo.com/v1/test/getcrumb";
const COOKIE_URL = "https://fc.yahoo.com";

const UA = "Mozilla/5.0";

import { execFile } from "node:child_process";
import { promisify } from "node:util";
const execFileAsync = promisify(execFile);

// Keep the anonymous cookie jar in memory. A shared file can be overwritten
// by another session between the crumb and quote requests.
function cookieRequest(url: string, timeout: number, signal?: AbortSignal, cookie?: string): Promise<string> {
	const args = cookie === undefined ? ["-c", "-", "-o", "/dev/null"] : ["-b", "-"];
	return new Promise((resolve, reject) => {
		const child = execFile("curl", ["-q", "-s", "-A", UA, ...args, url], { timeout, signal }, (error, stdout) => {
			// Do not include the command line (which can contain a crumb) in errors.
			if (error) reject(new Error(`Yahoo Finance request failed: ${error.code ?? "curl error"}`));
			else resolve(stdout);
		});
		child.stdin?.on("error", () => reject(new Error("Could not send Yahoo Finance cookies to curl")));
		child.stdin?.end(cookie);
	});
}

// ── Crumb/cookie management ─────────────────────────────────────────

let cachedCookie: string | null = null;
let cachedCrumb: string | null = null;
let crumbTime = 0;
const CRUMB_TTL = 300_000; // 5 minutes

async function getCrumb(signal?: AbortSignal): Promise<{ cookie: string; crumb: string }> {
	if (cachedCookie && cachedCrumb && Date.now() - crumbTime < CRUMB_TTL) {
		return { cookie: cachedCookie, crumb: cachedCrumb };
	}

	const cookie = await cookieRequest(COOKIE_URL, 10_000, signal);
	const crumb = (await cookieRequest(CRUMB_URL, 10_000, signal, cookie)).trim();
	if (!crumb) throw new Error("Failed to get Yahoo crumb");

	cachedCookie = cookie;
	cachedCrumb = crumb;
	crumbTime = Date.now();
	return { cookie, crumb };
}

// ── Fetch helpers ────────────────────────────────────────────────────

async function fetchJson<T>(url: string, _signal?: AbortSignal): Promise<T> {
	const { stdout } = await execFileAsync("curl", ["-s", "-A", UA, url], { timeout: 30_000 });
	try {
		return JSON.parse(stdout) as T;
	} catch {
		throw new Error(`Yahoo Finance returned non-JSON: ${stdout.slice(0, 200)}`);
	}
}

async function fetchJsonAuth<T>(url: string, signal?: AbortSignal): Promise<T> {
	const { cookie, crumb } = await getCrumb(signal);
	const sep = url.includes("?") ? "&" : "?";
	const fullUrl = `${url}${sep}crumb=${encodeURIComponent(crumb)}`;

	const stdout = await cookieRequest(fullUrl, 30_000, signal, cookie);

	let parsed: any;
	try {
		parsed = JSON.parse(stdout);
	} catch {
		throw new Error(`Yahoo Finance returned non-JSON: ${stdout.slice(0, 200)}`);
	}

	// Check for auth errors — retry with fresh crumb
	if (parsed?.finance?.error?.code === "Unauthorized" || parsed?.quoteSummary?.error) {
		cachedCrumb = null;
		const { cookie: c2, crumb: cr2 } = await getCrumb(signal);
		const fullUrl2 = `${url}${sep}crumb=${encodeURIComponent(cr2)}`;
		const stdout2 = await cookieRequest(fullUrl2, 30_000, signal, c2);
		return JSON.parse(stdout2) as T;
	}

	return parsed as T;
}

// ── Types ────────────────────────────────────────────────────────────

export interface ChartMeta {
	currency: string;
	symbol: string;
	exchangeName: string;
	fullExchangeName: string;
	instrumentType: string;
	regularMarketPrice: number;
	regularMarketTime: number;
	regularMarketVolume: number;
	regularMarketDayHigh: number;
	regularMarketDayLow: number;
	fiftyTwoWeekHigh: number;
	fiftyTwoWeekLow: number;
	chartPreviousClose: number;
	previousClose?: number;
	longName?: string;
	shortName?: string;
	validRanges: string[];
}

export interface ChartResult {
	meta: ChartMeta;
	timestamp: number[];
	indicators: {
		quote: Array<{
			open: (number | null)[];
			high: (number | null)[];
			low: (number | null)[];
			close: (number | null)[];
			volume: (number | null)[];
		}>;
		adjclose?: Array<{ adjclose: (number | null)[] }>;
	};
}

/** Raw value from Yahoo — has .raw (number) and .fmt (formatted string) */
interface YVal {
	raw: number;
	fmt: string;
}

function v(val: YVal | undefined | null): number | null {
	return val?.raw ?? null;
}

function vs(val: any): string | null {
	return typeof val === "string" ? val : null;
}

export interface QuoteSummary {
	// price module
	price?: {
		regularMarketPrice?: YVal;
		regularMarketChange?: YVal;
		regularMarketChangePercent?: YVal;
		regularMarketDayHigh?: YVal;
		regularMarketDayLow?: YVal;
		regularMarketVolume?: YVal;
		regularMarketPreviousClose?: YVal;
		regularMarketOpen?: YVal;
		regularMarketTime?: number;
		marketCap?: YVal;
		currency?: string;
		exchange?: string;
		exchangeName?: string;
		quoteType?: string;
		shortName?: string;
		longName?: string;
		symbol?: string;
		marketState?: string;
		// Crypto fields
		fromCurrency?: string;
		circulatingSupply?: YVal;
		volume24Hr?: YVal;
	};
	// summaryDetail module
	summaryDetail?: {
		previousClose?: YVal;
		open?: YVal;
		dayLow?: YVal;
		dayHigh?: YVal;
		regularMarketPreviousClose?: YVal;
		regularMarketOpen?: YVal;
		regularMarketDayLow?: YVal;
		regularMarketDayHigh?: YVal;
		dividendRate?: YVal;
		dividendYield?: YVal;
		payoutRatio?: YVal;
		beta?: YVal;
		trailingPE?: YVal;
		forwardPE?: YVal;
		volume?: YVal;
		regularMarketVolume?: YVal;
		averageVolume?: YVal;
		marketCap?: YVal;
		fiftyTwoWeekLow?: YVal;
		fiftyTwoWeekHigh?: YVal;
		allTimeHigh?: YVal;
		allTimeLow?: YVal;
		fiftyDayAverage?: YVal;
		twoHundredDayAverage?: YVal;
		currency?: string;
		priceToSalesTrailing12Months?: YVal;
		// Crypto
		circulatingSupply?: YVal;
		maxSupply?: YVal;
		totalSupply?: YVal;
		fullyDilutedValue?: YVal;
		volume24Hr?: YVal;
		startDate?: YVal;
		coinMarketCapLink?: string;
	};
	// defaultKeyStatistics module
	defaultKeyStatistics?: {
		enterpriseValue?: YVal;
		forwardPE?: YVal;
		profitMargins?: YVal;
		floatShares?: YVal;
		sharesOutstanding?: YVal;
		sharesShort?: YVal;
		trailingEps?: YVal;
		forwardEps?: YVal;
		bookValue?: YVal;
		priceToBook?: YVal;
		earningsQuarterlyGrowth?: YVal;
		netIncomeToCommon?: YVal;
		enterpriseToRevenue?: YVal;
		enterpriseToEbitda?: YVal;
		"52WeekChange"?: YVal;
		lastSplitFactor?: string;
		lastSplitDate?: YVal;
		lastDividendValue?: YVal;
		pegRatio?: YVal;
	};
	// financialData module
	financialData?: {
		currentPrice?: YVal;
		targetHighPrice?: YVal;
		targetLowPrice?: YVal;
		targetMeanPrice?: YVal;
		targetMedianPrice?: YVal;
		recommendationMean?: YVal;
		recommendationKey?: string;
		numberOfAnalystOpinions?: YVal;
		totalCash?: YVal;
		totalCashPerShare?: YVal;
		ebitda?: YVal;
		totalDebt?: YVal;
		quickRatio?: YVal;
		currentRatio?: YVal;
		totalRevenue?: YVal;
		debtToEquity?: YVal;
		revenuePerShare?: YVal;
		returnOnAssets?: YVal;
		returnOnEquity?: YVal;
		grossProfits?: YVal;
		freeCashflow?: YVal;
		operatingCashflow?: YVal;
		earningsGrowth?: YVal;
		revenueGrowth?: YVal;
		grossMargins?: YVal;
		ebitdaMargins?: YVal;
		operatingMargins?: YVal;
		profitMargins?: YVal;
	};
	// assetProfile module
	assetProfile?: {
		industry?: string;
		industryDisp?: string;
		sector?: string;
		sectorDisp?: string;
		longBusinessSummary?: string;
		fullTimeEmployees?: number;
		country?: string;
		city?: string;
		state?: string;
		website?: string;
	};
	// calendarEvents module
	calendarEvents?: {
		earnings?: {
			earningsDate?: YVal[];
		};
		exDividendDate?: YVal;
		dividendDate?: YVal;
	};
	// topHoldings module (ETFs)
	topHoldings?: {
		holdings: Array<{
			symbol: string;
			holdingName: string;
			holdingPercent: YVal;
		}>;
		sectorWeightings: Array<Record<string, YVal>>;
		stockPosition?: YVal;
		bondPosition?: YVal;
		cashPosition?: YVal;
		equityHoldings?: {
			priceToEarnings?: YVal;
			priceToBook?: YVal;
			priceToSales?: YVal;
			priceToCashflow?: YVal;
		};
	};
	// fundProfile module (ETFs)
	fundProfile?: {
		categoryName?: string;
		family?: string;
		legalType?: string;
		feesExpensesInvestment?: {
			totalNetAssets?: YVal;
			netExpRatio?: YVal;
			grossExpRatio?: YVal;
			annualReportExpenseRatio?: YVal;
		};
	};
	// fundPerformance module (ETFs)
	fundPerformance?: {
		performanceOverview?: {
			ytdReturnPct?: YVal;
			oneYearTotalReturn?: YVal;
			threeYearTotalReturn?: YVal;
			fiveYrAvgReturnPct?: YVal;
		};
	};
}

export interface SearchQuote {
	symbol: string;
	shortname?: string;
	longname?: string;
	quoteType: string;
	exchange: string;
	exchDisp?: string;
	isYahooFinance: boolean;
}

export interface NewsItem {
	uuid: string;
	title: string;
	publisher: string;
	link: string;
	providerPublishTime: number;
	type: string;
	relatedTickers?: string[];
}

// ── API functions ────────────────────────────────────────────────────

/**
 * Get chart data (OHLCV + basic quote meta).
 * No auth required. Works for stocks and crypto.
 *
 * Valid ranges: 1d, 5d, 1mo, 3mo, 6mo, 1y, 2y, 5y, 10y, ytd, max
 * Valid intervals: 1m, 2m, 5m, 15m, 30m, 60m, 90m, 1h, 1d, 5d, 1wk, 1mo, 3mo
 */
export async function chart(
	symbol: string,
	range: string = "1d",
	interval: string = "1d",
	signal?: AbortSignal,
): Promise<ChartResult> {
	const url = `${CHART_BASE}/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}&includePrePost=false`;
	const data = await fetchJson<any>(url, signal);
	if (!data.chart?.result?.length) {
		throw new Error(`No chart data for ${symbol}`);
	}
	return data.chart.result[0] as ChartResult;
}

/**
 * Get detailed quote summary (fundamentals, financials, profile).
 * Requires cookie+crumb auth.
 */
export async function quoteSummary(
	symbol: string,
	modules: string[] = ["price", "summaryDetail", "defaultKeyStatistics", "financialData", "assetProfile"],
	signal?: AbortSignal,
): Promise<QuoteSummary> {
	const url = `${SUMMARY_BASE}/${encodeURIComponent(symbol)}?modules=${modules.join(",")}`;
	const data = await fetchJsonAuth<any>(url, signal);
	if (!data.quoteSummary?.result?.length) {
		throw new Error(`No summary data for ${symbol}`);
	}
	return data.quoteSummary.result[0] as QuoteSummary;
}

/**
 * Search for symbols. No auth required.
 */
export async function search(
	query: string,
	quotesCount: number = 10,
	signal?: AbortSignal,
): Promise<SearchQuote[]> {
	const url = `${SEARCH_BASE}?q=${encodeURIComponent(query)}&quotesCount=${quotesCount}&newsCount=0`;
	const data = await fetchJson<any>(url, signal);
	return (data.quotes ?? []) as SearchQuote[];
}

/**
 * Get news for a symbol. No auth required.
 */
export async function news(
	query: string,
	count: number = 10,
	signal?: AbortSignal,
): Promise<NewsItem[]> {
	const url = `${SEARCH_BASE}?q=${encodeURIComponent(query)}&quotesCount=0&newsCount=${count}`;
	const data = await fetchJson<any>(url, signal);
	return (data.news ?? []) as NewsItem[];
}

// ── Symbol helpers ───────────────────────────────────────────────────

const KNOWN_CRYPTO = new Set([
	"btc", "eth", "sol", "xrp", "ada", "doge", "dot", "avax", "matic", "link",
	"uni", "atom", "ltc", "bch", "near", "apt", "sui", "arb", "op", "sei",
	"bnb", "trx", "shib", "pepe", "wif", "bonk", "jup", "render", "fet",
	"fil", "hbar", "icp", "vet", "algo", "xlm", "xtz", "eos", "aave", "mkr",
	"crv", "comp", "snx", "ldo", "rpl", "pendle", "gmx", "dydx", "inj",
	"tia", "mina", "kas", "ton", "ftm", "xmr", "zec", "dash",
]);

/**
 * Normalize a user-provided symbol for Yahoo Finance.
 * Crypto gets -USD suffix. Stocks stay as-is.
 */
export function normalizeSymbol(input: string): string {
	const clean = input.trim().toUpperCase();
	// Already has -USD suffix
	if (clean.endsWith("-USD")) return clean;
	// Known crypto — add -USD
	if (KNOWN_CRYPTO.has(clean.toLowerCase())) return `${clean}-USD`;
	return clean;
}

/**
 * Check if a symbol looks like crypto (for display purposes).
 */
export function isCrypto(symbol: string): boolean {
	return symbol.includes("-USD") || KNOWN_CRYPTO.has(symbol.toLowerCase());
}

/** Extract the raw value from a Yahoo Finance value object */
export { v, vs };
