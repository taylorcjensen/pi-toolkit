import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { promisify } from "node:util";
import { option } from "../lib/settings.ts";
import { readFromHtml, renderReadResultAsMarkdown } from "./reader.js";

const execFileAsync = promisify(execFile);
const DEFAULT_MAX_PAGES = 100;
const DEFAULT_DELAY = 0.2;

interface CrawlPage {
	url: string;
	file: string;
	title: string;
}

interface CrawlResult {
	url: string;
	output_dir: string;
	page_count: number;
	pages: CrawlPage[];
}

interface CliOptions {
	url: string;
	output?: string;
	maxPages: number;
	delay: number;
	rawOnly: boolean;
}

function printUsage(): void {
	console.log(`web-crawl — crawl a site into a local corpus

Usage:
  web-crawl <url> [--output DIR] [--max-pages N] [--delay S] [--raw-only]

Behavior:
  - Crawls within the starting hostname and path prefix
  - Saves raw HTML snapshots for every page
  - By default also parses each page to markdown using the same Defuddle pipeline as parse
  - Writes index.json and crawl-index.md in the output directory

Examples:
  web-crawl https://docs.example.com/guide/
  web-crawl https://example.com/docs/ -n 20
  web-crawl https://example.com/manual/ --output /tmp/manual-crawl
  web-crawl https://example.com/docs/ --raw-only
`);
}

function parseArgs(argv: string[]): CliOptions {
	const args = [...argv];
	if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
		printUsage();
		process.exit(0);
	}

	const url = args.shift();
	if (!url || url.startsWith("-")) {
		throw new Error("Missing URL. Run web-crawl --help for usage.");
	}

	const options: CliOptions = {
		url,
		maxPages: DEFAULT_MAX_PAGES,
		delay: DEFAULT_DELAY,
		rawOnly: false,
	};

	while (args.length > 0) {
		const arg = args.shift();
		switch (arg) {
			case "--output":
			case "-o":
				options.output = expectValue(arg, args.shift());
				break;
			case "--max-pages":
			case "-n":
				options.maxPages = Number(expectValue(arg, args.shift()));
				break;
			case "--delay":
			case "-d":
				options.delay = Number(expectValue(arg, args.shift()));
				break;
			case "--raw-only":
				options.rawOnly = true;
				break;
			default:
				throw new Error(`Unknown argument: ${arg}. Run web-crawl --help for usage.`);
		}
	}

	if (!Number.isFinite(options.maxPages) || options.maxPages <= 0) {
		throw new Error(`Invalid --max-pages value: ${options.maxPages}`);
	}
	if (!Number.isFinite(options.delay) || options.delay < 0) {
		throw new Error(`Invalid --delay value: ${options.delay}`);
	}

	return options;
}

function expectValue(flag: string, value: string | undefined): string {
	if (!value) {
		throw new Error(`Missing value for ${flag}`);
	}
	return value;
}

async function runCrawl(options: CliOptions): Promise<CrawlResult> {
	const venv = process.env.WEB_SEARCH_VENV || option("web-search", "venv", "");
	const pythonBin = venv ? path.join(venv, "bin", "python") : "python3";
	const crawlScript = path.join(import.meta.dirname, "crawl.py");
	const args = [crawlScript, options.url, "--max-pages", String(options.maxPages), "--delay", String(options.delay)];
	if (options.output) {
		args.push("--output", options.output);
	}
	const { stdout } = await execFileAsync(pythonBin, args, { timeout: 120_000 });
	const lines = stdout.trim().split("\n");
	return JSON.parse(lines[lines.length - 1]) as CrawlResult;
}

async function parseCrawledPages(crawlResult: CrawlResult): Promise<{ parsedCount: number; failedPages: Array<{ url: string; error: string }> }> {
	let parsedCount = 0;
	const failedPages: Array<{ url: string; error: string }> = [];

	for (const page of crawlResult.pages) {
		try {
			const html = fs.readFileSync(page.file, "utf-8");
			const parsed = await readFromHtml(html, page.url);
			const markdownPath = page.file.replace(/\.html$/, ".md");
			fs.writeFileSync(markdownPath, `<!-- source: ${page.url} -->\n\n${renderReadResultAsMarkdown(parsed)}`, { encoding: "utf-8", flag: "wx" });
			page.file = markdownPath;
			parsedCount += 1;
		} catch (error) {
			failedPages.push({
				url: page.url,
				error: error instanceof Error ? error.message : String(error),
			});
		}
	}

	return { parsedCount, failedPages };
}

function writeMarkdownIndex(crawlResult: CrawlResult, rawOnly: boolean): string {
	const indexPath = path.join(crawlResult.output_dir, "crawl-index.md");
	const lines = [`# Crawl Index\n\n> ${crawlResult.page_count} pages from ${crawlResult.url}\n`];
	for (const page of crawlResult.pages) {
		const relativePath = path.relative(crawlResult.output_dir, page.file);
		const suffix = rawOnly ? " (raw html)" : path.extname(page.file) === ".html" ? " (parse failed; raw html)" : "";
		lines.push(`- [${page.title}](${relativePath})${suffix}`);
	}
	fs.writeFileSync(indexPath, lines.join("\n"), "utf-8");
	return indexPath;
}

async function main(): Promise<void> {
	const options = parseArgs(process.argv.slice(2));
	const crawlResult = await runCrawl(options);
	const parseSummary = options.rawOnly
		? { parsedCount: 0, failedPages: [] as Array<{ url: string; error: string }> }
		: await parseCrawledPages(crawlResult);
	const indexPath = writeMarkdownIndex(crawlResult, options.rawOnly);

	console.log(`✓ Crawled ${crawlResult.page_count} pages`);
	console.log(`  Output: ${crawlResult.output_dir}`);
	console.log(`  Index:  ${indexPath}`);
	if (!options.rawOnly) {
		console.log(`  Parsed: ${parseSummary.parsedCount}/${crawlResult.page_count}`);
		if (parseSummary.failedPages.length > 0) {
			console.log(`  Failed: ${parseSummary.failedPages.length} pages kept as raw HTML`);
			for (const failedPage of parseSummary.failedPages.slice(0, 5)) {
				console.log(`    - ${failedPage.url} — ${failedPage.error}`);
			}
		}
	}
}

main().catch((error) => {
	console.error(error instanceof Error ? error.message : String(error));
	process.exit(1);
});
