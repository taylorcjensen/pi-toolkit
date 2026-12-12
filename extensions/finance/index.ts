/**
 * Finance extension for pi
 *
 * Tools:
 *   finance_quote — Unified price/metrics/history for stocks and crypto via Yahoo Finance.
 *                   Actions: quote (default), search, news, history.
 *                   No API key required.
 *
 *   finance_fred  — Economic data from FRED (Federal Reserve).
 *                   Actions: search, observations (default when series ID given).
 *                   Requires FRED_API_KEY.
 */

import { StringEnum } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import * as yahoo from "./yahoo.js";
import * as fred from "./fred.js";
import asciichart from "asciichart";
import { startSpinner, renderSpinner, type SpinnerDetails } from "../lib/spinner.js";

// ── Formatting helpers ──────────────────────────────────────────────

function fmt(n: number | null | undefined, decimals: number = 2): string {
	if (n == null || Number.isNaN(n)) return "—";
	if (Math.abs(n) >= 1e12) return `${(n / 1e12).toFixed(2)}T`;
	if (Math.abs(n) >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
	if (Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
	if (Math.abs(n) >= 1e3 && decimals <= 2) return `${(n / 1e3).toFixed(2)}K`;
	return n.toFixed(decimals);
}

function fmtPrice(n: number | null | undefined): string {
	if (n == null || Number.isNaN(n)) return "—";
	const abs = Math.abs(n);
	const sign = n < 0 ? "-" : "";
	if (abs >= 1) return `${sign}$${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
	if (abs >= 0.01) return `${sign}$${abs.toFixed(4)}`;
	return `${sign}$${abs.toFixed(8)}`;
}

function fmtPct(n: number | null | undefined): string {
	if (n == null || Number.isNaN(n)) return "—";
	const sign = n >= 0 ? "+" : "";
	return `${sign}${n.toFixed(2)}%`;
}

function fmtChange(n: number | null | undefined): string {
	if (n == null || Number.isNaN(n)) return "—";
	const sign = n >= 0 ? "+" : "-";
	const abs = Math.abs(n);
	return `${sign}${fmtPrice(abs)}`;
}

function fmtDuration(days: number | null | undefined): string {
	if (days == null || Number.isNaN(days)) return "";
	if (days >= 365 && days % 365 === 0) return `${days / 365}Y`;
	if (days >= 30 && days % 30 === 0) return `${days / 30}M`;
	return `${days}D`;
}

// ── Tool details interfaces ──────────────────────────────────────────

interface QuoteDetail {
	name?: string;
	symbol?: string;
	price?: number | null;
	changePct?: number | null;
	chartPrices?: number[];
	chartDates?: string[];
	chartDays?: number;
	chartScale?: "linear" | "log";
	rangeLow?: number | null;
	rangeHigh?: number | null;
	dayLow?: number | null;
	dayHigh?: number | null;
	w52Low?: number | null;
	w52High?: number | null;
	marketState?: string;
	analystRating?: string;
	targetPrice?: number | null;
	isCrypto?: boolean;
}

interface FinanceQuoteDetails extends SpinnerDetails {
	error?: string;
	count?: number;
	source?: string;
	points?: number;
	days?: number;
	durationLabel?: string;
	multi?: boolean;
	quotes?: QuoteDetail[];
	name?: string;
	symbol?: string;
	price?: number | null;
	changePct?: number | null;
	chartPrices?: number[];
	chartDates?: string[];
	chartDays?: number;
	chartScale?: "linear" | "log";
	rangeLow?: number | null;
	rangeHigh?: number | null;
	dayLow?: number | null;
	dayHigh?: number | null;
	w52Low?: number | null;
	w52High?: number | null;
	marketState?: string;
	analystRating?: string;
	targetPrice?: number | null;
	isCrypto?: boolean;
}

interface FinanceFredDetails extends SpinnerDetails {
	error?: string;
	count?: number;
	seriesId?: string;
	title?: string;
	observations?: number;
	latest?: { date: string; value: string } | null;
}

// ── Price timeline ──────────────────────────────────────────────────

interface PricePoint {
	date: string;
	price: number;
}

/**
 * Build a compact timeline with decreasing resolution:
 *   Last 24h:      hourly           (~24 pts)
 *   Last week:     every 8 hours    (~18 pts)
 *   Last month:    daily            (~23 pts)
 *   Last 3 months: weekly           (~9 pts)
 *   Last year:     monthly          (~9 pts)
 *   Last 10 years: yearly           (~9 pts)
 */
function resolveChartRequest(days: number): { range: string; interval: string; days: number } {
	if (days <= 1) return { range: "1d", interval: "5m", days };
	if (days <= 5) return { range: "5d", interval: "15m", days };
	if (days <= 30) return { range: "1mo", interval: "1d", days };
	if (days <= 90) return { range: "3mo", interval: "1d", days };
	if (days <= 180) return { range: "6mo", interval: "1d", days };
	if (days <= 365) return { range: "1y", interval: "1d", days };
	if (days <= 730) return { range: "2y", interval: "1d", days };
	if (days <= 1825) return { range: "5y", interval: "1wk", days };
	return { range: "10y", interval: "1wk", days };
}

function chartPoints(chartData: yahoo.ChartResult | null | undefined): PricePoint[] {
	if (!chartData?.timestamp) return [];
	const closes = chartData.indicators.quote[0].close;
	const points: PricePoint[] = [];
	for (let i = 0; i < chartData.timestamp.length; i++) {
		if (closes[i] != null) {
			points.push({ date: new Date(chartData.timestamp[i] * 1000).toISOString(), price: closes[i]! });
		}
	}
	return points;
}

function splitTimelineInputs(points: PricePoint[], days: number): { intraday: PricePoint[]; daily: PricePoint[] } {
	return days <= 5 ? { intraday: points, daily: [] } : { intraday: [], daily: points };
}

function formatChartDateLabel(date: string, chartDays: number): string {
	const dt = new Date(date);
	if (chartDays > 365) {
		return dt.toLocaleDateString("en-US", { month: "long", year: "numeric" });
	}
	return dt.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function logPrices(prices: number[]): number[] {
	return prices.map(price => Math.log(price));
}

function buildDateAxis(
	dates: string[],
	dataLength: number,
	chartWidth: number,
	padding: number,
	plotWidth: number,
	chartDays: number,
	minimumLabelGap: number = 2,
): { tickLine: string; labelLine: string } {
	const sampleLabels = [dates[0], dates[Math.floor((dataLength - 1) / 2)], dates[dataLength - 1]]
		.filter(Boolean)
		.map(date => formatChartDateLabel(date, chartDays));
	const widestLabel = Math.max(...sampleLabels.map(label => label.length));
	const maxLabelCount = Math.max(2, Math.min(dataLength, Math.floor(plotWidth / (widestLabel + minimumLabelGap))));
	let placed: Array<{ x: number; start: number; end: number; label: string }> = [];

	for (let labelCount = maxLabelCount; labelCount >= 2; labelCount--) {
		const candidateIndexes: number[] = [];
		for (let i = 0; i < labelCount; i++) {
			candidateIndexes.push(Math.round(i * (dataLength - 1) / (labelCount - 1)));
		}

		const candidates = candidateIndexes.map(idx => {
			const x = Math.round(idx * (plotWidth - 2) / (dataLength - 1)) + padding + 1;
			const label = formatChartDateLabel(dates[idx], chartDays);
			const start = Math.max(0, Math.min(chartWidth - label.length, x - Math.floor(label.length / 2)));
			return { x, start, end: start + label.length, label };
		});

		const hasOverlap = candidates.some((candidate, index) => {
			const previous = candidates[index - 1];
			return previous ? candidate.start < previous.end + minimumLabelGap : false;
		});
		if (!hasOverlap) {
			placed = candidates;
			break;
		}
	}

	placed.sort((a, b) => a.x - b.x);
	let tickLine = " ".repeat(chartWidth);
	let labelLine = " ".repeat(chartWidth);
	for (const { x, start, label } of placed) {
		if (x < tickLine.length) tickLine = tickLine.substring(0, x) + "╵" + tickLine.substring(x + 1);
		if (start + label.length <= labelLine.length) {
			labelLine = labelLine.substring(0, start) + label + labelLine.substring(start + label.length);
		}
	}
	return { tickLine, labelLine };
}

function buildTimeline(
	intraday: PricePoint[],
	daily: PricePoint[],
): PricePoint[] {
	const now = Date.now();
	const H = 3600_000;
	const D = 86400_000;

	const all = [...intraday, ...daily].sort((a, b) =>
		new Date(a.date).getTime() - new Date(b.date).getTime(),
	);

	const result: PricePoint[] = [];
	const usedSlots = new Set<string>();

	const buckets: [number, number][] = [
		[1 * D,          1 * H],        // last 24h:    hourly
		[7 * D,          8 * H],        // last week:   every 8h
		[30 * D,         1 * D],        // last month:  daily
		[90 * D,         7 * D],        // last 3mo:    weekly
		[365 * D,        30 * D],       // last year:   monthly
		[10 * 365 * D,   365 * D],      // last 10y:    yearly
	];

	for (const p of all) {
		const ts = new Date(p.date).getTime();
		const age = now - ts;
		if (age < 0) continue;

		let slotSize = 0;
		for (const [maxAge, size] of buckets) {
			if (age < maxAge) { slotSize = size; break; }
		}
		if (slotSize === 0) continue;

		const slot = Math.floor(ts / slotSize);
		const key = `${slotSize}-${slot}`;
		if (usedSlots.has(key)) continue;
		usedSlots.add(key);
		result.push(p);
	}

	result.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
	return result;
}

function formatTimeline(points: PricePoint[]): string {
	if (!points.length) return "";

	const lines: string[] = ["", "**Price History:**", ""];
	const now = Date.now();
	const H = 3600_000;
	const D = 86400_000;

	const fmtAge = (age: number): string => {
		if (age < H) return `${Math.round(age / 60_000)}m ago`;
		if (age < D) return `${Math.round(age / H)}h ago`;
		if (age < 30 * D) return `${Math.round(age / D)}d ago`;
		if (age < 365 * D) return `${(age / (30 * D)).toFixed(1)}mo ago`;
		return `${(age / (365 * D)).toFixed(1)}y ago`;
	};

	const fmtDate = (p: PricePoint, age: number): string => {
		if (age < 7 * D) return p.date.slice(0, 16).replace("T", " ");
		return p.date.slice(0, 10);
	};

	lines.push("| Age        | Date             | Price |");
	lines.push("|------------|------------------|-------|");
	for (const p of points) {
		const age = now - new Date(p.date).getTime();
		lines.push(`| ${fmtAge(age).padEnd(10)} | ${fmtDate(p, age).padEnd(16)} | ${fmtPrice(p.price)} |`);
	}

	if (points.length >= 2) {
		const first = points[0];
		const last = points[points.length - 1];
		const totalChange = last.price - first.price;
		const totalPct = (totalChange / first.price) * 100;
		lines.push("");
		lines.push(`*${points.length} points · Overall: ${fmtChange(totalChange)} (${fmtPct(totalPct)}) since ${first.date.slice(0, 10)}*`);
	}

	return lines.join("\n");
}

// ── Build unified quote from Yahoo data ─────────────────────────────

function formatQuote(
	summary: yahoo.QuoteSummary,
	timeline: PricePoint[],
): string {
	const p = summary.price ?? {};
	const sd = summary.summaryDetail ?? {};
	const ks = summary.defaultKeyStatistics ?? {};
	const fd = summary.financialData ?? {};
	const ap = summary.assetProfile ?? {};
	const v = yahoo.v;

	const ce = summary.calendarEvents ?? {};
	const th = summary.topHoldings;
	const fp = summary.fundProfile;
	const fperf = summary.fundPerformance;

	const name = p.longName ?? p.shortName ?? p.symbol ?? "Unknown";
	const symbol = p.symbol ?? "";
	const isETF = p.quoteType === "ETF";
	const isCrypto = p.quoteType === "CRYPTOCURRENCY";

	// Use the most current price: pre-market > post-market > regular
	// Fall back to regular market data if extended hours data is missing
	const marketState = p.marketState as string | undefined;
	let price: number | null = v(p.regularMarketPrice);
	let change: number | null = v(p.regularMarketChange);
	let changePct: number | null = p.regularMarketChangePercent ? p.regularMarketChangePercent.raw * 100 : null;

	if ((marketState === "PRE" || marketState === "PREPRE") && (p as any).preMarketPrice?.raw) {
		price = (p as any).preMarketPrice.raw;
		change = (p as any).preMarketChange?.raw ?? change;
		changePct = (p as any).preMarketChangePercent?.raw != null
			? (p as any).preMarketChangePercent.raw * 100 : changePct;
	} else if ((marketState === "POST" || marketState === "POSTPOST" || marketState === "CLOSED") && (p as any).postMarketPrice?.raw) {
		price = (p as any).postMarketPrice.raw;
		change = (p as any).postMarketChange?.raw ?? change;
		changePct = (p as any).postMarketChangePercent?.raw != null
			? (p as any).postMarketChangePercent.raw * 100 : changePct;
	}

	const lines: string[] = [];
	const changePart = change != null ? ` ${fmtChange(change)} (${fmtPct(changePct)})` : "";

	lines.push(`## ${name} (${symbol})`);
	lines.push("");
	lines.push(`**Price:** ${fmtPrice(price)}${changePart}`);

	// OHLC
	const ohlc: string[] = [];
	if (v(sd.regularMarketOpen) != null) ohlc.push(`Open: ${fmtPrice(v(sd.regularMarketOpen))}`);
	if (v(sd.regularMarketDayHigh) != null) ohlc.push(`High: ${fmtPrice(v(sd.regularMarketDayHigh))}`);
	if (v(sd.regularMarketDayLow) != null) ohlc.push(`Low: ${fmtPrice(v(sd.regularMarketDayLow))}`);
	if (v(sd.regularMarketPreviousClose) != null) ohlc.push(`Prev Close: ${fmtPrice(v(sd.regularMarketPreviousClose))}`);
	if (ohlc.length) lines.push(ohlc.join(" · "));

	// 52W range
	if (v(sd.fiftyTwoWeekLow) != null && v(sd.fiftyTwoWeekHigh) != null) {
		lines.push(`52W Range: ${fmtPrice(v(sd.fiftyTwoWeekLow))} — ${fmtPrice(v(sd.fiftyTwoWeekHigh))}`);
	}

	// Market data
	const market: string[] = [];
	if (v(p.marketCap) != null) market.push(`Market Cap: $${fmt(v(p.marketCap))}`);
	if (v(sd.regularMarketVolume) != null) {
		let volStr = `Volume: ${fmt(v(sd.regularMarketVolume), 0)}`;
		// Volume vs average ratio
		const avgVol = v(sd.averageVolume);
		if (avgVol && avgVol > 0) {
			const volRatio = v(sd.regularMarketVolume)! / avgVol;
			volStr += ` (${volRatio.toFixed(1)}x avg)`;
		}
		market.push(volStr);
	}
	if (market.length) lines.push(market.join(" · "));

	// ATH/ATL
	if (v(sd.allTimeHigh) != null) {
		const athPct = price && v(sd.allTimeHigh) ? ((price - v(sd.allTimeHigh)!) / v(sd.allTimeHigh)!) * 100 : null;
		lines.push(`ATH: ${fmtPrice(v(sd.allTimeHigh))}${athPct != null ? ` (${fmtPct(athPct)} from ATH)` : ""}`);
	}
	if (v(sd.allTimeLow) != null) {
		lines.push(`ATL: ${fmtPrice(v(sd.allTimeLow))}`);
	}

	// Moving averages with above/below indicator
	if (v(sd.fiftyDayAverage) != null || v(sd.twoHundredDayAverage) != null) {
		const ma: string[] = [];
		if (v(sd.fiftyDayAverage) != null && price != null) {
			const pct = ((price - v(sd.fiftyDayAverage)!) / v(sd.fiftyDayAverage)!) * 100;
			const dir = pct >= 0 ? "▲" : "▼";
			ma.push(`50D MA: ${fmtPrice(v(sd.fiftyDayAverage))} ${dir}${Math.abs(pct).toFixed(1)}%`);
		}
		if (v(sd.twoHundredDayAverage) != null && price != null) {
			const pct = ((price - v(sd.twoHundredDayAverage)!) / v(sd.twoHundredDayAverage)!) * 100;
			const dir = pct >= 0 ? "▲" : "▼";
			ma.push(`200D MA: ${fmtPrice(v(sd.twoHundredDayAverage))} ${dir}${Math.abs(pct).toFixed(1)}%`);
		}
		lines.push(ma.join(" · "));
	}

	// Supply (crypto)
	if (isCrypto) {
		const supply: string[] = [];
		if (v(sd.circulatingSupply) != null) supply.push(`Circulating: ${fmt(v(sd.circulatingSupply), 0)}`);
		if (v(sd.totalSupply) != null) supply.push(`Total: ${fmt(v(sd.totalSupply), 0)}`);
		if (v(sd.maxSupply) != null) supply.push(`Max: ${fmt(v(sd.maxSupply), 0)}`);
		if (supply.length) lines.push(`Supply: ${supply.join(" · ")}`);
		if (v(sd.fullyDilutedValue) != null) lines.push(`Fully Diluted Val: $${fmt(v(sd.fullyDilutedValue))}`);
		// Vol/MCap ratio
		if (v(sd.regularMarketVolume) != null && v(p.marketCap) != null && v(p.marketCap)! > 0) {
			const volMcap = (v(sd.regularMarketVolume)! / v(p.marketCap)!) * 100;
			lines.push(`Vol/MCap (24h): ${volMcap.toFixed(2)}%`);
		}
		if (sd.startDate) lines.push(`Start Date: ${sd.startDate.fmt ?? ""}`);
	}

	// Fundamentals (stocks)
	if (!isCrypto) {
		const fundies: string[] = [];
		if (v(sd.trailingPE) != null) fundies.push(`P/E: ${v(sd.trailingPE)!.toFixed(2)}`);
		if (v(sd.forwardPE) != null) fundies.push(`Fwd P/E: ${v(sd.forwardPE)!.toFixed(2)}`);
		if (v(ks.trailingEps) != null) fundies.push(`EPS: $${v(ks.trailingEps)!.toFixed(2)}`);
		if (v(ks.pegRatio) != null) fundies.push(`PEG: ${v(ks.pegRatio)!.toFixed(2)}`);
		if (fundies.length) lines.push(fundies.join(" · "));

		// Valuation
		const val: string[] = [];
		if (v(sd.priceToSalesTrailing12Months) != null) val.push(`P/S: ${v(sd.priceToSalesTrailing12Months)!.toFixed(2)}`);
		if (v(ks.enterpriseToRevenue) != null) val.push(`EV/Rev: ${v(ks.enterpriseToRevenue)!.toFixed(2)}`);
		if (v(ks.enterpriseToEbitda) != null) val.push(`EV/EBITDA: ${v(ks.enterpriseToEbitda)!.toFixed(2)}`);
		if (val.length) lines.push(val.join(" · "));

		if (v(sd.dividendYield) != null) {
			const divParts: string[] = [`Div Yield: ${(v(sd.dividendYield)! * 100).toFixed(2)}%`];
			if (v(sd.dividendRate) != null) divParts.push(`Rate: $${v(sd.dividendRate)!.toFixed(2)}`);
			if (v(sd.payoutRatio) != null) divParts.push(`Payout: ${(v(sd.payoutRatio)! * 100).toFixed(1)}%`);
			lines.push(divParts.join(" · "));
		}

		if (v(sd.beta) != null) lines.push(`Beta: ${v(sd.beta)!.toFixed(2)}`);

		// Growth
		const growth: string[] = [];
		if (v(fd.revenueGrowth) != null) growth.push(`Revenue Growth: ${fmtPct(v(fd.revenueGrowth)! * 100)}`);
		if (v(fd.earningsGrowth) != null) growth.push(`Earnings Growth: ${fmtPct(v(fd.earningsGrowth)! * 100)}`);
		if (growth.length) lines.push(growth.join(" · "));

		// Margins
		const margins: string[] = [];
		if (v(fd.grossMargins) != null) margins.push(`Gross: ${(v(fd.grossMargins)! * 100).toFixed(1)}%`);
		if (v(fd.operatingMargins) != null) margins.push(`Operating: ${(v(fd.operatingMargins)! * 100).toFixed(1)}%`);
		if (v(fd.profitMargins) != null) margins.push(`Net: ${(v(fd.profitMargins)! * 100).toFixed(1)}%`);
		if (margins.length) lines.push(`Margins — ${margins.join(" · ")}`);

		// Efficiency
		const eff: string[] = [];
		if (v(fd.returnOnEquity) != null) eff.push(`ROE: ${(v(fd.returnOnEquity)! * 100).toFixed(1)}%`);
		if (v(fd.returnOnAssets) != null) eff.push(`ROA: ${(v(fd.returnOnAssets)! * 100).toFixed(1)}%`);
		if (v(fd.debtToEquity) != null) eff.push(`D/E: ${v(fd.debtToEquity)!.toFixed(1)}`);
		if (eff.length) lines.push(eff.join(" · "));

		// Cash & debt
		const balance: string[] = [];
		if (v(fd.totalCash) != null) balance.push(`Cash: $${fmt(v(fd.totalCash))}`);
		if (v(fd.totalDebt) != null) balance.push(`Debt: $${fmt(v(fd.totalDebt))}`);
		if (v(fd.freeCashflow) != null) balance.push(`FCF: $${fmt(v(fd.freeCashflow))}`);
		if (balance.length) lines.push(balance.join(" · "));

		// Enterprise value
		if (v(ks.enterpriseValue) != null) lines.push(`Enterprise Value: $${fmt(v(ks.enterpriseValue))}`);

		// Analyst
		if (fd.recommendationKey || v(fd.targetMeanPrice) != null) {
			const analyst: string[] = [];
			if (fd.recommendationKey) analyst.push(`Rating: ${fd.recommendationKey.toUpperCase()}`);
			if (v(fd.targetMeanPrice) != null) {
				analyst.push(`Target: ${fmtPrice(v(fd.targetMeanPrice))}`);
				// Upside/downside
				if (price != null) {
					const upside = ((v(fd.targetMeanPrice)! - price) / price) * 100;
					analyst.push(`(${fmtPct(upside)} ${upside >= 0 ? "upside" : "downside"})`);
				}
			}
			if (v(fd.numberOfAnalystOpinions) != null) analyst.push(`${v(fd.numberOfAnalystOpinions)} analysts`);
			lines.push(analyst.join(" · "));
			// Target range
			if (v(fd.targetLowPrice) != null && v(fd.targetHighPrice) != null) {
				lines.push(`Target Range: ${fmtPrice(v(fd.targetLowPrice))} — ${fmtPrice(v(fd.targetHighPrice))}`);
			}
		}

		// Company info
		const info: string[] = [];
		if (ap.industryDisp ?? ap.industry) info.push(`Industry: ${ap.industryDisp ?? ap.industry}`);
		if (ap.sectorDisp ?? ap.sector) info.push(`Sector: ${ap.sectorDisp ?? ap.sector}`);
		if (info.length) lines.push(info.join(" · "));
		if (ap.country) lines.push(`${ap.city ? ap.city + ", " : ""}${ap.state ? ap.state + ", " : ""}${ap.country}${ap.fullTimeEmployees ? ` · ${fmt(ap.fullTimeEmployees, 0)} employees` : ""}`);
		if (ap.website) lines.push(`Web: ${ap.website}`);
	}

	// Shares (stocks)
	if (!isCrypto && !isETF && v(ks.sharesOutstanding) != null) {
		const shares: string[] = [`Shares Out: ${fmt(v(ks.sharesOutstanding), 0)}`];
		if (v(ks.floatShares) != null) shares.push(`Float: ${fmt(v(ks.floatShares), 0)}`);
		if (v(ks.sharesShort) != null) {
			let shortStr = `Short: ${fmt(v(ks.sharesShort), 0)}`;
			if (v(ks.floatShares) && v(ks.floatShares)! > 0) {
				const shortPct = (v(ks.sharesShort)! / v(ks.floatShares)!) * 100;
				shortStr += ` (${shortPct.toFixed(1)}% of float)`;
			}
			shares.push(shortStr);
		}
		lines.push(shares.join(" · "));
	}

	// Earnings date
	if (ce.earnings?.earningsDate?.length) {
		const dates = ce.earnings.earningsDate.map(d => d.fmt).filter(Boolean);
		if (dates.length) lines.push(`Next Earnings: ${dates.join(" — ")}`);
	}

	// ETF data
	if (isETF) {
		// Fund info
		const fundInfo: string[] = [];
		if (fp?.family) fundInfo.push(`Family: ${fp.family}`);
		if (fp?.categoryName) fundInfo.push(`Category: ${fp.categoryName}`);
		const expRatio = (fp?.feesExpensesInvestment as any)?.annualReportExpenseRatio ?? fp?.feesExpensesInvestment?.netExpRatio;
		if (expRatio?.raw != null) fundInfo.push(`Expense Ratio: ${(expRatio.raw * 100).toFixed(2)}%`);
		if (fp?.feesExpensesInvestment?.totalNetAssets?.raw) fundInfo.push(`AUM: $${fmt(fp.feesExpensesInvestment.totalNetAssets.raw * 1e6)}`);
		if (fundInfo.length) lines.push(fundInfo.join(" · "));

		// Performance
		if (fperf?.performanceOverview) {
			const po = fperf.performanceOverview;
			const perf: string[] = [];
			if (po.ytdReturnPct) perf.push(`YTD: ${po.ytdReturnPct.fmt}`);
			if (po.oneYearTotalReturn) perf.push(`1Y: ${po.oneYearTotalReturn.fmt}`);
			if (po.threeYearTotalReturn) perf.push(`3Y: ${po.threeYearTotalReturn.fmt}`);
			if (po.fiveYrAvgReturnPct) perf.push(`5Y: ${po.fiveYrAvgReturnPct.fmt}`);
			if (perf.length) lines.push(`Returns — ${perf.join(" · ")}`);
		}

		// Top holdings
		if (th?.holdings?.length) {
			lines.push("");
			lines.push("**Top Holdings:**");
			lines.push("");
			lines.push("| Symbol | Name | Weight |");
			lines.push("|--------|------|--------|");
			for (const h of th.holdings) {
				const pct = h.holdingPercent ? (h.holdingPercent.raw * 100).toFixed(2) + "%" : "—";
				lines.push(`| ${h.symbol} | ${h.holdingName} | ${pct} |`);
			}
		}

		// Sector weightings
		if (th?.sectorWeightings?.length) {
			const sectors = th.sectorWeightings
				.flatMap(s => Object.entries(s))
				.filter(([_, val]) => val && typeof val === "object" && "raw" in val && (val as any).raw > 0)
				.map(([name, val]) => ({ name: name.replace(/_/g, " "), pct: ((val as any).raw * 100).toFixed(1) }))
				.sort((a, b) => parseFloat(b.pct) - parseFloat(a.pct));

			if (sectors.length) {
				lines.push("");
				lines.push("**Sector Breakdown:**");
				lines.push("");
				lines.push("| Sector | Weight |");
				lines.push("|--------|--------|");
				for (const s of sectors) {
					lines.push(`| ${s.name} | ${s.pct}% |`);
				}
			}
		}
	}

	// Price timeline
	if (timeline.length > 0) {
		lines.push(formatTimeline(timeline));
	}

	lines.push("");
	lines.push("*Source: Yahoo Finance*");

	return lines.join("\n");
}

// ── Extension entry point ────────────────────────────────────────────

export default function (pi: ExtensionAPI) {

	// ── finance_quote ────────────────────────────────────────────────

	const financeQuoteParams = Type.Object({
		symbol: Type.String({ description: "Ticker symbol (e.g. AAPL, BTC, ETH) or search query" }),
		action: Type.Optional(StringEnum(
			["quote", "search", "news", "history"] as const,
			{ description: "Action to perform (default: quote)" },
		)),
		days: Type.Optional(Type.Number({
			description: "Chart/history duration in days for quote and history actions (default: quote 90, history 30; max 10 years)",
			minimum: 1,
			maximum: 3650,
		})),
		scale: Type.Optional(StringEnum(
			["linear", "log"] as const,
			{ description: "Chart scale (default: linear; use log for logarithmic price scale)" },
		)),
	});

	pi.registerTool<typeof financeQuoteParams, FinanceQuoteDetails>({
		name: "finance_quote",
		label: "Finance",
		exposure: "deferred",
		description:
			"Look up market quotes and financial data for stocks, ETFs, and cryptocurrencies. Always renders a chart when price data is available. Returns unified price, market cap, volume, " +
			"and key metrics. Uses Yahoo Finance. " +
			"Use action='search' to find symbols, 'news' for company news (stocks only), " +
			"'history' for historical price data. Default action is 'quote'.",
		parameters: financeQuoteParams,

		async execute(_id, params, signal, onUpdate, _ctx) {
			const action = params.action ?? "quote";
			const symbol = params.symbol.trim();
			const chartScale = params.scale ?? "linear";

			// ── Search ──
			if (action === "search") {
				const stopSpinner = startSpinner(onUpdate, "Searching…");
				try {
					const results = await yahoo.search(symbol, 15, signal);
					if (!results.length) {
						stopSpinner();
						return { content: [{ type: "text", text: `No results for "${symbol}".` }], details: { count: 0 } };
					}

					let md = `## Search results for "${symbol}"\n\n`;
					for (const r of results) {
						if (!r.isYahooFinance) continue;
						md += `- **${r.symbol}** — ${r.shortname ?? r.longname ?? ""} (${r.quoteType}, ${r.exchDisp ?? r.exchange})\n`;
					}

					stopSpinner();
					return {
						content: [{ type: "text", text: md }],
						details: { count: results.filter(r => r.isYahooFinance).length },
					};
				} catch (e: any) {
					stopSpinner();
					return { content: [{ type: "text", text: `Error: ${e.message}` }], details: { error: e.message }, isError: true };
				}
			}

			// ── News ──
			if (action === "news") {
				const stopSpinner = startSpinner(onUpdate, "Fetching news…");
				try {
					const items = await yahoo.news(symbol, 15, signal);
					if (!items.length) {
						stopSpinner();
						return { content: [{ type: "text", text: `No recent news for "${symbol}".` }], details: { count: 0 } };
					}

					let md = `## News for ${symbol.toUpperCase()}\n\n`;
					for (const n of items) {
						const date = new Date(n.providerPublishTime * 1000).toISOString().slice(0, 10);
						md += `- **${n.title}** (${n.publisher}, ${date})\n`;
						md += `  ${n.link}\n\n`;
					}

					stopSpinner();
					return {
						content: [{ type: "text", text: md }],
						details: { count: items.length },
					};
				} catch (e: any) {
					stopSpinner();
					return { content: [{ type: "text", text: `Error: ${e.message}` }], details: { error: e.message }, isError: true };
				}
			}

			// ── History ──
			if (action === "history") {
				const days = params.days ?? 30;
				const stopSpinner = startSpinner(onUpdate, "Fetching history…");
				try {
					const sym = yahoo.normalizeSymbol(symbol);
					const chartRequest = resolveChartRequest(days);
					const chartData = await yahoo.chart(sym, chartRequest.range, chartRequest.interval, signal);
					const points = chartPoints(chartData);
					const timelineInputs = splitTimelineInputs(points, days);
					const timeline = buildTimeline(timelineInputs.intraday, timelineInputs.daily);

					const name = chartData.meta.longName ?? chartData.meta.shortName ?? sym;
					let md = `## ${name} (${sym}) — ${days}-day price history\n`;
					md += formatTimeline(timeline);
					md += `\n\n*Source: Yahoo Finance · ${points.length} raw data points*\n`;

					stopSpinner();
					return {
						content: [{ type: "text", text: md }],
						details: {
							source: "yahoo",
							points: timeline.length,
							days,
							chartPrices: points.map(p => p.price),
							chartDates: points.map(p => p.date),
							chartDays: days,
							chartScale,
						},
					};
				} catch (e: any) {
					stopSpinner();
					return { content: [{ type: "text", text: `Error: ${e.message}` }], details: { error: e.message }, isError: true };
				}
			}

			// ── Quote (default) — supports comma-separated symbols ──
			const symbols = symbol.split(/[,\s]+/).map(s => s.trim()).filter(Boolean);
			const stopSpinner = startSpinner(onUpdate, `Looking up ${symbols.join(", ")}…`);
			try {
				// Fetch all symbols in parallel
				const quoteChartDays = params.days ?? 90;
				const quoteChartRequest = resolveChartRequest(quoteChartDays);
				const fetchOne = async (rawSym: string) => {
					const sym = yahoo.normalizeSymbol(rawSym);
					const [summaryOrNull, chartIntraday, chartLongTerm, chartForDisplay] = await Promise.all([
						yahoo.quoteSummary(sym, ["price", "summaryDetail", "defaultKeyStatistics", "financialData", "assetProfile", "calendarEvents", "topHoldings", "fundProfile", "fundPerformance"], signal).catch(() => null),
						yahoo.chart(sym, "1d", "1h", signal).catch(() => null),
						yahoo.chart(sym, "10y", "1d", signal).catch(() => null),
						yahoo.chart(sym, quoteChartRequest.range, quoteChartRequest.interval, signal).catch(() => null),
					]);

					const summary: yahoo.QuoteSummary = summaryOrNull ?? (() => {
						const meta = chartIntraday?.meta ?? chartLongTerm?.meta;
						if (!meta) throw new Error(`No data found for "${rawSym}"`);
						return {
							price: {
								regularMarketPrice: { raw: meta.regularMarketPrice, fmt: "" },
								regularMarketDayHigh: { raw: meta.regularMarketDayHigh, fmt: "" },
								regularMarketDayLow: { raw: meta.regularMarketDayLow, fmt: "" },
								regularMarketVolume: { raw: meta.regularMarketVolume, fmt: "" },
								regularMarketPreviousClose: { raw: meta.chartPreviousClose, fmt: "" },
								symbol: meta.symbol,
								shortName: meta.shortName,
								longName: meta.longName,
								currency: meta.currency,
								exchangeName: meta.fullExchangeName ?? meta.exchangeName,
								quoteType: meta.instrumentType,
							} as any,
							summaryDetail: {
								fiftyTwoWeekHigh: { raw: meta.fiftyTwoWeekHigh, fmt: "" },
								fiftyTwoWeekLow: { raw: meta.fiftyTwoWeekLow, fmt: "" },
								regularMarketDayHigh: { raw: meta.regularMarketDayHigh, fmt: "" },
								regularMarketDayLow: { raw: meta.regularMarketDayLow, fmt: "" },
								regularMarketPreviousClose: { raw: meta.chartPreviousClose, fmt: "" },
								regularMarketVolume: { raw: meta.regularMarketVolume, fmt: "" },
							} as any,
						};
					})();

					// Build timeline
					const intradayPoints: PricePoint[] = [];
					if (chartIntraday?.timestamp) {
						const closes = chartIntraday.indicators.quote[0].close;
						for (let i = 0; i < chartIntraday.timestamp.length; i++) {
							if (closes[i] != null) {
								intradayPoints.push({ date: new Date(chartIntraday.timestamp[i] * 1000).toISOString(), price: closes[i]! });
							}
						}
					}
					const dailyPoints: PricePoint[] = [];
					if (chartLongTerm?.timestamp) {
						const closes = chartLongTerm.indicators.quote[0].close;
						for (let i = 0; i < chartLongTerm.timestamp.length; i++) {
							if (closes[i] != null) {
								dailyPoints.push({ date: new Date(chartLongTerm.timestamp[i] * 1000).toISOString(), price: closes[i]! });
							}
						}
					}
					const timeline = buildTimeline(intradayPoints, dailyPoints);

					const displayChartPoints = chartPoints(chartForDisplay);
					const chartPrices = displayChartPoints.map(p => p.price);
					const chartDates = displayChartPoints.map(p => p.date);

					const price = yahoo.v(summary.price?.regularMarketPrice);
					const changePct = summary.price?.regularMarketChangePercent
						? summary.price.regularMarketChangePercent.raw * 100
						: null;
					const vf = yahoo.v;
					const sd = summary.summaryDetail ?? {};
					const fd = summary.financialData ?? {};

					return {
						md: formatQuote(summary, timeline),
						holdings: summary.topHoldings?.holdings ?? [],
						sectorWeightings: summary.topHoldings?.sectorWeightings ?? [],
						isETF: summary.price?.quoteType === "ETF",
						detail: {
							name: summary.price?.longName ?? summary.price?.shortName ?? sym,
							symbol: sym,
							price,
							changePct,
							chartPrices,
							chartDates,
							chartDays: quoteChartDays,
							chartScale,
							rangeLow: chartPrices.length ? Math.min(...chartPrices) : null,
							rangeHigh: chartPrices.length ? Math.max(...chartPrices) : null,
							dayLow: vf(sd.regularMarketDayLow),
							dayHigh: vf(sd.regularMarketDayHigh),
							w52Low: vf(sd.fiftyTwoWeekLow),
							w52High: vf(sd.fiftyTwoWeekHigh),
							marketState: summary.price?.marketState,
							analystRating: fd.recommendationKey,
							targetPrice: vf(fd.targetMeanPrice),
							isCrypto: summary.price?.quoteType === "CRYPTOCURRENCY",
						},
					};
				};

				const results = await Promise.all(symbols.map(fetchOne));

				// Combine text output
				let md = results.map(r => r.md).join("\n\n---\n\n");

				// ETF overlap analysis (when multiple ETFs)
				const etfResults = results.filter(r => r.isETF && r.holdings.length > 0);
				if (etfResults.length >= 2) {
					md += "\n\n---\n\n## ETF Overlap Analysis\n\n";

					// Build holdings map: symbol → { name, etfs: { etfSymbol: weight } }
					const holdingsMap = new Map<string, { name: string; etfs: Map<string, number> }>();
					for (const etf of etfResults) {
						for (const h of etf.holdings) {
							if (!holdingsMap.has(h.symbol)) {
								holdingsMap.set(h.symbol, { name: h.holdingName, etfs: new Map() });
							}
							holdingsMap.get(h.symbol)!.etfs.set(etf.detail.symbol, (h.holdingPercent?.raw ?? 0) * 100);
						}
					}

					// Find overlapping holdings (in 2+ ETFs)
					const overlaps = [...holdingsMap.entries()]
						.filter(([_, data]) => data.etfs.size >= 2)
						.sort((a, b) => {
							// Sort by number of ETFs containing it, then by max weight
							if (b[1].etfs.size !== a[1].etfs.size) return b[1].etfs.size - a[1].etfs.size;
							const maxA = Math.max(...a[1].etfs.values());
							const maxB = Math.max(...b[1].etfs.values());
							return maxB - maxA;
						});

					if (overlaps.length > 0) {
						// Build header
						const etfSymbols = etfResults.map(r => r.detail.symbol);
						md += "**Overlapping Holdings:**\n\n";
						md += `| Stock | Name | ${etfSymbols.join(" | ")} |\n`;
						md += `|-------|------|${etfSymbols.map(() => "------").join("|")}|\n`;
						for (const [sym, data] of overlaps) {
							const weights = etfSymbols.map(e => {
								const w = data.etfs.get(e);
								return w != null ? `${w.toFixed(2)}%` : "—";
							});
							md += `| ${sym} | ${data.name} | ${weights.join(" | ")} |\n`;
						}

						// Overlap summary
						const totalHoldings = new Set([...holdingsMap.keys()]);
						const overlapPct = (overlaps.length / totalHoldings.size * 100).toFixed(1);
						md += `\n*${overlaps.length} of ${totalHoldings.size} holdings overlap (${overlapPct}%)*\n`;
					} else {
						md += "No overlapping holdings found in top 10.\n";
					}

					// Sector comparison
					md += "\n**Sector Comparison:**\n\n";
					const allSectors = new Map<string, Map<string, number>>();
					for (const etf of etfResults) {
						for (const sw of etf.sectorWeightings) {
							for (const [sector, val] of Object.entries(sw)) {
								if (val && typeof val === "object" && "raw" in val) {
									const pct = (val as any).raw * 100;
									if (pct > 0) {
										if (!allSectors.has(sector)) allSectors.set(sector, new Map());
										allSectors.get(sector)!.set(etf.detail.symbol, pct);
									}
								}
							}
						}
					}

					if (allSectors.size > 0) {
						const etfSymbols = etfResults.map(r => r.detail.symbol);
						const sortedSectors = [...allSectors.entries()].sort((a, b) => {
							const avgA = [...a[1].values()].reduce((s, v) => s + v, 0) / a[1].size;
							const avgB = [...b[1].values()].reduce((s, v) => s + v, 0) / b[1].size;
							return avgB - avgA;
						});

						md += `| Sector | ${etfSymbols.join(" | ")} |\n`;
						md += `|--------|${etfSymbols.map(() => "------").join("|")}|\n`;
						for (const [sector, weights] of sortedSectors) {
							const vals = etfSymbols.map(e => {
								const w = weights.get(e);
								return w != null ? `${w.toFixed(1)}%` : "—";
							});
							md += `| ${sector.replace(/_/g, " ")} | ${vals.join(" | ")} |\n`;
						}
					}
				}

				stopSpinner();

				if (results.length === 1) {
					// Single symbol — flat details
					return {
						content: [{ type: "text", text: md }],
						details: results[0].detail,
					};
				} else {
					// Multiple symbols — array of details for overlay chart
					return {
						content: [{ type: "text", text: md }],
						details: {
							multi: true,
							quotes: results.map(r => r.detail),
						},
					};
				}
			} catch (e: any) {
				stopSpinner();
				return { content: [{ type: "text", text: `Error: ${e.message}` }], details: { error: e.message }, isError: true };
			}
		},

		renderCall(args, theme) {
			let text = theme.fg("toolTitle", theme.bold("finance_quote "));
			const action = args.action ?? "quote";
			if (action !== "quote") text += theme.fg("dim", `${action} `);
			text += theme.fg("muted", args.symbol.toUpperCase());
			if (args.days) text += theme.fg("dim", ` (${fmtDuration(args.days)})`);
			if (args.scale === "log") text += theme.fg("dim", " log");
			return new Text(text, 0, 0);
		},

		renderResult(result, { isPartial }, theme) {
			if (isPartial) return renderSpinner(result.details?.spinnerFrame ?? 0, result.details?.spinnerLabel ?? "Looking up…", theme);

			const d = result.details;
			if (d?.error) return new Text(theme.fg("error", `✗ ${d.error}`), 0, 0);

			// Search result
			if (d?.count !== undefined && !d?.price) {
				return new Text(theme.fg("success", `✓ ${d.count} results`), 0, 0);
			}

			// History result
			if (d?.points !== undefined) {
				const lines = [
					theme.fg("success", `✓ ${d.points} data points`) +
					theme.fg("dim", ` (${d.days}d)`),
				];

				if (d.chartPrices?.length >= 5 && d.chartDates?.length === d.chartPrices.length) {
					try {
						const prices: number[] = d.chartPrices;
						const dates: string[] = d.chartDates;
						const maxLabel = fmtPrice(Math.max(...prices));
						const minLabel = fmtPrice(Math.min(...prices));
						const labelWidth = Math.max(maxLabel.length, minLabel.length) + 1;
						const termWidth = process.stdout.columns || 80;
						const maxDataPoints = termWidth - labelWidth - 3;
						let plotPrices = prices;
						let plotDates = dates;
						if (prices.length > maxDataPoints && maxDataPoints > 10) {
							const step = Math.ceil(prices.length / maxDataPoints);
							plotPrices = prices.filter((_, i) => i % step === 0 || i === prices.length - 1);
							plotDates = dates.filter((_, i) => i % step === 0 || i === dates.length - 1);
						}

						const useLogScale = d.chartScale === "log";
						const chart = asciichart.plot(useLogScale ? logPrices(plotPrices) : plotPrices, {
							height: 8,
							padding: " ".repeat(labelWidth),
							format: (x: number) => fmtPrice(useLogScale ? Math.exp(x) : x).padStart(labelWidth),
						});
						const chartLines = chart.split("\n");
						const chartWidth = chartLines[0].length;
						const padding = labelWidth;
						const plotWidth = chartWidth - padding;
						const { tickLine, labelLine } = buildDateAxis(
							plotDates,
							plotPrices.length,
							chartWidth,
							padding,
							plotWidth,
							d.chartDays ?? d.days ?? 0,
						);

						lines.push("");
						lines.push(...chartLines.map((line: string) => theme.fg("dim", line)));
						lines.push(theme.fg("dim", tickLine));
						lines.push(theme.fg("dim", labelLine));
					} catch {}
				}

				return new Text(lines.join("\n"), 0, 0);
			}

			// Multi-quote result
			if (d?.multi && d?.quotes?.length) {
				const CHART_COLORS = [asciichart.green, asciichart.cyan, asciichart.yellow, asciichart.magenta, asciichart.red, asciichart.blue, asciichart.lightgreen, asciichart.lightcyan];
				const lines: string[] = [];

				// Header line for each quote — use same ANSI color as chart line
				for (let qi = 0; qi < d.quotes.length; qi++) {
					const q = d.quotes[qi];
					const pctColor = (q.changePct ?? 0) >= 0 ? "success" : "error";
					const ansi = CHART_COLORS[qi % CHART_COLORS.length];
					const reset = asciichart.reset;
					let header = `${ansi}● ${q.symbol ?? ""}${reset}`;
					if (q.chartDays) header += theme.fg("dim", ` ${fmtDuration(q.chartDays)}`);
					header += theme.fg("muted", ` ${fmtPrice(q.price)}`);
					if (q.changePct != null) header += ` ${theme.fg(pctColor, fmtPct(q.changePct))}`;
					if (q.analystRating) header += theme.fg("dim", ` · ${q.analystRating.toUpperCase().replace(/_/g, " ")}`);
					if (q.targetPrice) header += theme.fg("dim", ` → ${fmtPrice(q.targetPrice)}`);
					lines.push(header);
				}

				// Overlay chart — normalize all series to % change from start
				const allHaveChart = d.quotes.every((q: any) => q.chartPrices?.length >= 5);
				if (allHaveChart) {
					try {
						// Normalize each series to percent change from start
						const normalizedSeries: number[][] = [];
						let dates: string[] = d.quotes[0].chartDates;
						const useLogScale = d.quotes[0]?.chartScale === "log";
						for (const q of d.quotes) {
							const base = q.chartPrices[0];
							normalizedSeries.push(q.chartPrices.map((p: number) => useLogScale ? Math.log(p / base) * 100 : ((p - base) / base) * 100));
						}

						const colors = d.quotes.map((_: any, i: number) => CHART_COLORS[i % CHART_COLORS.length]);

						// Determine label width from data range
						const allVals = normalizedSeries.flat();
						const maxVal = Math.max(...allVals);
						const minVal = Math.min(...allVals);
						const fmtPctLabel = (x: number) => (x >= 0 ? "+" : "") + x.toFixed(1) + "%";
						const labelWidth = Math.max(fmtPctLabel(maxVal).length, fmtPctLabel(minVal).length) + 1;

						// Cap data points to fit terminal
						const termWidth = process.stdout.columns || 80;
						const maxDataPoints = termWidth - labelWidth - 3;
						let plotSeries = normalizedSeries;
						let plotDates = dates;
						if (normalizedSeries[0].length > maxDataPoints && maxDataPoints > 10) {
							const step = Math.ceil(normalizedSeries[0].length / maxDataPoints);
							plotSeries = normalizedSeries.map(s => s.filter((_, i) => i % step === 0 || i === s.length - 1));
							plotDates = dates.filter((_, i) => i % step === 0 || i === dates.length - 1);
						}

						const chart = asciichart.plot(plotSeries, {
							height: 10,
							colors,
							padding: " ".repeat(labelWidth),
							format: (x: number) => fmtPctLabel(x).padStart(labelWidth),
						});

						const chartLines = chart.split("\n");
						const chartWidth = Math.max(...chartLines.map((l: string) => l.replace(/\x1b\[[0-9;]*m/g, "").length));
						const padding = labelWidth;
						const plotWidth = chartWidth - padding;
						const dataLen = plotSeries[0].length;

						const { tickLine, labelLine } = buildDateAxis(
							plotDates,
							dataLen,
							chartWidth,
							padding,
							plotWidth,
							d.quotes[0]?.chartDays ?? 0,
						);

						lines.push("");
						for (const line of chartLines) {
							lines.push(line); // already has ANSI colors from asciichart
						}
						lines.push(theme.fg("dim", tickLine));
						lines.push(theme.fg("dim", labelLine));
					} catch {}
				}

				return new Text(lines.join("\n"), 0, 0);
			}

			// Single quote result
			if (d?.price !== undefined) {
				const pctColor = (d.changePct ?? 0) >= 0 ? "success" : "error";
				const lines: string[] = [];

				// Line 1: name, price, change
				let header = theme.fg("success", `✓ ${d.name ?? d.symbol}`);
				if (d.chartDays) header += theme.fg("dim", ` ${fmtDuration(d.chartDays)}`);
				header += theme.fg("muted", ` ${fmtPrice(d.price)}`);
				if (d.changePct != null) header += ` ${theme.fg(pctColor, fmtPct(d.changePct))}`;
				if (d.marketState && d.marketState !== "REGULAR") {
					const stateMap: Record<string, string> = {
						PREPRE: "PRE", PRE: "PRE", POST: "AH", POSTPOST: "AH", CLOSED: "CLOSED",
					};
					header += theme.fg("dim", ` [${stateMap[d.marketState] ?? d.marketState}]`);
				}
				if (d.analystRating) header += theme.fg("dim", ` · ${d.analystRating.toUpperCase().replace(/_/g, " ")}`);
				if (d.targetPrice) header += theme.fg("dim", ` → ${fmtPrice(d.targetPrice)}`);
				lines.push(header);

				// Range bars
				const barWidth = 30;
				const renderBar = (low: number, high: number, price: number, label: string) => {
					if (high <= low) return;
					const pct = Math.max(0, Math.min(1, (price - low) / (high - low)));
					const filled = Math.round(pct * barWidth);
					const bar = "█".repeat(filled) + "░".repeat(barWidth - filled);
					lines.push(
						theme.fg("dim", `  ${label} `) +
						theme.fg("dim", fmtPrice(low).padStart(10)) + " " +
						theme.fg(pctColor, bar) + " " +
						theme.fg("dim", fmtPrice(high))
					);
				};
				if (d.dayLow != null && d.dayHigh != null) renderBar(d.dayLow, d.dayHigh, d.price, "Day ");
				if (d.rangeLow != null && d.rangeHigh != null) renderBar(d.rangeLow, d.rangeHigh, d.price, fmtDuration(d.chartDays).padEnd(4));

				// Configurable-duration chart with date axis
				if (d.chartPrices?.length >= 5 && d.chartDates?.length === d.chartPrices.length) {
					try {
						const prices: number[] = d.chartPrices;
						const dates: string[] = d.chartDates;

						// Determine label width from actual data range
						const maxLabel = fmtPrice(Math.max(...prices));
						const minLabel = fmtPrice(Math.min(...prices));
						const labelWidth = Math.max(maxLabel.length, minLabel.length) + 1;
						const termWidth = process.stdout.columns || 80;
						// Cap data points so chart fits terminal
						const maxDataPoints = termWidth - labelWidth - 3; // -3 for axis chars
						let plotPrices = prices;
						let plotDates = dates;
						if (prices.length > maxDataPoints && maxDataPoints > 10) {
							const step = Math.ceil(prices.length / maxDataPoints);
							plotPrices = prices.filter((_, i) => i % step === 0 || i === prices.length - 1);
							plotDates = dates.filter((_, i) => i % step === 0 || i === dates.length - 1);
						}

						const useLogScale = d.chartScale === "log";
						const chart = asciichart.plot(useLogScale ? logPrices(plotPrices) : plotPrices, {
							height: 8,
							padding: " ".repeat(labelWidth),
							format: (x: number) => fmtPrice(useLogScale ? Math.exp(x) : x).padStart(labelWidth),
						});
						const chartLines = chart.split("\n");
						const chartWidth = chartLines[0].length;
						const padding = labelWidth;
						const plotWidth = chartWidth - padding;

						const { tickLine, labelLine } = buildDateAxis(
							plotDates,
							plotPrices.length,
							chartWidth,
							padding,
							plotWidth,
							d.chartDays ?? 0,
						);

						lines.push("");
						for (const line of chartLines) {
							lines.push(theme.fg("dim", line));
						}
						lines.push(theme.fg("dim", tickLine));
						lines.push(theme.fg("dim", labelLine));
					} catch {}
				}

				return new Text(lines.join("\n"), 0, 0);
			}

			return new Text(theme.fg("success", "✓ done"), 0, 0);
		},
	});

	// ── finance_fred ─────────────────────────────────────────────────

	const financeFredParams = Type.Object({
		query: Type.String({
			description: "Series ID (e.g. UNRATE, GDP) or search keywords (e.g. 'inflation', 'unemployment rate')",
		}),
		action: Type.Optional(StringEnum(
			["auto", "search", "observations"] as const,
			{ description: "Action: 'auto' (default) infers from query, 'search' finds series, 'observations' gets data" },
		)),
		start: Type.Optional(Type.String({ description: "Start date (YYYY-MM-DD) for observations" })),
		end: Type.Optional(Type.String({ description: "End date (YYYY-MM-DD) for observations" })),
		limit: Type.Optional(Type.Number({ description: "Max observations to return (default: 60, most recent)", minimum: 1, maximum: 1000 })),
	});

	pi.registerTool<typeof financeFredParams, FinanceFredDetails>({
		name: "finance_fred",
		label: "FRED",
		exposure: "deferred",
		description:
			"Look up economic data from FRED (Federal Reserve Economic Data). Search for data series by keyword " +
			"(e.g. 'inflation', 'unemployment', 'GDP') or get observations for a known series ID " +
			"(e.g. UNRATE, CPIAUCSL, GDP, DGS10, FEDFUNDS). " +
			"Common series: UNRATE (unemployment), CPIAUCSL (CPI), GDP, FEDFUNDS (fed funds rate), " +
			"DGS10 (10Y treasury), MORTGAGE30US (30Y mortgage rate), SP500, M2SL (M2 money supply).",
		promptSnippet: "Look up macroeconomic time series and economic indicators from FRED",
		promptGuidelines: [
			"Use finance_fred for macroeconomic data such as inflation, unemployment, GDP, Treasury yields, mortgage rates, money supply, and other economic indicators.",
			"Use action='search' when the user describes a concept or indicator but does not provide a known FRED series ID.",
			"Use action='observations' when the user provides a FRED series ID or asks for historical values over a date range.",
		],
		parameters: financeFredParams,

		async execute(_id, params, signal, onUpdate, _ctx) {
			const query = params.query.trim();
			const action = params.action ?? "auto";

			let resolvedAction: "search" | "observations" = "search";
			if (action === "observations") {
				resolvedAction = "observations";
			} else if (action === "search") {
				resolvedAction = "search";
			} else {
				const popular = fred.POPULAR_SERIES[query.toLowerCase()];
				if (popular || fred.looksLikeSeriesId(query)) {
					resolvedAction = "observations";
				}
			}

			// ── Search ──
			if (resolvedAction === "search") {
				const stopSpinner = startSpinner(onUpdate, "Searching FRED…");
				try {
					const results = await fred.search(query, { limit: 15, orderBy: "popularity" }, signal);
					if (!results.length) {
						stopSpinner();
						return { content: [{ type: "text", text: `No FRED series found for "${query}".` }], details: { count: 0 } };
					}

					let md = `## FRED series matching "${query}"\n\n`;
					for (const s of results) {
						md += `- **${s.id}** — ${s.title}\n`;
						md += `  ${s.frequency} · ${s.units} · ${s.seasonal_adjustment}\n`;
						md += `  Data: ${s.observation_start} to ${s.observation_end} · Popularity: ${s.popularity}\n\n`;
					}
					md += `*Use \`finance_fred\` with the series ID to get observations.*\n`;

					stopSpinner();
					return { content: [{ type: "text", text: md }], details: { count: results.length } };
				} catch (e: any) {
					stopSpinner();
					return { content: [{ type: "text", text: `Error: ${e.message}` }], details: { error: e.message }, isError: true };
				}
			}

			// ── Observations ──
			const seriesId = fred.POPULAR_SERIES[query.toLowerCase()] ?? query.toUpperCase();
			const stopSpinner = startSpinner(onUpdate, `Fetching ${seriesId}…`);
			try {
				const limit = params.limit ?? 60;
				const data = await fred.observations(seriesId, {
					start: params.start,
					end: params.end,
					limit,
					sort: "desc",
				}, signal);

				const info = data.info;
				const obs = data.observations.reverse();
				const valid = obs.filter(o => o.value !== ".");

				let md = `## ${info.title} (${info.id})\n\n`;
				md += `**Units:** ${info.units} · **Frequency:** ${info.frequency}\n`;
				md += `**Seasonal Adjustment:** ${info.seasonal_adjustment}\n`;
				md += `**Available:** ${info.observation_start} to ${info.observation_end}\n`;
				md += `**Last Updated:** ${info.last_updated}\n\n`;

				if (valid.length > 0) {
					const latest = valid[valid.length - 1];
					md += `**Latest:** ${latest.value} (${latest.date})\n\n`;
					md += `| Date | Value |\n|------|-------|\n`;
					for (const o of valid) {
						md += `| ${o.date} | ${o.value} |\n`;
					}
					md += "\n";
				}

				if (info.notes) {
					const notes = info.notes.length > 500 ? info.notes.slice(0, 500) + "…" : info.notes;
					md += `**Notes:** ${notes}\n`;
				}

				md += `\n*Source: FRED (Federal Reserve Bank of St. Louis)*\n`;

				stopSpinner();
				return {
					content: [{ type: "text", text: md }],
					details: {
						seriesId: info.id,
						title: info.title,
						observations: valid.length,
						latest: valid.length > 0 ? { date: valid[valid.length - 1].date, value: valid[valid.length - 1].value } : null,
					},
				};
			} catch (e: any) {
				stopSpinner();
				return { content: [{ type: "text", text: `Error: ${e.message}` }], details: { error: e.message }, isError: true };
			}
		},

		renderCall(args, theme) {
			let text = theme.fg("toolTitle", theme.bold("finance_fred "));
			const action = args.action ?? "auto";
			if (action !== "auto") text += theme.fg("dim", `${action} `);
			text += theme.fg("muted", `"${args.query}"`);
			if (args.start || args.end) {
				const range = [args.start ?? "…", args.end ?? "…"].join(" to ");
				text += theme.fg("dim", ` (${range})`);
			}
			if (args.limit) text += theme.fg("dim", ` limit=${args.limit}`);
			return new Text(text, 0, 0);
		},

		renderResult(result, { isPartial }, theme) {
			if (isPartial) return renderSpinner(result.details?.spinnerFrame ?? 0, result.details?.spinnerLabel ?? "Fetching…", theme);

			const d = result.details;
			if (d?.error) return new Text(theme.fg("error", `✗ ${d.error}`), 0, 0);

			if (d?.count !== undefined && !d?.seriesId) {
				return new Text(theme.fg("success", `✓ ${d.count} series found`), 0, 0);
			}

			if (d?.seriesId) {
				let text = theme.fg("success", `✓ ${d.seriesId}`);
				text += theme.fg("dim", ` · ${d.title}`);
				if (d.latest) text += theme.fg("muted", ` · Latest: ${d.latest.value} (${d.latest.date})`);
				text += theme.fg("dim", ` · ${d.observations} obs`);
				return new Text(text, 0, 0);
			}

			return new Text(theme.fg("success", "✓ done"), 0, 0);
		},
	});
}
