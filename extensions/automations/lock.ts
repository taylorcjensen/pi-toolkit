import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";

export type AutomationLock = {
	path: string;
	token: string;
	release: () => Promise<void>;
};

type LockOwner = {
	pid: number;
	token: string;
	acquiredAt: string;
};

const OWNER_FILENAME = "owner.json";

function isRunning(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}

function parseOwner(value: string): LockOwner | undefined {
	try {
		const owner = JSON.parse(value) as Partial<LockOwner>;
		if (!Number.isInteger(owner.pid) || (owner.pid ?? 0) < 1) return undefined;
		if (typeof owner.token !== "string" || owner.token === "") return undefined;
		if (typeof owner.acquiredAt !== "string" || Number.isNaN(Date.parse(owner.acquiredAt))) return undefined;
		return owner as LockOwner;
	} catch {
		return undefined;
	}
}

async function readOwner(path: string): Promise<LockOwner | undefined> {
	try {
		return parseOwner(await readFile(join(path, OWNER_FILENAME), "utf8"));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
		return undefined;
	}
}

async function quarantineConfirmedStaleLock(path: string): Promise<boolean> {
	const owner = await readOwner(path);
	if (!owner || isRunning(owner.pid)) return false;
	const quarantinePath = `${path}.stale-${owner.token}`;
	try {
		await rename(path, quarantinePath);
		return true;
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (["ENOENT", "EEXIST", "ENOTEMPTY"].includes(code ?? "")) return false;
		throw error;
	}
}

async function createOwnedLock(path: string, token: string): Promise<void> {
	await mkdir(path, { mode: 0o700 });
	const ownerPath = join(path, OWNER_FILENAME);
	try {
		const handle = await open(ownerPath, "wx", 0o600);
		try {
			await handle.writeFile(`${JSON.stringify({ pid: process.pid, token, acquiredAt: new Date().toISOString() })}\n`);
			await handle.sync();
		} finally {
			await handle.close();
		}
	} catch (error) {
		await rm(path, { recursive: true, force: true });
		throw error;
	}
}

export async function acquireAutomationLock(path: string): Promise<AutomationLock | null> {
	await mkdir(dirname(path), { recursive: true, mode: 0o700 });
	for (let attempt = 0; attempt < 2; attempt++) {
		const token = randomUUID();
		try {
			await createOwnedLock(path, token);
			return {
				path,
				token,
				release: async () => {
					const owner = await readOwner(path);
					if (owner?.token === token) await rm(path, { recursive: true, force: true });
				},
			};
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
			if (!(await quarantineConfirmedStaleLock(path))) return null;
		}
	}
	return null;
}
