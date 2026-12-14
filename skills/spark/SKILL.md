---
name: spark
description: >-
  Search and read email, threads, attachments, and shared inboxes through Spark.
  Use for explicit email requests or when a question has a concrete communication
  basis: something sent, promised, approved, scheduled, or discussed with a person
  or organization. Taylor need not say email. Do not search mail merely because a
  task mentions a project, person, status, or next steps; use the indicated source.
metadata:
  version: 1.2.2
  requires:
    bins:
      - spark
---

# Using Spark for Email

`spark` is a local CLI for Spark Desktop. In this skill, use it only for read-only email and shared-inbox context: finding messages, reading threads, checking email metadata, and inspecting attachments.

## Running spark

```bash
spark <command> [options]
```

`spark` talks to the running Spark Desktop app over local IPC. Run it on the user's Mac in the live desktop session. If Spark Desktop is not running, ask the user to launch it.

## When to use this skill

Taylor does not need to say “email.” Search when the question or existing context gives a concrete reason to expect relevant communications, such as a client's requested revision, a vendor's quote, an approval, a delivery update, an attachment someone sent, or an unanswered commitment. That reason can be inferred from the situation; don't require permission to search each time or narrate a justification for every lookup.

A project/person name or “what's the status?” alone does not establish email as the source. Use current code, live systems, supplied files, or this conversation when those answer the question. When another communication channel is specified, use it rather than treating all messages as email. If provenance matters and remains ambiguous, ask or state the limited inference.

Start with a targeted search using known names, topics, and dates. Read the relevant threads before reporting decisions or commitments; distinguish proposals from agreements and later revisions. A search miss does not prove no communication occurred. Keep this workflow read-only; finding a message does not authorize replying, forwarding, or changing mail state.

## Commands

| Command | Description |
|---------|-------------|
| `accounts` | List configured mail accounts, teams, and shared inboxes |
| `folders` | List folders/labels with message counts |
| `emails` | List emails with filters and pagination |
| `search` | Search emails by topic or by filters across folders |
| `thread` | Read a full email thread: headers, bodies, attachments |
| `attachment` | Read a single email attachment by its ID |
| `team` | Show team/shared-inbox info and assigned email summaries |

### accounts

List configured mail accounts, teams, and shared inboxes.

```bash
spark accounts
```

Run this first when you need to discover account, team, or shared-inbox names.

### folders

List folders with message counts. Output includes folder identifiers in parentheses; use these as arguments to `emails` and `search --in`.

```bash
spark folders                        # all accounts
spark folders user@example.com       # single account
```

### emails

List emails with metadata: ID, From, Date, Subject, and Flags. Use this for browsing a mailbox or filtered list when bodies are not needed yet.

```bash
spark emails                                                   # Unified Inbox
spark emails user@example.com:Archive                          # specific folder
spark emails "My Team"                                         # all shared threads in a team
spark emails --filter "from:alice@co.com is:unread"             # filtered
spark emails --filter "newer_than:7d has:attachment"            # recent with attachments
spark emails --page 2 --page-size 20                           # pagination
spark emails --order ascending                                 # oldest first
spark emails --new-senders                                     # new sender emails
```

**Folder identifier formats** (run `folders` to see available ones):

| Format | Example | Meaning |
|--------|---------|---------|
| Bare name | `Inbox`, `Archive` | Unified folder across accounts |
| `email` | `user@example.com` | Account inbox shorthand |
| `email:Folder` | `user@example.com:Archive` | Specific account folder |
| `"Team Name"` | `"My Team"` | All shared threads in a team |
| `shared@email:Folder` | `shared@co.com:Inbox` | Shared inbox folder |

**Filter operators** (combine in a single `--filter` string):

| Operator | Example |
|----------|---------|
| `from:<addr>` | `from:alice@co.com` |
| `to:<addr>` | `to:bob@co.com` |
| `cc:<addr>` | `cc:team@co.com` |
| `subject:<text>` | `subject:"quarterly report"` |
| `before:yyyy/MM/dd` | `before:2026/03/01` |
| `after:yyyy/MM/dd` | `after:2026/01/01` |
| `newer_than:Xd` | `newer_than:7d` (also `w`, `m`, `y`) |
| `older_than:Xd` | `older_than:30d` |
| `has:attachment` | also `document`, `spreadsheet`, `presentation`, `reminder` |
| `is:unread` | also `read`, `starred`, `pinned`, `unreplied` |
| `is:shared` | emails shared to any team |
| `is:shared_inbox_open` | open shared-inbox items |
| `is:shared_inbox_done` | completed/closed shared-inbox items |
| `category:personal` | also `priority`, `notification`, `newsletter`, `invitation`, `invitation_response` |
| `assigned_to:me` | emails assigned to current user |
| `assigned_to:<email>` | emails assigned to a teammate |
| `assigned_to:unassigned` | shared-inbox items with no assignee |
| `assigned_to:other` | emails assigned to someone else |
| `assigned_by:me` | emails delegated by current user |
| `filename:<name>` | `filename:report.pdf` |

### search

Two modes:

- **With a topic:** Search by keyword/semantic relevance, returning up to 20 emails with full bodies.
- **Without a topic:** List every email matching `--filter` / `--in` across folders and accounts. Use this for metadata filters across all folders.

```bash
spark search "quarterly report"
spark search "API integration" --filter "from:alice@co.com"
spark search "budget" --in user@example.com:Archive
spark search "project update" --filter "newer_than:14d"

# Keywordless list mode: filter across every folder
spark search --filter "from:alice@co.com"
spark search --filter "is:unread newer_than:7d" --page 2
spark search --filter "is:unreplied newer_than:30d"
```

| Parameter | Required | Description |
|-----------|----------|-------------|
| `<about>` | No | Search topic. Omit for filter/list mode. |
| `--filter` | No | Gmail-style filter, same operators as `emails` |
| `--in` | No | Scope: account, team, folder, or shared inbox. All folders if omitted. |
| `--page` | No | Page number, 1-based. List mode only. |
| `--page-size` | No | Emails per page. List mode only. |
| `--order` | No | `ascending` or `descending`. List mode only. |

Use `search` with a topic when the user asks about content or status. Use keywordless `search --filter ...` when the user asks for every email matching metadata, especially sender, unread, unreplied, or attachment filters across all folders.

### thread

Read every message in a thread, including headers, bodies, and attachment info.

```bash
spark thread 1114
spark thread --download-attachments 1114
spark thread "https://sparkmailapp.com/dpl/bl?token=ABC..."
```

The argument can be a numeric message ID from `emails`/`search` output or a Spark deep link. Use `thread` when you need the complete conversation, exact wording, chronology, or attachment IDs.

### attachment

Read a single email attachment by its ID from the `thread` attachment table. The file is auto-downloaded if it is not cached locally yet.

```bash
spark attachment 42
spark attachment 42 --stream > report.pdf
```

| Parameter | Required | Description |
|-----------|----------|-------------|
| `<id>` | Yes | Attachment ID from the `thread` attachment table |
| `--stream` | No | Write raw file bytes to stdout instead of metadata text |

Use `thread` first to find attachment IDs.

### team

Show team/shared-inbox info, assignment summaries, and assigned email lists.

```bash
spark team
spark team "Steel Blue Designs"
```

Use this only when the user asks about shared-inbox/team email status or assignment workload.

## Smart Categories

Spark classifies incoming email into categories. Use `category:` with `emails` and `search` to focus inbox review.

| Category | Filter | Typical Content |
|----------|--------|-----------------|
| Priority | `category:priority` | Auto-prioritized or manually marked priority email |
| People | `category:personal` | Direct person-to-person email |
| Notifications | `category:notification` | Service notifications, alerts, receipts |
| Newsletters | `category:newsletter` | Subscriptions, digests, marketing |
| Invites | `category:invitation` | Invitation emails |
| Invite Responses | `category:invitation_response` | RSVP/response emails |

```bash
spark emails Inbox --filter "category:priority is:unread"
spark emails Inbox --filter "category:personal is:unread"
spark emails Inbox --filter "category:notification newer_than:7d"
spark emails Inbox --filter "category:newsletter newer_than:7d"
```

## Workflows

**Answer a communication-backed question about a project, client, vendor, person, or topic:**
1. `spark search "project/client/person/topic"` to find relevant emails with bodies.
2. If results span multiple threads, identify the key thread IDs.
3. `spark thread <ID>` for the most relevant thread(s).
4. Summarize status, decisions, blockers, files sent, and next steps.

**Find what someone said or sent:**
1. `spark search --filter "from:sender@example.com"` for all matching mail across folders.
2. Add `newer_than:30d`, `subject:keyword`, or a topic search if too broad.
3. Use `spark thread <ID>` for full context.

**Review open loops:**
1. `spark search --filter "is:unreplied newer_than:30d"`.
2. Narrow with `from:`, `to:`, `subject:`, project name, or client name.
3. Read relevant threads and summarize pending asks or unanswered messages.

**Inspect files sent by email:**
1. `spark search "topic" --filter "has:attachment"` or `spark emails --filter "has:attachment newer_than:30d"`.
2. `spark thread <ID>` to see attachment IDs and context.
3. `spark attachment <attachment-id>` when the attachment itself matters.

**Review shared-inbox status:**
1. `spark emails --filter "is:shared_inbox_open"` for open items.
2. `spark emails --filter "is:shared_inbox_done"` for completed items.
3. `spark emails shared@co.com:Inbox --filter "assigned_to:unassigned"` for unassigned items.

## Keeping this skill up to date

This local skill is intentionally narrowed to read-only email/shared-inbox work. If Spark CLI changes and this file needs to be refreshed, regenerate from `spark skill`, then re-apply this email-only scope before using it again.

Check for an update only when:

- The user asks about a Spark email feature, command, or flag not documented here.
- A documented `spark` command fails with an unexpected unknown-command or unknown-option error.
- The user explicitly says Spark was upgraded or this skill is out of date.

```bash
spark --version
spark skill
```

Do not refresh this file before every command; this skill is the local source of truth unless one of those signals appears.

## Tips

- Quote multi-word arguments: `spark search "project update"`.
- Combine filters in one string: `--filter "from:alice@co.com is:unread newer_than:7d"`.
- Use `search` for content/status questions because it returns bodies.
- Use `emails` for browsing/filtering by metadata.
- Use keywordless `search --filter ...` when sender/filter matching must cover every folder.
- Use `thread` when you need the complete conversation, not just search snippets.
- Do not paste large raw email bodies into the final answer unless the user asks for exact text.
