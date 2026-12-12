---
name: plik
description: >-
  Upload files to a user-approved Plik server, make a temporary download link,
  or bundle files into one Plik share. Use when the user selects Plik or has
  designated it as the sharing service. Not for other destinations. Uploading
  does not authorize sending the link to someone else.
---

# Plik file sharing

Use the `plik` CLI on PATH with an existing protected configuration and `jq`. Before uploading, confirm that the CLI is configured for the approved HTTPS server and upload account. Obtain the expected share-page origin independently from the user or trusted deployment guidance. If the destination is uncertain, stop. A URL check after upload cannot prevent disclosure to the wrong server.

Let the CLI read its own config. Do not inspect, print, or copy credentials. Do not override `--server`, switch to a public instance, use `--debug`, or show raw `--json` output. It can include a separate upload administration token. Use the guarded Bash tool with shell tracing disabled. Stop if intermediate data may be logged.

## Prepare one share

1. Require a clear upload request. Resolve the exact files to absolute paths. Check that they exist and are the intended versions. Do not include nearby files, credentials, or unrelated private exports.
2. Treat the link as granting access to anyone who holds it. If this is unsuitable, ask what protection or destination to use before uploading.
3. Check the server's default lifetime, maximum lifetime, and download policy. Use `--ttl 24h` or a similar supported duration only when requested. Keep normal multi-download mode unless the user requests one-shot. Do not test-download a one-shot share.
4. For an explicitly requested directory or ZIP, review the agreed contents first. Use `--archive zip` with the exact paths and set `expected=1` for the resulting archive. Otherwise, expect one result per file.

## Upload and return the link

Use one invocation for all requested files. For servers with the `/#/` share route, set `PLIK_SHARE_ORIGIN` in Bash to the confirmed HTTPS origin without a trailing slash. This variable is for the output check only; it does not configure the CLI. Replace the example paths. Add any agreed options before the files.

```bash
set -o pipefail
files=( '/absolute/path/to/file one.pdf' '/absolute/path/to/file two.pdf' )
expected=${#files[@]}
origin=${PLIK_SHARE_ORIGIN:?Confirm the configured Plik origin first}
[[ $origin == https://?* && $origin != */ ]] || exit 1
plik --json "${files[@]}" 2>/dev/null |
  jq -ser --argjson expected "$expected" --arg prefix "$origin/#/" '
    if length == 1 and (.[0].files | type == "array" and length == $expected)
       and (.[0].url | type == "string" and startswith($prefix)
            and length > ($prefix | length) and (test("[[:space:][:cntrl:]]") | not))
    then .[0].url else error("Unconfirmed share") end' 2>/dev/null
```

Check the entire pipeline's exit status. Only on success, return the share-page URL and confirmed expiry or lifetime. If expiry is unknown, say so. For an explicitly requested direct link to a single file, check and return `.[0].files[0].url` instead of `.[0].url` in the filter. Use the separately confirmed download origin and `/file/` prefix for that check. Never forward a link without a delivery request.

If the pipeline fails, discard any output. Do not report success or blindly retry: the server may already have created a share. Check the share state through an authorized channel before another upload. Keep raw diagnostics private. For incompatible routes, response formats, or options, consult the deployment documentation and [Plik CLI reference](https://root-gg.github.io/plik/features/cli-client.html) before proceeding.
