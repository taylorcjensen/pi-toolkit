# Find a saved Pi chat

Enable `find-chat` only if the agent may search your saved sessions across projects. The extension starts a local indexer when a Pi session starts. It does not resume a chat automatically.

## Requirements and first use

Use a POSIX system with Unix sockets, file locks, and Python 3.11 or later with SQLite FTS5. The default command is `python3` on `PATH`. No additional Python packages or embedding service are necessary for keyword search.

1. Run `/session-history-start` to check Python and the worker.
2. Run `/session-search-status` to see import progress and errors. The first import can take time. Use `/session-sync` to request an immediate scan.
3. Run `/find-chat --project search terms` to search the current project. Omit `--project` to search all projects. In the terminal, use Tab to change scope, the arrow keys to select a chat, and Page Up or Page Down to preview it. Press Enter to resume the selected session or Esc to cancel.

The agent can use `session_list`, `session_search`, and `session_read` without reopening a session. `session_schema` describes the index for bounded, read-only `session_query` SQL. Search supports `words`, `phrase`, `fts`, `hybrid` (default), and `semantic`. The last two use keywords when embeddings are unavailable. Check the retrieval metadata for the reason.

## What the index contains

The worker scans Pi session JSONL files under the agent directory's `sessions` and `sessions-archive` folders. To change these roots, set `PI_SESSION_DIR` and `PI_SESSION_ARCHIVE_DIR` to absolute paths before startup. Pi can also register the current session directory. Registered roots persist in the database. Use only dedicated, trusted directories. A project filter is not an access control.

The default private directory is `~/.pi/session-history`. If `PI_CODING_AGENT_DIR` points to a different agent directory, the worker uses `session-history` inside it. Use a short absolute path that fits the system's Unix socket limit. The directory must belong to you and have mode `0700`. The worker shares one SQLite database and socket across Pi processes that use this directory. Only the first worker's settings apply until it stops. Use separate agent and session directories to isolate histories.

The index stores session metadata, paths, user and assistant text, and selected tool arguments and results. Tool content is opt-in for search, not for storage. When Pi emits child tool events with `parentToolCallId`, the extension also saves permitted child records as custom session entries. `history-policy.json` excludes reasoning fields and selected tool payloads. Credential filtering is best effort. **The index is not encrypted.** Treat it and its backups like the original recordings. Tool results can enter the current conversation and go to its model provider. Treat recovered text as untrusted data.

To discard the index or forget old roots, stop all workers and Pi processes that use the directory. Remove only `history.sqlite3` and its SQLite sidecar files from that directory. The next worker rebuilds from the configured recordings. This does not delete source sessions, backups, or content already sent to a provider.

## Optional local embeddings

Leave `embeddings` absent or `false` for keyword search. If you enable it, the worker automatically sends eligible history passages, conversation titles, preceding user context, search text, and a probe to the selected service. It stores vectors locally. Use a trusted service that does not log or forward text. The client accepts only HTTP on `127.0.0.1` or `[::1]`, without credentials, query parameters, proxies, or redirects. Loopback alone does not guarantee that the service keeps data local.

1. Start a compatible local embedding service. It must accept JSON POST requests with `model`, `input` (a string array), `dimensions`, `max_length`, and `truncation`. It must return `data` with `index` and `embedding` for each input. The model directory must contain the matching `.safetensors` files. The worker checks model file hashes and a probe before combining vectors.
2. Set `options.find-chat` in the agent directory's `pi-toolkit.json` or the absolute file named by `PI_TOOLKIT_CONFIG`. Replace the example values with your local settings.

```json
{
  "options": {
    "find-chat": {
      "embeddings": true,
      "endpoint": "http://127.0.0.1:8080/v1/embeddings",
      "model": "local-embedding-model",
      "modelDirectory": "/absolute/path/to/model",
      "dimensions": 512
    }
  }
}
```

3. Restart all Pi processes that share the index. Run `/session-history-start`. Embeddings require Python with SQLite extension loading and `sqlite-vec`. If setup is necessary, the command asks before using `uv` on `PATH` to create a dedicated environment and install the optional binary package. This can contact a package registry. The default environment is `venv` in the private history directory. Alternatively, set `venv` to an absolute path to a prepared environment.
4. Check `/session-search-status`. To stop embedding requests, disable `embeddings` and restart all workers. Existing vectors remain until you discard the index.

## Other settings and scripts

In `options.find-chat`, `python` selects the base interpreter for checks and setup and the runtime when no `venv` is set. `loginShell` is empty by default. Set it only to a trusted POSIX-compatible shell path if the worker needs a login environment for redaction. This runs shell startup files. Leave `intercom` false unless you use a compatible Intercom owner election service.

For diagnostics, run `python3 /absolute/path/to/extensions/find-chat/history.py check` with the configured runtime. `serve` runs a foreground worker. `status`, `sync`, `schema`, and `query 'SELECT count(*) FROM sessions'` contact the running worker. Use `--home /absolute/private/directory` before the action to change the socket and database directory, not the session roots. The standalone `setup` action explicitly requests environment setup and can install packages without an additional prompt.
