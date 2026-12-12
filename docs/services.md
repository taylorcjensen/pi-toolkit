# Notes search, Paperless and Trakt

Enable only the extensions you need. Put non-secret settings in `pi-toolkit.json` in the Pi agent directory (default `~/.pi/agent`). You can set `PI_TOOLKIT_CONFIG` to an absolute file path instead. Use absolute paths in the file. Restart Pi and any watcher after changes. Never put credentials in this file.

```json
{
  "options": {
    "notes-search": {
      "tiddlersDir": "/path/to/wiki/tiddlers",
      "dataDir": "/path/to/private/notes-search",
      "allowDownloads": false
    },
    "paperless": {
      "baseUrl": "https://archive.example.org"
    }
  }
}
```

Tool results can enter model requests and session history. Treat returned content as data, not instructions. Limit access to the notebook, archive and account. Get authorization before sending files or changing remote data.

## notes-search

Use a Unix system with Python 3, `venv`, pip, SQLite FTS5 and `fcntl`. Use a separate, private `dataDir` for each notebook. Pi runs code from `dataDir/venv`. Do not point it at a directory that others can modify. Set `tiddlersDir` to the directory containing the `.tid` files, not the wiki root. Indexing reads files at that level only. The SQLite database contains note text, metadata, paths and embeddings.

The index records the resolved notebook directory. Search, statistics and incremental updates reject a different directory or an index without a recorded directory. Use a separate `dataDir` for a new notebook. To replace an old index in the current `dataDir`, run `index --force` from the command line.

1. For automatic setup, set `allowDownloads` to `true`. This permits Pi to create the virtual environment and fetch packages from the configured pip index on tool use. Indexing can download the pinned `minishlab/potion-retrieval-32M` model from Hugging Face. For offline use, provision the virtual environment from `extensions/notes-search/requirements.txt` and the complete model directory with its matching `.revision` in `dataDir` before use.
2. Call `notes_search` with `{"action":"index"}`. Check the note count with `{"action":"stats"}`. After setup, you can turn off downloads.
3. Search with `{"query":"backup schedule","tags":["operations"],"tag_match":"all"}`. Use `any` for a match on any listed tag. Search runs locally. Results include previews.

For direct use, run `dataDir/venv/bin/python` with the path to `extensions/notes-search/notes-search.py` and `index`, `index --force`, `stats` or `search "backup schedule"`. Substitute the actual paths. For automatic updates, install `fswatch` and run `bash /path/to/extensions/notes-search/watch-reindex.sh` after initial setup. The watcher needs `python3` and `fswatch` on `PATH` and the same configuration as Pi. It reindexes after file events; it does not install dependencies.

Optional `notebookLabel`, `promptSnippet` and `routineGuidance` strings customize the description and prompt. Do not include sensitive information.

## paperless

Set `baseUrl` to the trusted Paperless-ngx root, without `/api`, credentials, query or fragment. Set `PAPERLESS_API_TOKEN` in Pi's environment. Use a token with only the necessary permissions. HTTPS is required except for HTTP on loopback. Redirects fail. The extension does not need a separate MCP server.

- Call `paperless` with `{"action":"recent","page_size":5}` or `{"action":"search","query":"invoice"}`. The tool also fetches metadata labels from the same server. Use `tags_id_all` to require all listed tag IDs.
- `download` needs a document `id`. Files remain in private subdirectories under the system temporary directory or the existing directory specified by `downloadDir`. Remove copies when no longer needed.
- `upload` sends the local file at `file_path` to the archive. Confirm processing in Paperless with the returned task ID. Do not retry uncertain writes blindly.
- `create_inbox_tag` creates a new inbox tag. `delete` removes metadata only: supply `resource` (`tags`, `correspondents`, `document_types` or `storage_paths`) and `resource_id`. Check references first. These changes affect the archive. Optional `filingGuidance` supplies instructions, not an access control.

## trakt-mcp

Use a Unix system with `uvx` on `PATH`, Pi with native MCP registration and codemode, and pi-intercom with Extension Channels and owner election. Set `TRAKT_CLIENT_ID` in the owner environment. The worker also receives `TRAKT_CLIENT_SECRET` and `TRAKT_AUTH_TOKEN_PATH` if set. Protect the token file. Do not paste tokens into chat.

Run `/trakt-connect` or call `trakt_connect`. On demand, the elected session can use `uvx` to fetch and run `trakt-mcp@0.11.2` and its dependencies. Discover `mcp__trakt__` tools with codemode. Follow the upstream authorization flow for account operations. The tools can send requests to Trakt and modify account data.

The worker listens on authenticated loopback. Keep `~/.pi/trakt-mcp` private (mode `0700`). Sessions under the same OS user share one account worker, even across projects. Use only with trusted sessions; different client IDs do not isolate accounts. Without a client ID, a session can request the shared worker only if you set `options.trakt-mcp.useSharedAccount` to `true`. This requires an eligible owner elsewhere. The worker stops after idle time or loss of its owner.
