---
name: ssh-use
description: "Use SSH from Taylor's Mac: choose the configured identity or host alias, inspect effective SSH settings, run remote commands, and work within Pi's private-key guardrails. Use whenever connecting to another machine with ssh, diagnosing SSH authentication, selecting an identity with -i, using ssh-copy-id/scp, or troubleshooting a guardrail block on an SSH command."
---

# SSH from Taylor's Mac

## Choose a connection

Read `~/.ssh/config` before relying on a remembered host alias or key order; the live file is authoritative. It is permitted to read the SSH config and `~/.ssh/*.pub`, but **not** private keys. Use `ssh -G user@host` to inspect effective settings without connecting, and `ssh-add -l` to see agent identities; neither prints private-key material.

Check global and per-host `AddKeysToAgent`, `UseKeychain`, `IdentityFile` and `IdentitiesOnly` settings. Host-specific `IdentityFile` entries can add to global entries; check `ssh -G` instead of assuming they replace the global list. For machine-specific accounts and changing LAN addresses, search the shared notebook before guessing.

Prefer `ssh host-alias` or `ssh user@host` when the config already handles identity selection. Use `ssh -i ~/.ssh/id_ed25519 user@host` only when the host needs a specific key. `-i` selects a private key for OpenSSH; it does **not** request that Pi read the key's contents.

## Guardrail-compatible commands

Pi's `credentials-dirs` rule denies direct access to private keys, but its `bash` hook permits identity selection for a **single, direct** `ssh` invocation. Examples:

```bash
ssh host-alias 'hostname'
ssh -i ~/.ssh/id_ed25519 -o BatchMode=yes -o ConnectTimeout=5 -o StrictHostKeyChecking=accept-new user@host 'hostname; printf "HOME=%s\n" "$HOME"'
```

For a command mentioning a protected identity path, use the literal `ssh` executable, with `-i <key>` or `-i<key>` (or `-o IdentityFile=<key>`). The local options accepted by this exception are `IdentitiesOnly=yes`, `BatchMode=yes`, numeric `ConnectTimeout`, `PreferredAuthentications=publickey`, and `StrictHostKeyChecking=accept-new`. The destination follows the options. Quote remote commands so semicolons, redirections, and `$HOME` execute on the remote machine rather than locally. The hook pins eligible `ssh` invocations to `/usr/bin/ssh` to avoid a shadowed executable.

A private-key path in `cat`, `read`, `cp`, `scp` source arguments, shell redirections, `ssh -F`, or a local `ProxyCommand` remains blocked. Compound local commands, assignments or redirects around a protected-key `ssh` invocation, dynamic local shell expansions, and unsupported local SSH options do not qualify for this narrow exception. Split local setup/inspection into separate tool calls rather than appending `;` or a pipeline to an `ssh -i` command. Use a `.pub` file with `ssh-copy-id -i` when authorized to install a public key; never copy a private key to a remote host.

If a command is blocked, stop and report the blocked command and rule. Do not conceal the key path, wrap the command in another interpreter, or disable the guardrail to get around it. If a legitimate option is missing from the exception, update the guardrail and its regression tests instead. On first contact, verify the host identity before trusting a newly accepted host key; `accept-new` changes local known-hosts state.
