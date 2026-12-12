import type { FileHandle } from "node:fs/promises";
import { stripVTControlCharacters } from "node:util";
import { withSessionFile, withSessionHit, type SearchHit } from "./search-results.ts";

type PreviewRole = "user" | "assistant" | "summary";
export interface PreviewSection {
  label: string;
  role: PreviewRole;
  text: string;
}

type Entry = { role: PreviewRole; text: string };
const HEAD_BYTES = 128 * 1024;
const TAIL_BYTES = 512 * 1024;
const LIVE_TAIL_LIMIT = 8 * 1024 * 1024;
const EXCERPT_CHARS = 3600;
const STOP_WORDS = new Set("about again are can chat could did does find for from had have how into the that this was were what when where which who why will with would you your".split(" "));

function cleanMarkdown(raw: string): string {
  // Keep Markdown whitespace, not control sequences from old transcript data.
  return stripVTControlCharacters(raw)
    .replace(/\r\n?/gu, "\n")
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/gu, "")
    .replace(/<system-reminder\b[^>]*>[\s\S]*?<\/system-reminder>/gu, "")
    .trim();
}

function entries(buffer: Buffer): Entry[] {
  const out: Entry[] = [];
  for (const line of buffer.toString("utf8").split("\n")) {
    try {
      const record = JSON.parse(line);
      if (record?.type === "compaction" && typeof record.summary === "string") {
        const text = cleanMarkdown(record.summary);
        if (text) out.push({ role: "summary", text });
      } else if (record?.type === "message") {
        const { role, content } = record.message ?? {};
        if (role !== "user" && role !== "assistant") continue;
        const raw = typeof content === "string" ? content : Array.isArray(content)
          ? content.filter((block) => block?.type === "text" && typeof block.text === "string").map((block) => block.text).join("\n\n")
          : "";
        const text = cleanMarkdown(raw);
        if (text) out.push({ role, text });
      }
    } catch {
      // Ignore an incomplete append or malformed entry, not the whole preview.
    }
  }
  return out;
}

async function read(file: FileHandle, length: number, position: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead);
}

export async function readChatPreview(hit: SearchHit, query: string): Promise<PreviewSection[]> {
  return withSessionHit(hit, async (file, size) => {
    // Ordinary chats fit in one read. For big sessions, sample both ends and
    // drop partial JSONL records instead of loading arbitrarily large tool output.
    const all = size <= HEAD_BYTES + TAIL_BYTES;
    const head = await read(file, all ? size : HEAD_BYTES, 0);
    const first = entries(all ? head : head.subarray(0, head.lastIndexOf(10) + 1));
    const tail = all ? undefined : await read(file, TAIL_BYTES, size - TAIL_BYTES);
    const boundary = tail?.indexOf(10) ?? -1;
    const last = all ? first : boundary < 0 ? [] : entries(tail!.subarray(boundary + 1));
    const sampled = all ? first : [...first, ...last];
    const recent = last.length ? last : first;

    let best: { entry: Entry; score: number; start: number } | undefined;
    const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}_-]{3,}/gu) ?? [])]
      .filter((term) => !STOP_WORDS.has(term)).slice(0, 24);
    for (const entry of sampled) {
      if (!terms.length || entry.role === "summary") continue;
      const body = entry.text.toLowerCase();
      const positions = terms.map((term) => body.indexOf(term)).filter((i) => i >= 0);
      if (positions.length && (!best || positions.length >= best.score)) {
        best = { entry, score: positions.length, start: Math.min(...positions) };
      }
    }

    const sections: PreviewSection[] = [];
    const shown = new Set<Entry>();
    function add(label: string, entry?: Entry, start = 0) {
      if (!entry || shown.has(entry)) return;
      shown.add(entry);
      sections.push({ label, role: entry.role, text: excerpt(entry.text, start) });
    }
    if (best) add(best.entry.role === "user" ? "Matching request" : "Matching reply", best.entry, best.start);
    add("Recent request", recent.findLast((entry) => entry.role === "user"));
    add("Recent reply", recent.findLast((entry) => entry.role === "assistant"));
    add("Opening request", first.find((entry) => entry.role === "user"));
    add("Saved summary", sampled.findLast((entry) => entry.role === "summary"));
    return sections;
  });
}

export function readRecentChatPreview(path: string): Promise<PreviewSection[]> {
  return withSessionFile(path, async (file, size) => {
    async function readTail(limit: number) {
      const start = Math.max(0, size - limit);
      const tail = await read(file, Math.min(size, limit), start);
      const first = start ? tail.indexOf(10) : -1;
      // Drop partial records at either end of the tail, including an in-progress append.
      const end = tail.lastIndexOf(10);
      return end > first ? entries(tail.subarray(first + 1, end)).filter(({ role }) => role !== "summary") : [];
    }
    let recent = await readTail(TAIL_BYTES);
    // A single large tool result or attachment can fill the normal tail sample.
    if (!recent.length && size > TAIL_BYTES) recent = await readTail(LIVE_TAIL_LIMIT);
    return recent.slice(-6).map(({ role, text }) => ({ role, label: role === "user" ? "You" : "Pi", text: excerpt(text) }));
  });
}

export function excerpt(text: string, match = 0): string {
  if (text.length <= EXCERPT_CHARS) return text;
  // Start near a deep match, but prefer paragraph/line boundaries so Pi can
  // still parse headings, lists, and code instead of rendering flattened text.
  const near = Math.max(0, match - 500);
  const boundary = text.lastIndexOf("\n\n", near);
  const line = text.lastIndexOf("\n", near);
  let start = 0;
  if (match >= 1400) {
    if (boundary >= 0 && near - boundary < 700) start = boundary + 2;
    else if (line >= 0 && near - line < 700) start = line + 1;
    else start = near;
  }
  const end = Math.min(text.length, start + EXCERPT_CHARS);
  const endLine = text.lastIndexOf("\n", end);
  const stop = end < text.length && endLine > start && end - endLine < 400 ? endLine : end;
  return `${start ? "…\n\n" : ""}${text.slice(start, stop).trimEnd()}${stop < text.length ? "\n\n…" : ""}`;
}
