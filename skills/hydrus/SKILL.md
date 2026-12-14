---
name: hydrus
disable-model-invocation: true
description: Work with Taylor's Hydrus Network client through the Hydrus Client API. Use this skill whenever the user asks about Hydrus, hydrus network, Client API access, open Hydrus pages, file searches, metadata summaries, importing files or URLs, adding/removing tags, bulk tag cleanup, duplicate/page workflows, notes, ratings, local paths, or scripts that manipulate Hydrus collections, even if they only mention a page name or tag.
---

# Hydrus Client API Workflow

Use this skill to inspect and manipulate Taylor's Hydrus Network client through its official Client API.

Official docs to consult when uncertain:

- Client API setup: `https://hydrusnetwork.github.io/hydrus/client_api.html`
- Developer API reference: `https://hydrusnetwork.github.io/hydrus/developer_api.html`

## Local connection

Local endpoint example; replace the loopback address with the configured host for remote clients:

```text
http://127.0.0.1:45869
```

The Hydrus Client API is only active while the Hydrus client is open. If requests time out, say Hydrus is not reachable and ask the user to open/check the client.

Probe safely:

```bash
curl -i --max-time 5 http://127.0.0.1:45869/ | sed -n '1,20p'
```

A reachable API returns `HTTP/1.1 200 OK` and a `Server: client api/...` header.

## Access keys and secret handling

Hydrus access keys are credentials. Never print them, echo them, paste them into the chat, commit them, or store them in tracked files.

Preferred credential sources, in order:

1. `HYDRUS_CLIENT_API_KEY` environment variable, if present.
2. A temporary key file created in the session, such as `/tmp/hydrus_ariadne_access.json`.
3. A new Client API permission request.

To request a new key, ask the user to open Hydrus:

```text
Services → Review Services → Client API → Add from API request
```

Then request the narrow permissions needed:

```bash
curl -sS 'http://127.0.0.1:45869/request_new_permissions?name=Ariadne&basic_permissions=%5B3%2C4%5D'
```

Only request `permits_everything=true` if the user explicitly wants broad automation.

Permission IDs:

| ID | Permission |
|---:|---|
| 0 | Import and Edit URLs |
| 1 | Import and Delete Files |
| 2 | Edit File Tags |
| 3 | Search for and Fetch Files |
| 4 | Manage Pages |
| 5 | Manage Cookies and Headers |
| 6 | Manage Database |
| 7 | Edit File Notes |
| 8 | Edit File Relationships |
| 9 | Edit File Ratings |
| 10 | Manage Popups |
| 11 | Edit File Times |
| 12 | Commit Pending |
| 13 | See Local Paths |

Verify what the key can do before assuming:

```python
GET /verify_access_key
```

Hydrus error meanings:

| Status | Meaning |
|---:|---|
| 401 | No access/session key supplied |
| 403 | Key missing permission, not approved, or not valid |
| 409 | Permission-registration dialog is not open |

## Request conventions

- Send the key as a header: `Hydrus-Client-API-Access-Key: <key>`.
- Hydrus GET parameters that are lists or objects must be JSON-encoded, then URL-encoded.
- Use POST with `Content-Type: application/json` for writes.
- Prefer Python for non-trivial calls so keys do not appear in process listings or shell history.
- Hydrus searches are not paginated; large searches can return many IDs. Fetch metadata in batches, usually 256 files at a time.

Minimal Python client pattern:

```python
import json, os, urllib.parse, urllib.request

API_URL = "http://127.0.0.1:45869"
ACCESS_KEY = os.environ.get("HYDRUS_CLIENT_API_KEY") or json.load(open("/tmp/hydrus_ariadne_access.json"))["access_key"]
HEADERS = {"Hydrus-Client-API-Access-Key": ACCESS_KEY}

def hydrus_get(path, params=None):
    url = API_URL + path
    if params:
        encoded = urllib.parse.urlencode({k: json.dumps(v) if isinstance(v, (list, dict, bool)) else str(v) for k, v in params.items()})
        url += "?" + encoded
    request = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)

def hydrus_post(path, body):
    request = urllib.request.Request(
        API_URL + path,
        data=json.dumps(body).encode(),
        headers={**HEADERS, "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        response.read()
```

## Safety policy

Hydrus operations often affect thousands of files. Use dry runs first for bulk writes.

Ask for explicit confirmation before:

- Deleting files, undeleting files, clearing deletion records, or migrating files.
- Removing/deleting tags, petitioning repository tags, or rescinding pending/petitioned content.
- Committing pending repository content.
- Writing to tag repositories instead of a local tag service.
- Fetching or displaying actual image/video content when metadata is enough.

For bulk additions to a local tag service, it is acceptable to proceed after a clear user request, but still print a sample dry run when practical.

Hydrus tag additions are idempotent. Adding an existing tag again is safe.

## Services and domains

Hydrus stores files, tags, notes, ratings, and repositories in separate services. Get service keys before writes:

```python
services = hydrus_get("/get_services")
```

Known service names seen in this client include:

| Service | Type | Typical use |
|---|---|---|
| `my tags` | local tag domain | Preferred local metadata writes |
| `downloader tags` | local tag domain | Importer/downloader tags |
| `public tag repository` | tag repository | Repository tags; do not write/petition without explicit approval |
| `vtttr` | tag repository | Repository tags; do not write/petition without explicit approval |
| `my files` | local file domain | Local files |
| `hydrus local file storage` | virtual local file domain | All local files |
| `combined local file domains` | virtual local media domain | Default local media search |
| `all known files` | virtual combined file domain | Includes non-local/deleted/known records |
| `all known tags` | virtual combined tag domain | Combined tag view; do not write to virtual services |
| `favourites` | rating service | Like/dislike ratings |
| `trash` | local trash domain | Trashed files |

When writing tags, use a concrete tag service key such as `my tags`, not `all known tags`.

## Pages and current UI

Use this when the user asks what is open, what page is selected, or wants to operate on selected thumbnails.

Endpoints:

- `GET /manage_pages/get_pages` — page tree, names, page keys, selected state.
- `GET /manage_pages/get_page_info?page_key=<key>&simple=false` — page metadata, file hashes, selected hashes.

Page types:

| Type | Meaning |
|---:|---|
| 1 | Gallery downloader |
| 2 | Simple downloader |
| 3 | Hard drive import |
| 5 | Petitions |
| 6 | File search |
| 7 | URL downloader |
| 8 | Duplicates |
| 9 | Thread watcher |
| 10 | Page of pages |

Page states:

| State | Meaning |
|---:|---|
| 0 | Ready |
| 1 | Initialising |
| 2 | Searching/loading |
| 3 | Search cancelled |

Selected pages propagate down nested page-of-pages. The deepest selected media page is usually what the user is looking at.

When operating on a selected file, require exactly one selected hash unless the user explicitly wants a multi-selection operation.

## Searching files

Endpoint:

```text
GET /get_files/search_files
```

Common parameters:

- `tags`: list of tags/predicates, e.g. `['creator:example', 'system:limit=100']`
- `return_hashes`: `true`
- `return_file_ids`: `false` when hashes are enough
- file domain options such as `file_service_key` when needed
- `tag_service_key` when searching a particular tag service

Useful predicates include:

- `system:everything`
- `system:inbox`
- `system:archive`
- `system:has tags` / `system:no tags` / `system:untagged`
- `system:has exif`, `system:has icc profile`, `system:has audio`
- `system:filetype = image/jpg, image/png`
- `system:width > 1000`, `system:height = 600`
- `system:filesize > 10 megabytes`
- `system:limit = 100`

Hydrus supports wildcard tag searches like `person:*` and negated tags like `-green eyes`.

## File metadata

Endpoint:

```text
GET /get_files/file_metadata
```

Use `hashes=[...]` or `file_ids=[...]`. Fetch in batches of 256.

Important fields:

- `file_id`, `hash`
- `size`, `mime`, `filetype_human`, `ext`
- `width`, `height`, `duration`, `num_frames`, `has_audio`
- `is_inbox`, `is_local`, `is_trashed`, `is_deleted`
- `known_urls`
- `ratings`
- `tags`
- `file_services`
- `file_viewing_statistics`

Tag data is under `tags[service_key].storage_tags` and `tags[service_key].display_tags`, keyed by content status. Display tags include sibling/parent display logic; storage tags reflect stored mappings.

Content statuses:

| Status | Meaning |
|---:|---|
| 0 | Current |
| 1 | Pending |
| 2 | Deleted |
| 3 | Petitioned |

For reporting to the user, prefer display tags. For writing or comparing exact stored mappings, inspect storage tags.

## Tags

Search/autocomplete tags:

```text
GET /add_tags/search_tags?search=<text>&tag_display_type=display
```

Add tags:

```text
POST /add_tags/add_tags
```

Simple local add body:

```json
{
  "hashes": ["..."],
  "service_keys_to_tags": {
    "<my-tags-service-key>": ["person:example", "series:example"]
  }
}
```

Advanced body with explicit actions:

```json
{
  "hashes": ["..."],
  "service_keys_to_actions_to_tags": {
    "<service-key>": {
      "0": ["tag to add"],
      "1": ["local tag to delete"],
      "2": ["repository tag to pend"],
      "4": [["repository tag to petition", "reason"]]
    }
  },
  "override_previously_deleted_mappings": true,
  "create_new_deleted_mappings": false
}
```

Action IDs:

| ID | Action |
|---:|---|
| 0 | Add to local tag domain |
| 1 | Delete from local tag domain |
| 2 | Pend to tag repository |
| 3 | Rescind pending repository tag |
| 4 | Petition repository tag |
| 5 | Rescind repository petition |

Prefer `service_keys_to_tags` for simple additions. Use `service_keys_to_actions_to_tags` only when deleting, pending, petitioning, or rescinding.

## Imports and URLs

File import:

```text
POST /add_files/add_file
```

URL import:

```text
POST /add_urls/add_url
```

URL association:

```text
POST /add_urls/associate_url
```

Use page keys from `/manage_pages/get_pages` when targeting a specific downloader page. Page keys are session-specific and change after client restart/session reload.

When adding URLs, tags can be supplied through `service_keys_to_additional_tags`, but this requires Add Tags permission.

## Notes, ratings, relationships, popups

Use these only when the user explicitly asks:

- Notes: `POST /add_notes/set_notes`, `POST /add_notes/delete_notes`
- Ratings: rating endpoints in the developer API; get rating services from `/get_services`
- Relationships/duplicates: `/manage_file_relationships/...`
- Popups: `/manage_popups/get_popups`

For duplicates, avoid making relationship decisions automatically unless the user gives specific criteria.

## Local paths and media fetches

With permission 13, metadata may include local path information or path endpoints may be available. Treat local paths as sensitive. Do not print large path dumps unless requested.

Avoid fetching raw media or thumbnails for explicit/large collections unless the user asks to inspect visuals. Prefer metadata summaries and Hydrus page selections.

## Bulk scripting pattern

For scripts that change many files:

1. Search hashes by tag/predicate.
2. Fetch metadata in batches of 256.
3. Derive a write plan in memory.
4. Print counts and a sample dry run.
5. Require `--apply` or explicit confirmation for writes.
6. Group identical tag additions and write in batches.
7. Verify a small sample after writing.

Place temporary one-off scripts in `/tmp`. Put durable helpers in the appropriate dotfiles location only if the user asks.

## Reporting style

For Hydrus reports, use concise tables:

- file count, file types, total size
- local/inbox/trashed/deleted counts
- top tags/namespaces
- common resolutions/durations
- selected page/path
- sample planned changes for bulk edits

Do not dump thousands of hashes. Show a few sample IDs/hashes only when useful.
