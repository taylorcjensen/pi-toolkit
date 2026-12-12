import { mkdtemp, mkdir, rename, rm, lstat, realpath, opendir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, relative, sep } from "node:path";
import { readBoundedFile, readSample, runSourceCommand, withDeadline } from "../lib/content-io.js";
import { isProbablyBinary } from "../lib/source-content.js";

export interface GitHubUrlInfo { owner: string; repo: string; ref?: string; path?: string; refPath?: string; type: "root" | "tree" | "blob" }
export interface GitHubParseResult { title: string; markdown: string; localPath: string; commit: string; fetchedAt: string }
const MAX_CHECKOUT_BYTES = 256 * 1024 * 1024;
const MAX_FILES = 20_000;

export function parseGitHubUrl(rawUrl: string): GitHubUrlInfo | null {
	let url: URL;
	try { url = new URL(rawUrl); } catch { return null; }
	if (!["github.com", "www.github.com"].includes(url.hostname)) return null;
	if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) throw new Error("Invalid GitHub URL");
	let segments: string[];
	try { segments = url.pathname.split("/").filter(Boolean).map(decodeURIComponent); }
	catch { throw new Error("Invalid GitHub URL encoding"); }
	if (segments.length < 2) return null;
	const [owner, rawRepo, action] = segments, repo = rawRepo.replace(/\.git$/, "");
	if (!/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(owner) || !/^[a-z\d_.-]{1,100}$/i.test(repo) || repo === "." || repo === "..") throw new Error("Invalid GitHub owner or repository name");
	if (!action) return { owner, repo, type: "root" };
	if (action !== "tree" && action !== "blob") return null;
	if (segments.length < 4) throw new Error("GitHub tree/blob URL is missing its ref");
	// Decode encoded branch slashes, then validate every component before resolving a ref/path.
	const tail = segments.slice(3).join("/");
	if (tail.length > 4096 || tail.split("/").some(part => !part || part === "." || part === ".." || part.toLowerCase() === ".git" || /[\x00-\x1f\x7f\\]/.test(part))) throw new Error("Invalid GitHub ref/path");
	return { owner, repo, type: action, refPath: tail, ref: segments[3], path: segments.slice(4).join("/") };
}

/** Resolve longest advertised branch/tag prefix; commit URLs must contain a complete SHA. */
export function resolveGitHubRef(info: GitHubUrlInfo, advertised: string): { commit: string; path: string; ref: string } {
	const refs = new Map<string, string>(), branches = new Map<string, string>();
	for (const line of advertised.split("\n")) {
		const match = line.match(/^([a-f\d]{40})\s+(HEAD|refs\/(heads|tags)\/(.+))$/i);
		if (!match) continue;
		const name = match[2] === "HEAD" ? "HEAD" : match[4];
		if (match[3] === "heads") branches.set(name, match[1]);
		else if (name.endsWith("^{}")) refs.set(name.slice(0, -3), match[1]);
		else if (!refs.has(name)) refs.set(name, match[1]);
	}
	// A branch wins a same-named tag; annotated tag objects use their peeled commit.
	for (const [name, commit] of branches) refs.set(name, commit);
	if (info.type === "root") {
		const commit = refs.get("HEAD"); if (!commit) throw new Error("Repository has no advertised HEAD");
		return { commit, path: "", ref: "HEAD" };
	}
	const tail = info.refPath ?? [info.ref, info.path].filter(Boolean).join("/");
	const commitMatch = tail.match(/^([a-f\d]{40})(?:\/(.*))?$/i);
	if (commitMatch) return { commit: commitMatch[1].toLowerCase(), path: commitMatch[2] ?? "", ref: commitMatch[1] };
	const name = [...refs.keys()].filter(name => name !== "HEAD" && (tail === name || tail.startsWith(name + "/"))).sort((a, b) => b.length - a.length)[0];
	if (!name) throw new Error("GitHub ref was not found. Use an existing branch/tag or a full commit SHA.");
	return { commit: refs.get(name)!, path: tail.slice(name.length).replace(/^\//, ""), ref: name };
}

/** Never follow a link, including in an intermediate path component. */
async function safeRepoPath(root: string, requested: string): Promise<string> {
	const canonical = await realpath(root);
	const components = requested ? requested.split("/") : [];
	let candidate = canonical;
	for (const part of components) {
		if (!part || part === "." || part === ".." || part.toLowerCase() === ".git" || /[\\\x00-\x1f\x7f]/.test(part)) throw new Error("Unsafe repository path");
		candidate = join(candidate, part);
		const info = await lstat(candidate);
		if (info.isSymbolicLink() || !info.isFile() && !info.isDirectory()) throw new Error(`Repository symlink/special file skipped: ${requested}`);
	}
	const rel = relative(canonical, await realpath(candidate));
	if (rel === ".." || rel.startsWith(`..${sep}`) || resolve(canonical, rel) !== candidate) throw new Error("Repository path escapes checkout");
	return candidate;
}
async function listing(root: string, requested: string, signal?: AbortSignal): Promise<string> {
	const directory = await safeRepoPath(root, requested);
	const rows: string[] = [];
	for await (const entry of await opendir(directory)) {
		signal?.throwIfAborted();
		if (entry.name === ".git") continue;
		if (rows.length === 200) { rows.push("[Listing truncated at 200 entries; use Bash for a filtered listing.]"); break; }
		rows.push(`${entry.name}${entry.isSymbolicLink() ? " [symlink; not read]" : entry.isDirectory() ? "/" : !entry.isFile() ? " [special file; not read]" : ""}`);
	}
	return rows.sort().join("\n");
}
async function filePreview(root: string, requested: string, signal?: AbortSignal): Promise<string> {
	const path = await safeRepoPath(root, requested);
	const info = await lstat(path);
	if (info.isDirectory()) return listing(root, requested, signal);
	if (isProbablyBinary(await readSample(path, signal))) return `Binary file in checkout: ${requested}. Use parse for supported documents or Bash for format-specific inspection.`;
	if (info.size > 1024 * 1024) return `File exceeds inline preview limit. Use read in the checkout at ${requested}.`;
	return (await readBoundedFile(path, 1024 * 1024, signal)).toString("utf8");
}
export async function buildRepositorySummary(root: string, info: GitHubUrlInfo, signal?: AbortSignal): Promise<string> {
	signal?.throwIfAborted();
	if (info.type === "blob") return filePreview(root, info.path ?? "", signal);
	let result = await listing(root, info.path ?? "", signal);
	if (info.type === "root") {
		for (const name of ["README.md", "readme.md", "README", "README.txt", "README.rst"]) {
			try { result += `\n\n### ${name}\n${await filePreview(root, name, signal)}`; break; }
			catch (error) {
				if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
				signal?.throwIfAborted();
				if (String(error).includes("symlink/special")) { result += `\n[${name}: symlink/special file skipped]`; break; }
				throw error;
			}
		}
	}
	return result;
}
async function checkoutSize(root: string): Promise<number> {
	let bytes = 0, count = 0;
	async function walk(directory: string): Promise<void> {
		for await (const entry of await opendir(directory)) {
			if (++count > MAX_FILES) throw new Error("Repository exceeds file-count limit");
			if (entry.isSymbolicLink()) continue;
			const file = join(directory, entry.name);
			if (entry.isDirectory()) await walk(file);
			else if (entry.isFile()) bytes += (await lstat(file)).size;
			if (bytes > MAX_CHECKOUT_BYTES) throw new Error("Repository exceeds checkout byte limit");
		}
	}
	await walk(root); return bytes;
}
export async function parseGitHubSource(url: string, signal?: AbortSignal): Promise<GitHubParseResult | null> {
	const info = parseGitHubUrl(url); if (!info) return null;
	return withDeadline(signal, 90_000, async deadline => {
		const owned = await mkdtemp(join(tmpdir(), "pi-github-"));
		const staging = join(owned, "checkout.partial"), localPath = join(owned, "repo");
		const quota = new AbortController(), combined = AbortSignal.any([deadline, quota.signal]);
		let checking = false;
		const monitor = setInterval(() => {
			if (checking) return; checking = true;
			void checkoutSize(owned).catch(error => {
				// Git atomically renames pack/lock files while fetching; disappearance is not a quota failure.
				if (error?.code !== "ENOENT") quota.abort(error);
			}).finally(() => { checking = false; });
		}, 1000);
		monitor.unref();
		// No global filter drivers, templates or repo hooks execute during this read operation.
		const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
		Object.assign(env, { GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0", GIT_LFS_SKIP_SMUDGE: "1" });
		const git = (args: string[], cwd = owned) => runSourceCommand("git", ["-c", "core.hooksPath=/dev/null", "-c", "protocol.file.allow=never", "-c", "protocol.ext.allow=never", "-c", "credential.helper=!gh auth git-credential", ...args], { signal: combined, timeoutMs: 60_000, maxBytes: 4 * 1024 * 1024, env, cwd });
		try {
			const remote = `https://github.com/${info.owner}/${info.repo}.git`;
			const advertised = await git(["ls-remote", remote, "HEAD", "refs/heads/*", "refs/tags/*"]);
			const target = resolveGitHubRef(info, advertised.stdout);
			await mkdir(join(owned, "empty-template"));
			await git(["init", `--template=${join(owned, "empty-template")}`, staging]);
			await git(["remote", "add", "origin", remote], staging);
			await git(["fetch", "--no-tags", "--depth=1", "origin", target.commit], staging);
			const commit = (await git(["rev-parse", "FETCH_HEAD^{commit}"], staging)).stdout.trim();
			if (!/^[a-f\d]{40}$/i.test(commit)) throw new Error("Invalid fetched commit");
			// Peeled annotated tags resolve to commits; an explicit SHA must resolve exactly.
			if (commit !== target.commit) throw new Error("Fetched commit does not match the advertised target");
			await git(["-c", "submodule.recurse=false", "checkout", "--detach", commit], staging);
			await checkoutSize(owned);
			combined.throwIfAborted();
			await rename(staging, localPath);
			const fetchedAt = new Date().toISOString();
			const markdown = await buildRepositorySummary(localPath, { ...info, path: target.path }, combined);
			return { title: `${info.owner}/${info.repo}${target.path ? ` - ${target.path}` : ""}`, localPath, commit, fetchedAt,
				markdown: `## ${info.owner}/${info.repo}\n\nCommit: ${commit}\nRef: ${target.ref}\nFetched: ${fetchedAt}\n\n${markdown}\n\nUse read or Bash at the checkout above. Symlinks and special files are not followed by this summary. Preserve useful changes in project source/artifacts before the temporary checkout is removed.` };
		} catch (error) {
			await rm(owned, { recursive: true, force: true }); throw error;
		} finally { clearInterval(monitor); }
	});
}
