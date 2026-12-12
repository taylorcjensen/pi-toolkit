import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { defineTool, truncateHead, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "@earendil-works/pi-ai";
import { Type } from "typebox";

const exec = promisify(execFile);
const gitOptions = ["--no-pager", "--no-optional-locks", "--no-lazy-fetch", "--literal-pathspecs",
	"-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
const patchOptions = ["--no-color", "--no-ext-diff", "--no-textconv", "--submodule=short", "--ignore-submodules=dirty"];
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

async function git(cwd: string, args: string[], signal?: AbortSignal): Promise<string> {
	try {
		const { stdout } = await exec("git", [...gitOptions, ...args], {
			cwd, signal, encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024,
			// Do not inherit Git's repository redirects, trace sinks, or config overrides from the host.
			env: { PATH: process.env.PATH, HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, LC_ALL: "C" },
		});
		return stdout;
	} catch (cause) {
		const error = cause as NodeJS.ErrnoException & { stderr?: string; killed?: boolean };
		if (error.code === "ABORT_ERR") throw cause;
		if (error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" || error.killed) {
			throw new Error("Git exceeded the output or time limit. Narrow the diff by path or request the file list.");
		}
		throw new Error(`Git failed: ${error.stderr?.trim().slice(0, 1000) || error.code || "unknown error"}`);
	}
}

function repoPath(path: string): string {
	if (!path || /[\p{Cc}]/u.test(path) || path.split("/").some(part => !part || part === "." || part === "..")) {
		throw new Error("Use a literal repository-relative path without traversal or control characters.");
	}
	return path;
}

async function commit(cwd: string, ref: string, signal?: AbortSignal): Promise<string> {
	if (!ref || ref.startsWith("-") || /[:\p{Cc}]/u.test(ref)) throw new Error("Use a commit ID or ref, not a Git option or object path.");
	const id = (await git(cwd, ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`], signal)).trim();
	if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(id)) throw new Error("Git did not resolve a single commit.");
	return id;
}

function result(title: string, output: string, hint: string) {
	const cut = truncateHead(output);
	return {
		content: [{ type: "text" as const, text: `${title}\n\n${cut.content || "(No output)"}${cut.truncated ? `\n\n[Output truncated. ${hint}]` : ""}` }],
		details: { truncated: cut.truncated },
	};
}

export default function (pi: ExtensionAPI) {
	pi.registerTool(defineTool({
		name: "git_diff",
		label: "Git diff",
		description: "Inspect a staged diff or compare two commits in the assigned repository. Optional literal paths or file list. Output is bounded.",
		annotations,
		parameters: Type.Object({
			scope: StringEnum(["staged", "commits"] as const),
			base: Type.Optional(Type.String({ description: "Base ref; required for commits. Staged defaults to HEAD (or the empty tree for a new repo)." })),
			head: Type.Optional(Type.String({ description: "Head ref; required for commits." })),
			mergeBase: Type.Optional(Type.Boolean({ description: "Compare from the merge base (PR-style); commits only." })),
			paths: Type.Optional(Type.Array(Type.String({ description: "Literal repository-relative path, no glob." }), { maxItems: 32 })),
			filesOnly: Type.Optional(Type.Boolean({ description: "List changed files and statuses instead of the patch." })),
		}, { additionalProperties: false }),
		async execute(_id, params, signal, _update, ctx) {
			const paths = (params.paths ?? []).map(repoPath);
			const root = (await git(ctx.cwd, ["rev-parse", "--show-toplevel"], signal)).replace(/\n$/, "");
			const args = ["diff", ...patchOptions, params.filesOnly ? "--name-status" : "--patch"];
			let title: string;
			if (params.scope === "staged") {
				if (params.head !== undefined || params.mergeBase) throw new Error("Staged diff does not accept a head or merge base.");
				const base = params.base === undefined ? undefined : await commit(root, params.base, signal);
				args.push("--cached", ...(base ? [base] : []));
				title = `Staged diff against ${base ?? "HEAD (empty tree if unborn)"}`;
			} else {
				if (!params.base || !params.head) throw new Error("Commit comparison requires both base and head.");
				const base = await commit(root, params.base, signal);
				const head = await commit(root, params.head, signal);
				if (params.mergeBase) args.push("--merge-base");
				args.push(base, head);
				title = `Git diff ${params.mergeBase ? "from the merge base of " : ""}${base} → ${head}`;
			}
			return result(title, await git(root, [...args, "--", ...paths], signal), "Narrow by path or request filesOnly.");
		},
	}));

	pi.registerTool(defineTool({
		name: "git_show",
		label: "Git show",
		description: "Inspect a commit and its patch, or read one historical file at that commit. Output is bounded.",
		annotations,
		parameters: Type.Object({
			ref: Type.String({ description: "Commit ID or ref, such as HEAD or HEAD^." }),
			path: Type.Optional(Type.String({ description: "Literal repository-relative file path at the ref. Omit for commit details and patch." })),
		}, { additionalProperties: false }),
		async execute(_id, { ref, path }, signal, _update, ctx) {
			const id = await commit(ctx.cwd, ref, signal);
			const target = path === undefined ? id : `${id}:${repoPath(path)}`;
			const args = ["show", ...patchOptions, "--no-notes", "--no-show-signature", "--format=fuller", target, "--"];
			return result(`Git show ${target}`, await git(ctx.cwd, args, signal), "Use git_diff with a path for a narrower patch, or request an excerpt from the caller.");
		},
	}));
}
