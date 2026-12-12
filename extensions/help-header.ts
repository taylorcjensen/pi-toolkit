/**
 * Help Header — Startup reference card with a local quote
 *
 * Shows a responsive keybinding/command reference and a random quote.
 */

import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { option, strings } from "./lib/settings.ts";

interface Quote {
	quote: string;
	author: string;
}

function pickQuote(): Quote | undefined {
	const file = option("help-header", "quotesFile", "");
	if (!isAbsolute(file)) return;
	try {
		const data: unknown = JSON.parse(readFileSync(file, "utf8"));
		if (!Array.isArray(data)) return;
		const valid = (value: unknown) => typeof value === "string" && value.trim() && !/[\x00-\x1f\x7f-\x9f]/.test(value);
		const quotes = data.filter(item => valid(item?.quote) && valid(item?.author));
		return quotes[Math.floor(Math.random() * quotes.length)];
	} catch {
		return;
	}
}

export default function (pi: ExtensionAPI) {
	pi.on("session_start", (_event, ctx) => {
		if (!ctx.hasUI) return;

		const quote = pickQuote();
		const left = strings("help-header", "left", [
			"input", "enter submit", "shift+enter new line", "ctrl+g editor", "/hotkeys show shortcuts",
			"", "session", "escape cancel", "ctrl+c clear", "ctrl+d exit",
		]);
		const right = strings("help-header", "right", [
			"model", "/model switch model", "ctrl+p cycle model", "shift+tab thinking level",
			"ctrl+t toggle thinking", "ctrl+o expand tools",
			"", "conversation", "/tree navigate branches", "/fork fork conversation", "/compact compact context",
		]);
		ctx.ui.setHeader((_tui, theme) => ({
			render: (width: number) => renderHeader(theme, width, left, right, quote),
			invalidate() {},
		}));
	});
}

function renderHeader(theme: Theme, w: number, leftRows: string[], rightRows: string[], quote?: Quote): string[] {
	if (w < 1) return [];

	const dim = (t: string) => theme.fg("dim" as any, t);
	const muted = (t: string) => theme.fg("muted" as any, t);
	const accent = (t: string) => theme.fg("accent" as any, t);
	const green = (t: string) => theme.fg("success" as any, t);
	const bold = (t: string) => theme.bold(t);

	const K = 18;

	function entry(key: string, desc: string, isCmd = false): string {
		const styledKey = isCmd ? accent(key) : green(key);
		const dots = Math.max(2, K - key.length - 2);
		return styledKey + dim(" " + "·".repeat(dots) + " ") + muted(desc);
	}

	function row(line: string): string {
		const space = line.indexOf(" ");
		if (space < 0) return line ? bold(accent(line)) : "";
		return entry(line.slice(0, space), line.slice(space + 1), line.startsWith("/"));
	}

	const left = leftRows.map(row);
	const right = rightRows.map(row);

	// ── Compose ──────────────────────────────────────────────────

	const gap = 3;
	const leftWidth = Math.max(0, ...left.map(visibleWidth));
	const rightWidth = Math.max(0, ...right.map(visibleWidth));
	const blockWidth = leftWidth + gap + rightWidth;
	const lines = ["", center(bold(accent("\uE22C")), w), ""];

	if (blockWidth <= w) {
		const margin = " ".repeat(Math.floor((w - blockWidth) / 2));
		for (let i = 0; i < Math.max(left.length, right.length); i++) {
			const l = left[i] ?? "";
			const r = right[i] ?? "";
			const pad = " ".repeat(leftWidth + gap - visibleWidth(l));
			lines.push(`${margin}${l}${r ? pad + r : ""}`);
		}
	} else {
		const margin = " ".repeat(Math.max(0, Math.floor((w - Math.max(leftWidth, rightWidth)) / 2)));
		lines.push(...[...left, "", ...right].map((line) => line ? margin + line : ""));
	}

	const motd = quote ? muted(`"${quote.quote}"`) + dim(` — ${quote.author}`) : muted("Use /hotkeys to see keyboard shortcuts.");
	const quoteWidth = w > 6 ? w - 6 : w;
	lines.push("", ...wrapTextWithAnsi(motd, quoteWidth).map((line) => center(line, w)), "");

	return lines.map((line) => truncateToWidth(line, w));
}

function center(styled: string, width: number): string {
	const vis = visibleWidth(styled);
	const pad = Math.max(0, Math.floor((width - vis) / 2));
	return " ".repeat(pad) + styled;
}
