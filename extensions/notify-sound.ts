import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isAbsolute } from "node:path";
import { option } from "./lib/settings.ts";
import {
  PERMISSION_PROMPT_NOTIFICATION_END_EVENT,
  PERMISSION_PROMPT_NOTIFICATION_START_EVENT,
  type PermissionPromptNotificationEndEvent,
  type PermissionPromptNotificationStartEvent,
} from "./lib/permission-prompt-notifications";
import { createSubagentActivityMonitor } from "./lib/subagent-activity";

const DEFAULT_WAIT_DURATION = 15_000;
const DEFAULT_POLL_INTERVAL = 1_000;
const DEFAULT_SETTLE_DELAY = 200;

type NotificationKind = "completion" | "permission";

export interface NotifySoundOptions {
  waitDuration?: number;
  pollInterval?: number;
  settleDelay?: number;
  now?: () => number;
  sleep?: (duration: number) => Promise<void>;
  isGhosttyFocused?: () => Promise<boolean>;
  playSound?: (kind: NotificationKind) => void | Promise<void>;
}

function isPrintMode() {
  return process.argv.includes("--print") || process.argv.includes("-p");
}

function notificationWindow() {
  let token = 0;
  return {
    cancel() {
      token += 1;
    },
    begin() {
      token += 1;
      return token;
    },
    isCurrent(candidate: number) {
      return candidate === token;
    },
  };
}

export function registerNotifySound(
  pi: ExtensionAPI,
  options: NotifySoundOptions = {},
) {
  // Rex already consumes Pi's program status and handles pane-aware notifications.
  if (process.env.REX_BLOCK && !process.env.TMUX) return;
  if (isPrintMode()) return;

  const sound = option("notify-sound", "soundFile", "");
  if (!options.playSound && !isAbsolute(sound)) return;
  const player = option("notify-sound", "player", "afplay");
  const focusApp = option("notify-sound", "focusApp", "");
  const waitDuration = options.waitDuration ?? DEFAULT_WAIT_DURATION;
  const pollInterval = options.pollInterval ?? DEFAULT_POLL_INTERVAL;
  const settleDelay = options.settleDelay ?? DEFAULT_SETTLE_DELAY;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((duration: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, duration)));
  const activePermissionPrompts = new Map<string, ExtensionContext>();
  const completionWindow = notificationWindow();
  const permissionWindow = notificationWindow();
  const { monitor, dispose } = createSubagentActivityMonitor(pi);
  let completionEpoch = 0;
  let pendingCompletion: { epoch: number; ctx: ExtensionContext } | null = null;

  async function isGhosttyFocused(): Promise<boolean> {
    if (options.isGhosttyFocused) return options.isGhosttyFocused();
    if (!focusApp) return false;
    try {
      const result = await pi.exec("bash", [
        "-c",
        'lsappinfo info -only name $(lsappinfo front) 2>/dev/null | grep -Fq -- "$1"',
        "focus-check",
        focusApp,
      ]);
      return result.code === 0;
    } catch {
      return false;
    }
  }

  function isWaitingForTurnComplete(ctx: ExtensionContext) {
    return ctx.isIdle()
      && !ctx.hasPendingMessages()
      && activePermissionPrompts.size === 0
      && !monitor.isBusy();
  }

  function isWaitingForPermissionPrompt(
    ctx: ExtensionContext,
    promptId: string,
  ) {
    return activePermissionPrompts.has(promptId) && !ctx.hasPendingMessages();
  }

  function playNotification(kind: NotificationKind) {
    if (options.playSound) {
      void options.playSound(kind);
      return;
    }
    pi.exec(player, [sound]).catch(() => {});
  }

  function scheduleDelayedNotification(
    kind: NotificationKind,
    ctx: ExtensionContext,
    isStillWaiting: () => boolean,
  ) {
    const window = kind === "completion" ? completionWindow : permissionWindow;
    const token = window.begin();

    const abandonCurrentCompletion = () => {
      if (kind === "completion" && window.isCurrent(token)) pendingCompletion = null;
    };

    void (async () => {
      let wasFocused = await isGhosttyFocused();
      if (!window.isCurrent(token)) return;
      const editorTextAtStart = ctx.ui.getEditorText?.() ?? "";
      const deadline = now() + waitDuration;

      while (now() < deadline) {
        await sleep(pollInterval);
        if (!window.isCurrent(token)) return;
        if (!isStillWaiting()) {
          abandonCurrentCompletion();
          return;
        }
        const focusedNow = await isGhosttyFocused();
        if (!window.isCurrent(token)) return;
        // User was away but came back — they noticed, skip the bell.
        if (!wasFocused && focusedNow) {
          abandonCurrentCompletion();
          return;
        }
        wasFocused = focusedNow;
        const editorNow = ctx.ui.getEditorText?.() ?? "";
        if (editorNow !== editorTextAtStart) {
          abandonCurrentCompletion();
          return;
        }
      }

      if (!window.isCurrent(token)) return;
      if (!isStillWaiting()) {
        abandonCurrentCompletion();
        return;
      }
      if (kind === "completion") pendingCompletion = null;
      playNotification(kind);
    })();
  }

  function schedulePermissionPromptNotification(
    promptId: string,
    ctx: ExtensionContext,
  ) {
    scheduleDelayedNotification("permission", ctx, () =>
      isWaitingForPermissionPrompt(ctx, promptId));
  }

  function scheduleNextPermissionPromptNotification() {
    const nextPrompt = activePermissionPrompts.entries().next();
    if (nextPrompt.done) return;

    const [promptId, ctx] = nextPrompt.value;
    schedulePermissionPromptNotification(promptId, ctx);
  }

  function scheduleCompletion(epoch: number, ctx: ExtensionContext) {
    if (pendingCompletion?.epoch !== epoch || monitor.isBusy()) return;
    scheduleDelayedNotification("completion", ctx, () =>
      pendingCompletion?.epoch === epoch && isWaitingForTurnComplete(ctx));
  }

  async function scheduleCompletionAfterSettle(
    epoch: number,
    ctx: ExtensionContext,
  ) {
    await sleep(settleDelay);
    scheduleCompletion(epoch, ctx);
  }

  const unsubscribeActivity = monitor.onChange((busy) => {
    if (busy) {
      completionWindow.cancel();
      return;
    }
    const completion = pendingCompletion;
    if (completion) {
      void scheduleCompletionAfterSettle(completion.epoch, completion.ctx);
    }
  });

  const unsubscribePermissionPromptStart = pi.events.on(
    PERMISSION_PROMPT_NOTIFICATION_START_EVENT,
    (data) => {
      const event = data as PermissionPromptNotificationStartEvent;
      if (!event.promptId || !event.ctx?.hasUI) return;

      activePermissionPrompts.set(event.promptId, event.ctx);
      completionWindow.cancel();
      schedulePermissionPromptNotification(event.promptId, event.ctx);
    },
  );

  const unsubscribePermissionPromptEnd = pi.events.on(
    PERMISSION_PROMPT_NOTIFICATION_END_EVENT,
    (data) => {
      const event = data as PermissionPromptNotificationEndEvent;
      if (!event.promptId) return;

      activePermissionPrompts.delete(event.promptId);
      permissionWindow.cancel();
      scheduleNextPermissionPromptNotification();
    },
  );

  pi.on("session_start", async (_event, ctx) => {
    monitor.bindSession(ctx);
  });

  pi.on("agent_start", async () => {
    pendingCompletion = null;
    completionWindow.cancel();
    permissionWindow.cancel();
  });

  pi.on("turn_start", async () => {
    completionWindow.cancel();
    permissionWindow.cancel();
  });

  pi.on("agent_end", async (_event, ctx) => {
    const epoch = ++completionEpoch;
    pendingCompletion = { epoch, ctx };
    await scheduleCompletionAfterSettle(epoch, ctx);
  });

  pi.on("session_shutdown", async () => {
    unsubscribePermissionPromptStart();
    unsubscribePermissionPromptEnd();
    unsubscribeActivity();
    activePermissionPrompts.clear();
    pendingCompletion = null;
    completionWindow.cancel();
    permissionWindow.cancel();
    dispose();
  });
}

export default registerNotifySound;
