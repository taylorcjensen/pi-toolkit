---
name: plik
description: Upload and share files using Taylor’s self-hosted Plik at bin.tcj.lighting. Use when Taylor asks to upload, share, or send a local file, make a temporary download link, bundle files into one share, or troubleshoot Plik. If they name a different destination or service, use that instead. An upload does not by itself authorize sending the link to someone else.
---

# Plik file sharing

Use [bin.tcj.lighting](https://bin.tcj.lighting) for share pages and `dl.bin.tcj.lighting` for file downloads. The installed CLI is `$HOME/.local/bin/plik`. It reads `$HOME/.plikrc`, a mode-0600 config for this server and the non-admin upload account. Let the CLI read the config itself. Do not print, copy, or inspect the token; do not override `--server`, use `--debug`, or show unfiltered `--json` output (it can contain a separate upload administration token).

## Upload workflow

1. Resolve the requested files to exact local paths. Quote paths. Check that the files exist and that they are the intended versions if ambiguous. Do not expand the scope to neighboring files, include credentials, or upload private exports merely because they are nearby. Recipients don't sign in for normal shares: anyone holding the link can download them. For material where a bearer link is unsuitable, ask what protection or destination to use.
2. Give the CLI all requested files in **one invocation** to make a single share. Normal links expire after **7 days** by default; the maximum is **30 days**. Pass `--ttl 24h` or similar only when a different lifetime is requested. Keep normal multi-download mode unless the user asks for one-shot; do not test-download a one-shot share. For an explicitly requested directory or ZIP, use `--archive zip` with the exact named path(s), or inspect/package only the agreed contents first.
3. Use guarded `bash`. Filter CLI JSON before it reaches tool output. For a single file, or for multiple files, set `expected` to the number of individual files passed in; for `--archive zip`, set it to `1`:

   ```bash
   set -o pipefail
   files=( '/absolute/path/to/file one.pdf' '/absolute/path/to/file two.pdf' )
   expected=${#files[@]}
   "$HOME/.local/bin/plik" --json "${files[@]}" |
     jq -er --argjson expected "$expected" '
       if ((.files // []) | length) == $expected
          and (.url | type == "string" and startswith("https://bin.tcj.lighting/#/"))
       then .url
       else error("Plik did not confirm the full share on bin.tcj.lighting")
       end'
   ```

4. Return the share-page URL and its expiry in chat. Use `.files[0].url` instead only for an explicitly requested direct-file URL; verify that it starts with `https://dl.bin.tcj.lighting/file/` and filter out every other field. Don't post, email, or otherwise forward the link unless the user requested delivery. On a failed or partial transfer, don't report success or blindly retry: the prior invocation may already have created a share.

## Access and operations

- The public web UI requires an account to upload. Use the configured Keychain entry for website access. Never fetch or display that password for a routine upload. Never fall back to the upstream public Plik instance if local authentication fails.
- For availability, `curl --fail --silent --show-error https://bin.tcj.lighting/health` should print `ok`. `https://dl.bin.tcj.lighting/health` checks the download host. Check these before guessing at a CLI or Caddy problem. Avoid unfiltered Caddy config logs; generated config may contain credentials.
- On the authorized server, inspect the file-sharing Compose stack and Caddy labels. Keep personal and company services and their persistent datasets separate.
- FileShelter is commented out in `file-sharing`. There is no running service or retained container. Do not reactivate it as a workaround: it would claim Plik’s main hostname, `bin.tcj.lighting`.
- Upstream references: [Plik CLI](https://root-gg.github.io/plik/features/cli-client.html), [configuration](https://root-gg.github.io/plik/guide/configuration.html), [HTTP API](https://root-gg.github.io/plik/reference/api.html).
