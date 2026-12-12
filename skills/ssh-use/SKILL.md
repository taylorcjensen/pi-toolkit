---
name: ssh-use
description: >-
  Choose an OpenSSH host alias or identity, inspect effective SSH settings,
  diagnose authentication failures, or run authorized remote commands with ssh.
  Use for identity selection with -i, ssh-copy-id, scp, and private-key guardrail
  blocks. Not for reading or exporting private keys.
---

# Choose an SSH identity

Confirm the authorized host, account, and operation. Use the user's trusted host inventory and SSH configuration, not a guessed address or remembered alias. Never read or copy private-key material.

## Inspect before connecting

1. If permitted, check the relevant entries and includes in `~/.ssh/config`. Do not run commands with an untrusted config. Even config evaluation can execute local `Match exec` commands.
2. Use `ssh -G alias` or `ssh -G user@host` for effective settings without opening an SSH session. Check the destination before adding any explicit `-i` override. Do not include protected key paths in inspection commands. Limit output to relevant fields, for example:

   ```bash
   ssh -G example.org | grep -E '^(hostname|user|port|identityfile|identitiesonly) '
   ```

3. Check all `identityfile` entries. Host-specific entries can add to global entries rather than replace them. If permitted, use `ssh-add -l` for fingerprints of identities available through the agent. Do not publish the identity list.
4. Prefer the configured alias when it already selects the correct account and key. If the server rejects too many identities, check the identity list and `IdentitiesOnly` before retrying. `IdentitiesOnly=yes` restricts agent selection but does not discard configured identity files.

## Run the requested operation

On first contact, verify the server fingerprint through an independent trusted channel before trusting the key. Adding a key to known hosts changes local state. Stop on a changed key or an unverifiable host. Do not turn off host verification or automatically accept new keys.

For an authorized check of a known host, substitute the confirmed destination and, only if needed, the approved key path:

```bash
ssh example.org 'hostname'
ssh -i ~/.ssh/id_ed25519 -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=5 user@example.org 'hostname'
```

`-i` lets OpenSSH select an identity without exposing its contents to the agent. `BatchMode=yes` avoids interactive prompts. Quote fixed remote commands so shell operators and variables are evaluated remotely. Never interpolate untrusted text into remote shell code. Check the exit status and relevant output before reporting success. If a connection drops during a change, check the remote state before retrying.

## Respect key protections

Local policy may allow a single direct `ssh` command with `-i` while blocking other uses of a protected path. Keep local setup and inspection separate. Do not wrap the invocation in a pipeline, compound command, or another interpreter. Do not pass a private key as a file to transfer with `scp`. Use only a `.pub` file with `ssh-copy-id -i`, and only with explicit authorization to install that public key.

If blocked, stop, report the command and rule with sensitive details redacted, and ask how to proceed. Never hide paths, change tools, or disable protections to bypass a refusal.
