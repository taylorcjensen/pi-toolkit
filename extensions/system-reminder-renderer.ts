import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Box, Spacer, Text } from "@earendil-works/pi-tui";

const SYSTEM_REMINDER_WRAPPER =
	/^\s*<system-reminder\b[^>]*>\s*([\s\S]*?)\s*<\/system-reminder>\s*$/;

type MessageContent = string | Array<{ type: string; text?: string }>;

function extractTextContent(content: MessageContent): string {
	if (typeof content === "string") return content;

	return content
		.filter((chunk): chunk is { type: "text"; text: string } => chunk.type === "text")
		.map((chunk) => chunk.text)
		.join("\n");
}

function stripSystemReminderWrapper(text: string): string {
	const match = text.match(SYSTEM_REMINDER_WRAPPER);
	return match ? match[1].trim() : text;
}

export default function (pi: ExtensionAPI) {
	pi.registerMessageRenderer("system-reminder", (message, _options, theme) => {
		const visibleContent = stripSystemReminderWrapper(extractTextContent(message.content));
		const box = new Box(1, 1, (text) => theme.bg("customMessageBg", text));
		const label = theme.fg("customMessageLabel", theme.bold("[system-reminder]"));
		const body = theme.fg("customMessageText", visibleContent);

		box.addChild(new Text(label, 0, 0));
		box.addChild(new Spacer(1));
		box.addChild(new Text(body, 0, 0));
		return box;
	});
}
