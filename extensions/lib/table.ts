/**
 * Reusable themed table/list renderer for pi extensions.
 *
 * Usage:
 *   import { renderTable, type Row } from "../lib/table";
 *
 *   const rows: Row[] = items.map(item => ({
 *     columns: [
 *       { text: "✓", style: "success" },
 *       { text: item.name, style: "accent" },
 *       { text: item.description, style: "muted" },
 *     ],
 *   }));
 *
 *   const lines = renderTable(rows, theme, width);
 *   // → string[] ready for Text component or joining
 */

import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";

export interface Column {
	/** Column content */
	text: string;
	/** Theme foreground color name (e.g. "accent", "success", "dim") */
	style?: string;
	/** Fixed column width. Omit to auto-size from content. */
	width?: number;
	/** Right-align this column */
	align?: "left" | "right";
}

export interface Row {
	columns: Column[];
}

export interface TableOptions {
	/** Gap between columns (default: 2) */
	gap?: number;
	/** Left padding in spaces (default: 2) */
	paddingLeft?: number;
	/** Header row — rendered with "dim" style and an underline */
	header?: Row;
	/** Title shown above the table */
	title?: string;
	/** Title style (default: "accent") */
	titleStyle?: string;
	/** Text shown when rows is empty */
	emptyText?: string;
	/** Empty text style (default: "dim") */
	emptyStyle?: string;
	/** Show a dim border above and below (default: false) */
	border?: boolean;
}

/**
 * Render structured data as a clean, themed, columnar list.
 *
 * Returns an array of pre-styled strings — one per visual line.
 * Each line respects `width` and uses `truncateToWidth` for safety.
 */
export function renderTable(
	rows: Row[],
	theme: Theme,
	width: number,
	options?: TableOptions,
): string[] {
	const gap = options?.gap ?? 2;
	const paddingLeft = options?.paddingLeft ?? 2;
	const gapStr = " ".repeat(gap);
	const padStr = " ".repeat(paddingLeft);
	const lines: string[] = [];

	// Border top
	if (options?.border) {
		lines.push(theme.fg("dim", "─".repeat(Math.min(width, 60))));
	}

	// Title
	if (options?.title) {
		const style = options.titleStyle ?? "accent";
		lines.push(padStr + theme.fg(style as ThemeColor, theme.bold(options.title)));
		lines.push("");
	}

	// Empty state
	if (rows.length === 0) {
		const msg = options?.emptyText ?? "No items";
		const style = options?.emptyStyle ?? "dim";
		lines.push(padStr + theme.fg(style as ThemeColor, msg));
		if (options?.border) {
			lines.push(theme.fg("dim", "─".repeat(Math.min(width, 60))));
		}
		return lines;
	}

	// Collect all rows (header + data) to calculate column widths
	const allRows = options?.header ? [options.header, ...rows] : rows;
	const colCount = Math.max(...allRows.map((r) => r.columns.length));

	// Auto-size columns: max visible width per column
	const colWidths: number[] = new Array(colCount).fill(0);
	for (const row of allRows) {
		for (let i = 0; i < Math.min(row.columns.length, colCount); i++) {
			const col = row.columns[i];
			const w = col.width ?? visibleWidth(col.text);
			colWidths[i] = Math.max(colWidths[i], w);
		}
	}

	// If total exceeds width, shrink the last column
	const fixedWidth = paddingLeft + colWidths.reduce((a, b) => a + b, 0) + gap * (colCount - 1);
	if (fixedWidth > width && colCount > 0) {
		const lastIdx = colCount - 1;
		const restWidth =
			paddingLeft + colWidths.slice(0, lastIdx).reduce((a, b) => a + b, 0) + gap * lastIdx;
		colWidths[lastIdx] = Math.max(10, width - restWidth);
	}

	// Render a single row into a string
	const renderRow = (row: Row, defaultStyle?: string): string => {
		let line = padStr;
		for (let i = 0; i < colCount; i++) {
			const col = row.columns[i] ?? { text: "" };
			const w = colWidths[i];
			let content = col.text;

			// Truncate overlong content
			if (visibleWidth(content) > w) {
				content = truncateToWidth(content, w, "…");
			}

			// Apply style to content (before padding)
			const style = col.style ?? defaultStyle;
			const styled = style ? theme.fg(style as ThemeColor, content) : content;

			// Pad to column width
			const pad = Math.max(0, w - visibleWidth(content));
			line += col.align === "right" ? " ".repeat(pad) + styled : styled + " ".repeat(pad);

			if (i < colCount - 1) line += gapStr;
		}
		return truncateToWidth(line, width);
	};

	// Header
	if (options?.header) {
		lines.push(renderRow(options.header, "dim"));
		// Underline spanning column widths
		const underlineWidth = Math.min(
			width,
			paddingLeft + colWidths.reduce((a, b) => a + b, 0) + gap * (colCount - 1),
		);
		lines.push(theme.fg("dim", "─".repeat(underlineWidth)));
	}

	// Data rows
	for (const row of rows) {
		lines.push(renderRow(row));
	}

	// Border bottom
	if (options?.border) {
		lines.push(theme.fg("dim", "─".repeat(Math.min(width, 60))));
	}

	return lines;
}
