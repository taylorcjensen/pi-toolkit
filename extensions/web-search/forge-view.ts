import { homedir } from "node:os";
import { runSourceCommand, withDeadline } from "../lib/content-io.js";
import { utf8Prefix } from "../lib/content-result.js";

export type ForgeTarget = {
	provider: "github" | "gitlab";
	kind: "issue" | "pull request" | "merge request";
	project: string;
	number: number;
	url: string;
};

export function parseForgeUrl(source: string): ForgeTarget | null {
	let url: URL;
	try { url = new URL(source); } catch { return null; }
	const github = url.hostname === "github.com" || url.hostname === "www.github.com";
	if (!github && url.hostname !== "gitlab.com") return null;
	const match = github
		? /^\/([a-z\d][a-z\d-]{0,38}\/[a-z\d_.-]{1,100})\/(issues|pull)\/([1-9]\d{0,9})(?:\/(files|checks|commits|changes))?\/?$/i.exec(url.pathname)
		: /^\/((?:[a-z\d_][a-z\d_.-]*\/)+[a-z\d_][a-z\d_.-]*)\/-\/(issues|merge_requests)\/([1-9]\d{0,9})(?:\/(diffs|commits|pipelines))?\/?$/i.exec(url.pathname);
	if (!match) return null;
	if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port) throw new Error("Invalid GitHub or GitLab item URL");
	const [, project, rawKind, id, tab] = match;
	const kind = rawKind.toLowerCase();
	if (project.length > 1024 || project.split("/").some(part => part === "." || part === "..") || (kind === "issues" && tab)) return null;
	const number = Number(id);
	if (number > 2147483647) throw new Error("Issue or request number is outside the supported range");
	return {
		provider: github ? "github" : "gitlab", kind: kind === "issues" ? "issue" : github ? "pull request" : "merge request",
		project, number, url: github ? `https://github.com/${project}/${kind}/${id}` : `https://gitlab.com/${project}/-/${kind}/${id}`,
	};
}

const COMMENT_LIMIT = 8;
const FILE_LIMIT = 20;
const conversation = `comments(last: ${COMMENT_LIMIT}) { totalCount nodes { author { login } createdAt body url } }`;
const common = `title body state updatedAt author { login } labels(first: 12) { nodes { name } } ${conversation}`;
const issueFields = `${common} stateReason`;
const pullFields = `${common} isDraft baseRefName headRefName reviewDecision mergeStateStatus changedFiles
	files(first: ${FILE_LIMIT}) { nodes { path } }
	reviews(last: 5) { totalCount nodes { author { login } state submittedAt body url } }
	commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }`;

// Only human-readable fields are rendered. Do not let terminal control characters
// or bidi overrides in a title, comment, or file name alter the surrounding UI.
const safe = (value: unknown) => typeof value === "string" ? value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\r\n?/g, "\n") : "";
function clip(value: unknown, limit: number): string {
	const text = safe(value).trim();
	return Buffer.byteLength(text) <= limit ? text : `${utf8Prefix(text, limit)}… [clipped]`;
}
const oneLine = (value: unknown) => clip(safe(value).replace(/\s+/g, " "), 300);
const list = (value: unknown): any[] => Array.isArray(value) ? value : [];
const bullets = (items: string[]) => items.filter(Boolean).map(item => `- ${item}`).join("\n");
const join = (...parts: string[]) => parts.filter(Boolean).join("\n\n");

function discussion(label: string, items: any[], total: unknown, gitlab = false): string {
	const heading = `### ${label}`;
	if (!items.length) return total === 0 || !gitlab ? `${heading}\n\nNone.` : `${heading}\n\nNo comments in the latest activity page.`;
	const count = typeof total === "number" && total > items.length ? ` (showing ${items.length} of ${total})` : "";
	return join(heading + count, ...items.map(item => {
		const author = oneLine(gitlab ? item?.author?.username : item?.author?.login) || "unknown author";
		const meta = [author, oneLine(item?.createdAt ?? item?.submittedAt ?? item?.created_at), oneLine(item?.state)].filter(Boolean).join(" · ");
		const link = typeof item?.url === "string" && item.url.startsWith("https://github.com/") ? oneLine(item.url) : "";
		return join(`**${meta}**${link ? ` — ${link}` : ""}`, clip(item?.body, 1400));
	}));
}

function fileList(files: string[], count: unknown): string {
	const total = oneLine(typeof count === "number" ? String(count) : count);
	return join(`### Changed files${total ? ` (${total} reported)` : ""}`, files.length ? bullets(files) : "No paths returned.",
		files.length >= FILE_LIMIT ? `Showing the first ${FILE_LIMIT} paths. Use the provider CLI for the full diff.` : "");
}

async function sourceJson(cli: string, args: string[], signal: AbortSignal) {
	const { GH_DEBUG: _gh, GLAB_DEBUG: _glab, DEBUG: _debug, ...env } = process.env;
	Object.assign(env, { GH_PROMPT_DISABLED: "1", GLAB_CHECK_UPDATE: "false", NO_COLOR: "1" });
	const { stdout } = await runSourceCommand(cli, args, { cwd: homedir(), env, signal, timeoutMs: 20_000, maxBytes: 4 * 1024 * 1024 });
	return JSON.parse(stdout);
}

async function githubItem(target: ForgeTarget, signal: AbortSignal): Promise<{ item: any; extras: string[] }> {
	const [owner, repo] = target.project.split("/");
	const issue = target.kind === "issue";
	const itemField = issue ? "issue" : "pullRequest";
	const query = `query($owner: String!, $repo: String!, $id: Int!) {
		repository(owner: $owner, name: $repo) { item: ${itemField}(number: $id) { ${issue ? issueFields : pullFields} } }
	}`;
	const response = await sourceJson("gh", ["api", "--hostname", "github.com", "graphql", "-f", `query=${query}`, "-f", `owner=${owner}`, "-f", `repo=${repo}`, "-F", `id=${target.number}`], signal);
	const item = response?.data?.repository?.item;
	if (!item || typeof item.title !== "string") throw new Error("GitHub did not return the requested item");
	const extras = issue ? [] : [
		fileList(list(item.files?.nodes).map(file => oneLine(file?.path)), item.changedFiles),
		discussion("Recent reviews", list(item.reviews?.nodes), item.reviews?.totalCount),
	];
	return { item, extras: [...extras, discussion("Recent comments", list(item.comments?.nodes), item.comments?.totalCount)] };
}

async function gitlabItem(target: ForgeTarget, signal: AbortSignal): Promise<{ item: any; extras: string[] }> {
	const issue = target.kind === "issue";
	const endpoint = `projects/${encodeURIComponent(target.project)}/${issue ? "issues" : "merge_requests"}/${target.number}`;
	const api = (path: string) => sourceJson("glab", ["api", "--hostname", "gitlab.com", "--method", "GET", path], signal);
	const item = await api(endpoint);
	if (!item || typeof item.title !== "string") throw new Error("GitLab did not return the requested item");
	const optional = async (label: string, path: string, format: (items: any[]) => string) => {
		try {
			const response = await api(path);
			if (!Array.isArray(response)) throw new Error("Expected a list");
			return format(response);
		} catch (error) {
			signal.throwIfAborted();
			return `### ${label}\n\nUnavailable: ${clip(error instanceof Error ? error.message : error, 500)}`;
		}
	};
	const notes = optional("Recent comments", `${endpoint}/notes?sort=desc&order_by=created_at&per_page=20`, items =>
		discussion("Recent comments", items.filter(note => note?.system === false).slice(0, COMMENT_LIMIT), item.user_notes_count, true));
	const files = issue ? Promise.resolve("") : optional("Changed files", `${endpoint}/diffs?per_page=${FILE_LIMIT}`, items =>
		fileList(items.map(file => {
			const oldPath = oneLine(file?.old_path), newPath = oneLine(file?.new_path);
			return oldPath && newPath && oldPath !== newPath ? `${oldPath} → ${newPath}` : newPath || oldPath;
		}), item.changes_count));
	return { item, extras: await Promise.all([files, notes]) };
}

export async function fetchForgeView(target: ForgeTarget, signal?: AbortSignal): Promise<{ title: string; markdown: string }> {
	return withDeadline(signal, 45_000, async deadline => {
		const github = target.provider === "github";
		const { item, extras } = await (github ? githubItem(target, deadline) : gitlabItem(target, deadline));
		const title = `${target.project} #${target.number}: ${oneLine(item.title)}`;
		const labels = (github ? list(item.labels?.nodes).map(label => label?.name) : list(item.labels)).map(oneLine).filter(Boolean).join(", ");
		const state = [oneLine(item.state), oneLine(item.stateReason), item.isDraft || item.draft ? "draft" : ""].filter(Boolean).join(" · ");
		const branch = target.kind !== "issue" ? `Branches: ${oneLine(item.headRefName ?? item.source_branch)} → ${oneLine(item.baseRefName ?? item.target_branch)}` : "";
		const status = oneLine(item.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ?? item.head_pipeline?.status);
		const review = oneLine(item.reviewDecision);
		const reviewers = list(item.reviewers).map(user => oneLine(user?.username)).filter(Boolean).join(", ");
		const merge = oneLine(item.mergeStateStatus ?? item.detailed_merge_status);
		return { title, markdown: join(`## ${title}`, `${github ? "GitHub" : "GitLab"} ${target.kind}: ${target.url}`,
			bullets([state && `State: ${state}`, `Author: ${oneLine(item.author?.login ?? item.author?.username) || "unknown"}`,
				`Updated: ${oneLine(item.updatedAt ?? item.updated_at) || "unknown"}`, labels && `Labels: ${labels}`, branch,
				merge && `Merge state: ${merge}`, review && `Review: ${review}`, reviewers && `Reviewers: ${reviewers}`, status && `Checks: ${status}`]),
			join("### Description", clip(item.body ?? item.description, 10000) || "None."), ...extras) };
	});
}
