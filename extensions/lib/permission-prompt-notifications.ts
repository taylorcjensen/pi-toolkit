import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

export const PERMISSION_PROMPT_NOTIFICATION_START_EVENT =
  "notify-sound:permission-prompt:start";
export const PERMISSION_PROMPT_NOTIFICATION_END_EVENT =
  "notify-sound:permission-prompt:end";

export interface PermissionPromptNotificationStartEvent {
  promptId: string;
  ctx: ExtensionContext;
}

export interface PermissionPromptNotificationEndEvent {
  promptId: string;
}

let nextPermissionPromptId = 0;

export function beginPermissionPromptNotification(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
): string {
  const promptId = `permission-prompt-${Date.now()}-${++nextPermissionPromptId}`;
  pi.events.emit(PERMISSION_PROMPT_NOTIFICATION_START_EVENT, { promptId, ctx });
  return promptId;
}

export function endPermissionPromptNotification(
  pi: ExtensionAPI,
  promptId: string,
): void {
  pi.events.emit(PERMISSION_PROMPT_NOTIFICATION_END_EVENT, { promptId });
}
