/**
 * show_user — present content to the user in the most appropriate way.
 *
 * Accepts one target or an array of targets. Use one array when showing multiple targets.
 *
 * Behavior by input type:
 *   .md files   → open in the mdr WebKit viewer with live reload
 *   URLs        → open in default browser
 *   images      → display inline in the terminal
 *   other files → open with macOS default app (Preview for PDF, etc.)
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { execSync, spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import { extname, resolve } from "node:path";

interface ShowUserItemResult {
	target: string;
	kind?: string;
	message?: string;
	error?: string;
}

interface ShowUserDetails {
	kind?: string;
	message?: string;
	error?: string;
	items?: ShowUserItemResult[];
}

const showUserParams = Type.Object({
	target: Type.Union([
		Type.String(),
		Type.Array(Type.String(), { minItems: 1 }),
	], {
		description:
			"What to show. Pass a single file path/URL for one item. If showing multiple items at the same time, " +
			"you MUST pass them together as one array in a single show_user call; do not make separate show_user calls. " +
			"Markdown files open in the mdr webview, images display inline, URLs open in the browser, " +
			"everything else opens with the system default app.",
	}),
});

const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".tiff", ".tif"]);

const EXT_TO_MIME: Record<string, string> = {
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".gif": "image/gif",
	".webp": "image/webp",
	".bmp": "image/bmp",
	".tiff": "image/tiff",
	".tif": "image/tiff",
};

function isUrl(target: string): boolean {
	return /^https?:\/\//i.test(target.trim());
}

function isImage(ext: string): boolean {
	return IMAGE_EXTS.has(ext.toLowerCase());
}

export default function (pi: ExtensionAPI) {
	pi.registerTool<typeof showUserParams, ShowUserDetails>({
		name: "show_user",
		label: "Show User",
		promptGuidelines: ["Use show_user only when the user explicitly asks to open or display these specific files or URLs. Images can enter the session and model context."],
		description:
			"Present content to the user. Pass a single target for one item. When showing multiple items at the same time, " +
			"MUST use one tool call with target as an array; do not call show_user repeatedly. " +
			"Handles Markdown files (launches the local mdr webview), URLs (opens in default browser), " +
			"images (displays inline in terminal), and other documents like PDFs (opens with system default app).",
		parameters: showUserParams,

		renderCall(args, theme) {
			const targets = normalizeTargets(args.target);
			return new Text(
				theme.fg("accent", theme.bold("show_user ")) + theme.fg("muted", summarizeTargets(targets)),
				0,
				0,
			);
		},

		renderResult(result, _opts, theme) {
			const details = result.details ?? {};
			const items = Array.isArray(details.items) ? details.items : [];
			if (items.length === 0) {
				if (details.error) return new Text(theme.fg("error", `✗ ${details.error}`), 0, 0);
				const message = typeof details.message === "string" ? details.message : "opened";
				return new Text(theme.fg("success", `✓ ${message}`), 0, 0);
			}

			if (items.length === 1) {
				const item = items[0];
				if (item.error) return new Text(theme.fg("error", `✗ ${item.target} — ${item.error}`), 0, 0);
				return new Text(theme.fg("success", `✓ ${item.target}`), 0, 0);
			}

			const lines = items.map((item) => {
				if (item.error) return `${theme.fg("error", "✗")} ${theme.fg("muted", item.target)} — ${item.error}`;
				return `${theme.fg("success", "✓")} ${theme.fg("muted", item.target)}`;
			});
			return new Text(lines.join("\n"), 0, 0);
		},

		async execute(_id, params, _signal, _onUpdate, _ctx) {
			const targets = normalizeTargets(params.target);
			const outputs = await Promise.all(targets.map(showTarget));
			const content = outputs.flatMap((output) => output.content);
			const items = outputs.map((output) => output.details);
			const failures = items.filter((item) => item.error);
			const message = summarizeResults(items, failures.length);

			return {
				content,
				details: { message, items },
				isError: failures.length > 0,
			};
		},
	});
}

function normalizeTargets(target: unknown): string[] {
	if (Array.isArray(target)) {
		return target.map((item) => String(item).trim()).filter(Boolean);
	}
	return [String(target ?? "").trim()].filter(Boolean);
}

function summarizeTargets(targets: string[]): string {
	if (targets.length === 1) return targets[0] ?? "";
	return `${targets.length} targets`;
}

function summarizeResults(items: ShowUserItemResult[], failureCount: number): string {
	const successCount = items.length - failureCount;
	if (failureCount === 0) return `opened ${successCount} target${successCount === 1 ? "" : "s"}`;
	return `opened ${successCount}, failed ${failureCount}`;
}

async function showTarget(target: string): Promise<{ content: any[]; details: ShowUserItemResult }> {
	try {
		if (isUrl(target)) {
			execSync(`open ${shellQuote(target)}`);
			return {
				content: [{ type: "text" as const, text: `Opened URL in browser: ${target}` }],
				details: { target, kind: "url", message: `opened URL — ${target}` },
			};
		}

		const resolved = resolve(target);
		const ext = extname(resolved).toLowerCase();

		await fs.stat(resolved);

		if (ext === ".md") {
			await new Promise<void>((started, failed) => {
				const viewer = spawn("mdr", ["-b", "web", resolved], { detached: true, stdio: "ignore" });
				viewer.once("error", (err) => failed(new Error(`Could not start mdr: ${err.message}`)));
				viewer.once("spawn", () => { viewer.unref(); started(); });
			});
			return {
				content: [{ type: "text" as const, text: `Launched Markdown viewer: ${target} (mdr webview)` }],
				details: { target, kind: "markdown", message: `mdr webview — ${target}` },
			};
		}

		if (isImage(ext)) {
			const data = await fs.readFile(resolved);
			const base64 = data.toString("base64");
			const mimeType = EXT_TO_MIME[ext] || "image/png";
			return {
				content: [
					{ type: "text" as const, text: `Image: ${target}` },
					{ type: "image" as const, data: base64, mimeType },
				],
				details: { target, kind: "image", message: `displayed inline — ${target}` },
			};
		}

		execSync(`open ${shellQuote(resolved)}`);
		return {
			content: [{ type: "text" as const, text: `Opened with system default app: ${target}` }],
			details: { target, kind: "file", message: `opened file — ${target}` },
		};
	} catch (err: any) {
		const message = err?.code === "ENOENT" ? `File not found: ${target}` : err.message;
		return {
			content: [{ type: "text" as const, text: `Error: ${message}` }],
			details: { target, error: message },
		};
	}
}

function shellQuote(value: string): string {
	return `'${value.replace(/'/g, `'"'"'`)}'`;
}
