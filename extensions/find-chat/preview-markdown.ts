import type { Theme } from "@earendil-works/pi-coding-agent";
import type { Markdown, MarkdownTheme } from "@earendil-works/pi-tui";
import type { PreviewSection } from "./chat-preview.ts";

export function previewMarkdown(
  Component: typeof Markdown,
  { role, text }: PreviewSection,
  theme: Pick<Theme, "fg" | "bg">,
  markdownTheme: MarkdownTheme,
): Markdown {
  // Match Pi's user and assistant Markdown without transcript padding or shell markers.
  const user = role === "user";
  return new Component(text, 1, 0, markdownTheme, user ? {
    color: (s) => theme.fg("userMessageText", s),
    bgColor: (s) => theme.bg("userMessageBg", s),
  } : undefined, { preserveOrderedListMarkers: user, preserveBackslashEscapes: user });
}
