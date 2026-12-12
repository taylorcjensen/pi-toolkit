import { constants } from "node:fs";
import { open, realpath, type FileHandle } from "node:fs/promises";
import { isAbsolute, relative, sep } from "node:path";

export interface SearchHit {
  title: string;
  file: string;
  id: string;
  date: string;
  startedAt?: number;
  modifiedAt?: number;
  lastTurnAt?: number;
  // Positive keyword relevance supplied by the shared archive.
  match?: number;
  cwd: string;
  preview: string;
}

export function oneLine(text: string): string {
  return text.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/gu, " ").replace(/\s+/gu, " ").trim();
}

export function inProject(projectDir: string, cwd: string): boolean {
  if (!isAbsolute(cwd)) return false;
  const path = relative(projectDir, cwd);
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const RECENCY_HALF_LIFE = 36 * HOUR;

export function rankPickerHits(hits: SearchHit[], now = Date.now()): SearchHit[] {
  return hits.map((hit) => {
    const activity = hit.modifiedAt ?? hit.startedAt ?? Date.parse(hit.date);
    const age = Number.isFinite(activity) ? Math.max(0, now - activity) : Infinity;
    // Give recently active matches up to triple weight, with a rapid decay.
    // Keep relevance in the score so old strong matches can still surface.
    const score = Math.max(0, hit.match ?? 0) * (1 + 2 * 2 ** (-age / RECENCY_HALF_LIFE));
    return { hit, score };
  }).sort((a, b) => b.score - a.score).map(({ hit }) => hit);
}

export function formatLastTurnAge(hit: Pick<SearchHit, "lastTurnAt">, now = Date.now()): string {
  const { lastTurnAt } = hit;
  if (lastTurnAt === undefined || !Number.isFinite(lastTurnAt)) return "—";
  const elapsed = Math.max(0, now - lastTurnAt);
  const label = (amount: number, unit: string) => `${amount} ${unit}${amount === 1 ? "" : "s"}`;
  if (elapsed >= 365 * DAY) return label(Math.floor(elapsed / (365 * DAY)), "year");
  if (elapsed >= 30 * DAY) return label(Math.floor(elapsed / (30 * DAY)), "month");
  if (elapsed >= 7 * DAY) return label(Math.floor(elapsed / (7 * DAY)), "week");
  if (elapsed >= DAY) return label(Math.floor(elapsed / DAY), "day");
  if (elapsed >= HOUR) return `${label(Math.floor(elapsed / HOUR), "hour")} ago`;
  if (elapsed >= MINUTE) return `${label(Math.floor(elapsed / MINUTE), "minute")} ago`;
  return "Just now";
}

export async function readHitTimes(hit: SearchHit): Promise<SearchHit> {
  try {
    return await withSessionHit(hit, (_file, _size, _path, timestamp, modifiedAt) => {
      const startedAt = timestamp === undefined ? NaN : Date.parse(timestamp);
      return { ...hit, startedAt: Number.isFinite(startedAt) ? startedAt : undefined, modifiedAt };
    });
  } catch {
    // A missing or stale file can still be shown using the indexed date.
    return hit;
  }
}

export async function readHitLastTurn(hit: SearchHit, signal?: AbortSignal): Promise<SearchHit> {
  try {
    const lastTurnAt = await withSessionHit(hit, async (file, size) => {
      // Usually a small tail is enough; look farther back past large tool results.
      for (const limit of [64 * 1024, 512 * 1024, 8 * 1024 * 1024]) {
        signal?.throwIfAborted();
        const position = Math.max(0, size - limit);
        const buffer = Buffer.alloc(size - position);
        const { bytesRead } = await file.read(buffer, 0, buffer.length, position);
        const tail = buffer.subarray(0, bytesRead);
        const first = position ? tail.indexOf(10) : -1;
        if (position && first < 0) continue; // The tail starts inside a large record.
        for (let end = tail.length; end > first + 1;) {
          const start = tail.lastIndexOf(10, end - 1);
          const line = tail.subarray(start + 1, end);
          end = start;
          if (!line.length) continue;
          try {
            const entry = JSON.parse(line.toString("utf8"));
            const role = entry?.message?.role;
            if (entry?.type !== "message" || (role !== "user" && role !== "assistant")) continue;
            // Pi persists assistant messages at message_end. The nested
            // timestamp can be from the start of a long generation instead.
            const savedAt = typeof entry.timestamp === "string" ? Date.parse(entry.timestamp) : NaN;
            if (Number.isFinite(savedAt)) return savedAt;
            const messageAt = entry.message.timestamp;
            if (typeof messageAt === "number" && Number.isFinite(messageAt)) return messageAt;
            return undefined;
          } catch {
            // Ignore malformed or partially appended JSONL records.
          }
        }
        if (!position) break;
      }
    });
    return { ...hit, lastTurnAt };
  } catch {
    // Don't substitute a start time or file modification time for a turn.
    return hit;
  }
}

// Validate the chosen file against its header. Never switch using a path
// blindly extracted from text, and never read a full transcript for this check.
export function resolveSessionHit(hit: SearchHit): Promise<string> {
  return withSessionHit(hit, (_file, _size, path) => path);
}

type SessionReader<T> = (file: FileHandle, size: number, path: string, timestamp: string | undefined, modifiedAt: number) => T | Promise<T>;

export function withSessionHit<T>(hit: SearchHit, read: SessionReader<T>): Promise<T> {
  return withSessionFile(hit.file, read, hit.id);
}

export async function withSessionFile<T>(filePath: string, read: SessionReader<T>, expectedId?: string): Promise<T> {
  const path = await realpath(filePath);
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile()) throw new Error("Result is not a session file");
    const buffer = Buffer.alloc(16 * 1024);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    const end = buffer.subarray(0, bytesRead).indexOf(10);
    if (end === -1 && bytesRead === buffer.length) throw new Error("Session header is too long");
    const header = JSON.parse(buffer.subarray(0, end === -1 ? bytesRead : end).toString("utf8"));
    if (header?.type !== "session" || typeof header.id !== "string" || (expectedId !== undefined && header.id !== expectedId)) {
      throw new Error("Session result no longer matches the file");
    }
    return await read(file, stat.size, path, typeof header.timestamp === "string" ? header.timestamp : undefined, stat.mtimeMs);
  } finally {
    await file.close();
  }
}
