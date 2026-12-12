import type { ToolRenderers } from "@earendil-works/pi-coding-agent";
import { Container, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { formatLastTurnAge, oneLine } from "./search-results.ts";

const INDENT = "  ";
const DOT = " · ";
type Line = string | { text: string; suffix: string };

function fit(line: Line, width: number): string {
  if (typeof line === "string") return truncateToWidth(line, width, "…");
  const room = width - visibleWidth(line.suffix);
  return room > INDENT.length
    ? truncateToWidth(line.text, room, "…") + line.suffix
    : truncateToWidth(line.text, width, "…");
}

function compactLines(lines: Line[]) {
  return {
    render: (width: number) => lines.map(line => fit(line, width)),
    invalidate() {},
  };
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function inline(value: unknown): string {
  return typeof value === "string" ? oneLine(value) : "";
}

function count(length: number, singular: string, plural: string): string {
  return length === 0 ? `No ${plural}` : `${length} ${length === 1 ? singular : plural}`;
}

function age(now: number, ...timestamps: unknown[]): string {
  for (const timestamp of timestamps) {
    const time = typeof timestamp === "string" ? Date.parse(timestamp) : NaN;
    if (Number.isFinite(time)) {
      return formatLastTurnAge({ lastTurnAt: time }, now).replace(/ ago$/, "").replace(/^Just now$/, "just now");
    }
  }
  return "";
}

const roles: Record<string, string> = {
  user: "You", assistant: "Assistant", tool_call: "Tool call", tool_result: "Tool result",
};

export function historyRenderers(op: "search" | "read"): ToolRenderers {
  const search = op === "search";
  return {
    renderCall(args, theme, context) {
      const name = search ? "session_search" : "session_read";
      const title = theme.fg("toolTitle", theme.bold(name));
      const query = search ? inline(record(args).query) : "";
      const pending = query ? theme.fg("dim", DOT) + theme.fg("muted", query) : "";
      // Pi builds the call slot first. Read the result's summary when the Box draws it.
      return {
        render: width => [fit(title + (context.state.historySummary ?? pending), width)],
        invalidate() {},
      };
    },
    renderResult(result, { isPartial }, theme, context) {
      delete context.state.historySummary;
      if (isPartial) return new Container();
      if (context.isError) {
        const error = result.content.find(block => block.type === "text");
        const message = error?.type === "text" ? inline(error.text) : "";
        return compactLines([INDENT + theme.fg("error", message || "History request failed")]);
      }

      const details = record(result.details);
      const rows = search ? details.hits : details.messages;
      if (!Array.isArray(rows)) {
        return compactLines([INDENT + theme.fg("muted", "Result unavailable")]);
      }

      const separator = theme.fg("dim", DOT);
      const label = search ? count(rows.length, "match", "matches") : count(rows.length, "message", "messages");
      const subject = search
        ? inline(details.query) || inline(record(context.args).query)
        : inline(record(details.session).title) || "Untitled chat";
      const fallback = search && record(details.retrieval).semantic_unavailable;
      context.state.historySummary = separator + theme.fg(rows.length ? "success" : "muted", label)
        + (fallback ? separator + theme.fg("warning", "Keyword fallback") : "")
        + (subject ? separator + theme.fg("muted", subject) : "");

      const lines: Line[] = [];
      const seen = new Set<string>();
      const now = Date.now();
      for (const value of rows) {
        const row = record(value);
        if (search && typeof row.session_id === "string") {
          if (seen.has(row.session_id)) continue;
          seen.add(row.session_id);
        }
        const role = typeof row.role === "string" && Object.hasOwn(roles, row.role) ? roles[row.role] : "Message";
        const preview = inline(row.text);
        const summary = search
          ? theme.fg("toolOutput", inline(row.title) || "Untitled chat")
          : theme.fg("muted", role) + (preview ? theme.fg("dim", ": ") + theme.fg("toolOutput", preview) : "");
        const elapsed = search ? age(now, row.last_chat_at, row.started_at, row.timestamp) : age(now, row.timestamp);
        const text = INDENT + summary;
        lines.push(elapsed ? { text, suffix: separator + theme.fg("dim", elapsed) } : text);
      }
      return compactLines(lines);
    },
  };
}
