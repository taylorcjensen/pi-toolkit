import { getMarkdownTheme, type ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { Input, Markdown, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { basename } from "node:path";
import { excerpt, readChatPreview, type PreviewSection } from "./chat-preview.ts";
import { previewMarkdown } from "./preview-markdown.ts";
import { formatLastTurnAge, oneLine, type SearchHit } from "./search-results.ts";

export type SearchResponse = { hits: SearchHit[]; message?: string } | { error: string };

export type SearchScope = "global" | "project";
type Search = (query: string, scope: SearchScope, signal?: AbortSignal) => Promise<SearchResponse>;
const PREVIEW_DELAY = 90;

function projectName(hit: SearchHit): string {
  return oneLine(basename(hit.cwd) || hit.cwd) || "unknown project";
}

export function hitLabel(hit: SearchHit): string {
  return `${formatLastTurnAge(hit)}  ${projectName(hit)}`;
}

export function livePicker(ctx: ExtensionCommandContext, initial: string, search: Search, initialScope: SearchScope = "global", indexChanged?: Promise<boolean>) {
  return ctx.ui.custom<SearchHit | undefined>((tui, theme, keys, done) => {
    const input = new Input({ prompt: " Find chat › " });
    input.setValue(initial);
    let query = "";
    let scope = initialScope;
    let revision = 0;
    let closed = false;
    let pending: { query: string; scope: SearchScope; revision: number } | undefined;
    let active: AbortController | undefined;
    let error = "";
    let checkingIndex = Boolean(indexChanged);
    let displayed = { query: "", revision: 0, message: "" };
    let hits: SearchHit[] = [];
    let selectedIndex = 0;

    let previewTimer: ReturnType<typeof setTimeout> | undefined;
    let previewRevision = 0;
    let preview: { label: string; markdown: Markdown }[] | undefined;
    let previewOffset = 0;
    let previewPage = 1;

    const selected = () => hits[selectedIndex];

    function refreshPreview() {
      clearTimeout(previewTimer);
      const version = ++previewRevision;
      preview = undefined;
      previewOffset = 0;
      const hit = selected();
      if (!hit) return;
      const resultQuery = displayed.query;
      previewTimer = setTimeout(async () => {
        const sections = await readChatPreview(hit, resultQuery).catch(() => []);
        if (closed || version !== previewRevision) return;
        const content: PreviewSection[] = sections.length || !hit.preview ? sections : [
          { label: "Indexed context", role: "summary", text: excerpt(hit.preview) },
        ];
        const markdownTheme = getMarkdownTheme();
        preview = content.map((section) => ({ label: section.label, markdown: previewMarkdown(Markdown, section, theme, markdownTheme) }));
        tui.requestRender();
      }, PREVIEW_DELAY);
    }

    function table(width: number, maxRows: number) {
      const now = Date.now();
      const ages = hits.map((hit) => formatLastTurnAge(hit, now));
      const ageLabel = "Last turn";
      const ageWidth = width >= 32 ? Math.max(ageLabel.length, ...ages.map((age) => age.length)) : 0;
      const titleWidth = Math.max(0, width - 2 - (ageWidth && ageWidth + 1));
      const cell = (value: string, size: number) => truncateToWidth(value, size, "…", true);
      const row = (marker: string, title: string, age: string) =>
        cell(marker, Math.min(width, 2)) + cell(title, titleWidth) + (ageWidth ? ` ${cell(age, ageWidth)}` : "");
      const start = Math.max(0, Math.min(selectedIndex - Math.floor(maxRows / 2), hits.length - maxRows));
      return [theme.fg("muted", row("", "Chat", ageLabel)), ...hits.slice(start, start + maxRows).map((hit, i) => {
        const focused = start + i === selectedIndex;
        const text = row(focused ? "▶" : "", hit.title, ages[start + i]);
        return focused ? theme.bg("selectedBg", theme.fg("accent", text)) : text;
      })];
    }

    async function runPending() {
      if (closed || active || !pending) return;
      const request = pending;
      pending = undefined;
      const controller = new AbortController();
      active = controller;
      tui.requestRender();
      try {
        const result = await search(request.query, request.scope, controller.signal);
        // Compare against what was shown, not what's currently in the input.
        // An in-flight search can provide useful results while a newer edit waits.
        if (closed || request.revision <= displayed.revision) return;
        if ("error" in result) {
          if (request.revision === revision) error = result.error;
          return;
        }
        const previousSelection = displayed.query === request.query ? selected()?.id : undefined;
        displayed = { ...request, message: result.message ?? "" };
        hits = result.hits;
        selectedIndex = previousSelection ? Math.max(0, hits.findIndex(hit => hit.id === previousSelection)) : 0;
        refreshPreview();
      } finally {
        active = undefined;
        if (!closed) {
          tui.requestRender();
          void runPending();
        }
      }
    }

    function enqueue() {
      error = "";
      pending = { query, scope, revision: ++revision };
      void runPending();
    }

    function clearResults() {
      pending = undefined;
      active?.abort();
      error = "";
      displayed = { query: "", revision: ++revision, message: "" };
      hits = [];
      selectedIndex = 0;
      refreshPreview();
    }

    function updateQuery(value: string) {
      const draft = oneLine(value);
      if (draft === query) return;
      query = draft;
      if (query) {
        // Keep results and their preview visible until a newer search succeeds.
        // While upstream is busy, only the latest edit goes into the queue.
        enqueue();
      } else clearResults();
    }

    function dispose() {
      closed = true;
      clearTimeout(previewTimer);
      active?.abort();
    }

    function finish(hit?: SearchHit) {
      dispose();
      done(hit);
    }

    updateQuery(initial);
    void indexChanged?.then(changed => {
      if (closed) return;
      checkingIndex = false;
      // A queued edit hasn't run yet and will already see the updated index.
      if (changed && query && !pending) enqueue();
      else tui.requestRender();
    });
    return {
      get focused() { return input.focused; },
      set focused(value: boolean) { input.focused = value; },
      dispose,
      invalidate() { input.invalidate(); preview?.forEach(({ markdown }) => markdown.invalidate()); },
      handleInput(data: string) {
        if (keys.matches(data, "tui.select.cancel")) return finish();
        if (keys.matches(data, "tui.input.tab")) {
          scope = scope === "global" ? "project" : "global";
          // Never leave rows from the previous scope selectable.
          clearResults();
          if (query) enqueue();
        } else if (keys.matches(data, "tui.select.confirm")) {
          const hit = selected();
          if (hit) return finish(hit);
          if (query && !active) enqueue();
        } else if (hits.length && (keys.matches(data, "tui.select.up") || keys.matches(data, "tui.select.down"))) {
          const step = keys.matches(data, "tui.select.up") ? -1 : 1;
          selectedIndex = (selectedIndex + step + hits.length) % hits.length;
          if (hits.length > 1) refreshPreview();
        } else if (keys.matches(data, "tui.select.pageUp")) {
          previewOffset = Math.max(0, previewOffset - previewPage);
        } else if (keys.matches(data, "tui.select.pageDown")) {
          previewOffset += previewPage;
        } else {
          input.handleInput(data);
          updateQuery(input.getValue());
        }
        tui.requestRender();
      },
      render(width: number) {
        const fit = (s: string, size = width) => truncateToWidth(s, size, "…");
        const badge = width >= 27 ? theme.fg("muted", scope === "global" ? "  [Global]" : "  [Project]") : "";
        const lines = input.render(width - visibleWidth(badge));
        lines[0] += badge;
        if (!query) return lines;
        const hit = selected();
        const searching = active || pending;
        if (!hit) {
          const message = error || (searching ?
            `${displayed.message ? `${displayed.message} ` : ""}Searching indexed chats…` :
            checkingIndex ? "Checking for new chats…" : displayed.message);
          if (message) lines.push(fit(theme.fg(error ? "warning" : "muted", ` ${message}`)));
          return lines;
        }
        const split = width >= 76;
        const divider = theme.fg("borderMuted", " │");
        const leftWidth = split ? Math.min(72, Math.floor(width * 0.46)) : width;
        const rightWidth = split ? width - leftWidth - 2 : width;
        const bodyRows = Math.max(3, Math.min(19, tui.terminal.rows - 5));
        const maxResults = split ? bodyRows - 1 : Math.max(1, Math.min(5, Math.floor(bodyRows / 3)));
        const results = table(leftWidth, maxResults);
        const projectLine = fit(theme.fg("muted", ` Project: ${projectName(hit)}`), rightWidth);
        const height = Math.max(1, bodyRows - (split ? 0 : results.length) - 1);
        const sectionLines = preview?.flatMap(({ label, markdown }) => [
          fit(theme.fg("accent", ` ${label}`), rightWidth),
          ...markdown.render(rightWidth),
        ]) ?? [fit(theme.fg("muted", " Loading preview…"), rightWidth)];
        if (!sectionLines.length) sectionLines.push(fit(theme.fg("muted", " No saved text excerpt available."), rightWidth));
        previewPage = Math.max(1, height - 1);
        previewOffset = Math.min(previewOffset, Math.max(0, sectionLines.length - height));
        const detail = [projectLine, ...sectionLines.slice(previewOffset, previewOffset + height)];
        if (split) {
          for (let i = 0; i < Math.max(results.length, detail.length); i++) {
            lines.push(truncateToWidth(results[i] ?? "", leftWidth, "", true) + divider + (detail[i] ?? ""));
          }
        } else lines.push(...results, ...detail);
        const position = hits.length > 1 ? ` ${selectedIndex + 1}/${hits.length}  ` : " ";
        const status = searching ? "Updating…  " : error ? `${error}  ` : "";
        lines.push(fit(theme.fg("dim", `${position}${status}Tab Scope  ↑/↓ Select  PgUp/PgDn Preview  Enter Resume  Esc Cancel`)));
        return lines;
      },
    };
  });
}
