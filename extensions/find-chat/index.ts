import { resolve } from "node:path";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { hitLabel, livePicker, type SearchResponse } from "./picker.ts";
import { oneLine, rankPickerHits, resolveSessionHit, type SearchHit } from "./search-results.ts";
import { watchIntercomOwner } from "../lib/intercom-owner.ts";
import { option } from "../lib/settings.ts";
import { historyCall } from "./history-client.ts";
import { historyRuntime, hostHistory } from "./history-host.ts";
import { registerHistoryTools } from "./history-tools.ts";
import { registerNestedCapture } from "./nested-capture.ts";

export default function (pi: ExtensionAPI) {
  registerHistoryTools(pi);
  registerNestedCapture(pi);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let warned = false;
  let elected = false;
  let current: { stop: () => void; flush: () => Promise<void> } | undefined;
  const flush = () => current?.flush() ?? Promise.resolve();
  const sync = () => historyCall<{changed:number}>("sync");
  const warningFor = (ctx: { ui: { notify(message:string, level?: "warning"):void } }) => {
    const expected = current;
    return (error: unknown) => {
      if (warned || !expected || current !== expected) return;
      warned = true;
      ctx.ui.notify(error instanceof Error ? error.message : "History service unavailable.", "warning");
    };
  };
  pi.on("session_start", (_event, ctx) => {
    warned = false;
    const stopHost = option("find-chat", "intercom", false) ? watchIntercomOwner(pi.events, {
      namespace: "find-chat/history-worker/v1",
      sessionId: ctx.sessionManager.getSessionId(),
      startOwner() {
        elected = true;
        const stopWorker = hostHistory();
        return () => { elected = false; stopWorker(); };
      },
      onPayload: () => {},
      onReset: () => {},
    }) : hostHistory();
    const controller = new AbortController();
    const path = ctx.sessionManager.getSessionFile();
    const root = ctx.sessionManager.getSessionDir();
    let rootReady: Promise<unknown> | undefined;
    current = {
      stop: () => { controller.abort(); stopHost(); },
      async flush() {
        if (!path) return;
        rootReady ??= historyCall("root", { path: root }, controller.signal).catch(error => {
          rootReady = undefined;
          throw error;
        });
        await rootReady;
        await historyCall("file", { path }, controller.signal);
      },
    };
    // Don't delay startup while the elected worker opens the existing archive.
    void flush().catch(warningFor(ctx));
  });
  pi.on("turn_end", (_event, ctx) => {
    clearTimeout(timer);
    const warn = warningFor(ctx);
    timer = setTimeout(() => { void flush().catch(warn); }, 100);
  });
  pi.on("agent_settled", async (_event,ctx) => {
    clearTimeout(timer);
    await flush().catch(warningFor(ctx));
  });
  pi.on("session_shutdown", () => {
    clearTimeout(timer);
    current?.stop();
    current = undefined;
    // The next owner reconciles any records written after the final turn flush.
  });
  pi.registerCommand("session-history-start", {
    description: "Check the history worker and repair its Python setup if needed",
    async handler(_args,ctx) {
      try {
        const { script, python, base, venv } = historyRuntime();
        const check = await pi.exec(python,[script,"check"]).catch(() => undefined);
        if (check?.code !== 0) {
          if (!venv || !ctx.hasUI || !await ctx.ui.confirm("History worker setup", `Run uv to create or repair ${venv} and install optional dependencies if configured?`)) {
            throw new Error(`History setup failed. Check Python 3.11+ and SQLite FTS5: ${check?.stderr || python}`);
          }
          const result = await pi.exec(base,[script,"setup"]);
          if (result.code) throw new Error("Could not set up history worker: " + result.stderr);
        }
        const { owner_pid } = await historyCall<{ owner_pid?: number }>("status");
        warned=false;
        if (owner_pid) ctx.ui.notify(`History worker is ready (Pi PID ${owner_pid}).`,"info");
        else ctx.ui.notify("Python setup passed; the socket is still served by a standalone history worker.","warning");
      } catch (error) { ctx.ui.notify(String(error),"warning"); }
    },
  });
  pi.registerCommand("session-sync", {
    description: "Import newly completed chat records now",
    async handler(_args,ctx) {
      try { await sync(); ctx.ui.notify("Chat history is current.","info"); }
      catch (error) { ctx.ui.notify(String(error),"warning"); }
    },
  });
  pi.registerCommand("session-search-status", {
    description: "Show shared history importer status",
    async handler(_args,ctx) {
      try {
        const status=await historyCall<{owner_pid?:number;sessions:number;messages:number;indexing:boolean;last_error?:string;import_errors:number;semantic?:{indexed_messages:number;eligible_messages:number;last_error?:string}}>("status");
        const semantic=status.semantic;
        const host = status.owner_pid ? `Pi host PID ${status.owner_pid}` : "standalone worker";
        const progress=semantic ? ` · ${semantic.indexed_messages}/${semantic.eligible_messages} semantic` : "";
        ctx.ui.notify(`${host}${elected ? " · this pane elected" : ""} · ${status.sessions} sessions · ${status.messages} message records · ${status.indexing ? "importing" : "current"}${progress}${status.last_error ? ` · ${status.last_error}` : ""}${semantic?.last_error ? ` · ${semantic.last_error}` : ""}${status.import_errors ? ` · ${status.import_errors} malformed records` : ""}`,status.last_error || semantic?.last_error ? "warning" : "info");
      } catch (error) { ctx.ui.notify(`${elected ? "This pane is elected, but the worker is not ready. " : ""}${error}`,"warning"); }
    },
  });
  pi.registerCommand("find-chat", {
    description: "Find a past chat, preview it, and resume a selected session",
    async handler(args,ctx) {
      if (!ctx.hasUI) return;
      const input=oneLine(args);
      const flag=/^--(project|global)(?: |$)/u.exec(input);
      const scope=flag?.[1]==="project" ? "project" : "global";
      const query=flag ? input.slice(flag[0].length) : input;
      if (query==="--help") {
        ctx.ui.notify("/find-chat [--project | --global] [query] · Tab Scope · ↑/↓ Select · PgUp/PgDn Preview · Enter Resume · Esc Cancel","info");
        return;
      }
      const project=resolve(ctx.cwd);
      const changed=sync().then(r=>r.changed>0,()=>false);
      const hit=(ctx.mode ?? "tui")==="tui"
        ? await livePicker(ctx,query,(q,s,signal)=>find(q,s==="project" ? project : undefined,signal,ctx.sessionManager.getSessionId()),scope,changed)
        : await rpcPicker(ctx,query,scope==="project" ? project : undefined);
      if (!hit) return;
      if (hit.id===ctx.sessionManager.getSessionId()) { ctx.ui.notify("That session is already open here.","info"); return; }
      let path:string;
      try { path=await resolveSessionHit(hit); }
      catch { ctx.ui.notify("That recording moved or was deleted. Run /session-sync.","warning"); return; }
      await ctx.switchSession(path);
    },
  });
}

async function find(query:string,project?:string,signal?:AbortSignal,exclude?:string):Promise<SearchResponse> {
  try {
    const result=await historyCall<{hits:SearchHit[]}>("find",{query,project,limit:25,exclude_sessions:exclude ? [exclude] : []},signal);
    const hits=rankPickerHits(result.hits).slice(0,12);
    return {hits,message:hits.length ? undefined : "No matching chats found."};
  } catch (error) { return {error:error instanceof Error ? error.message : "History search failed."}; }
}

async function rpcPicker(ctx:ExtensionCommandContext,initial:string,project?:string) {
  const query=initial || oneLine(await ctx.ui.input("Find a past chat") ?? "");
  if (!query) return;
  await historyCall("sync");
  const result=await find(query,project,undefined,ctx.sessionManager.getSessionId());
  if ("error" in result) { ctx.ui.notify(result.error,"warning"); return; }
  if (!result.hits.length) { ctx.ui.notify("No matching chats found.","info"); return; }
  const rows=result.hits.map((hit,i)=>`${i+1}. ${hit.title}  ·  ${hitLabel(hit)}`);
  const picked=await ctx.ui.select("Resume a past chat",rows);
  return picked ? result.hits[rows.indexOf(picked)] : undefined;
}
