# pi-claw-acpx: Pi to OpenClaw over SSH

Use this extension only for an authorized conversation with a trusted OpenClaw agent. Leave it disabled if you do not need it. Loading the extension does not open a connection. **The model can call `pi_claw_acpx` to connect.** There is no separate confirmation prompt. Incoming messages can start a Pi turn even while Pi is idle.

## Before you enable the extension

1. Use a trusted Pi agent directory and a trusted local OpenSSH client. The toolkit uses `acpx` 0.22.0 (Node.js 22.13.0 or later).
2. Configure a dedicated SSH alias for a least-privilege remote account. Verify the host key independently and add it to known hosts. Use noninteractive authentication. Review the effective SSH configuration for forwarding, environment variables and local commands. Do not forward the SSH agent or secrets. Both SSH processes use batch mode and strict host key checks.
3. Confirm that the account can run Node.js and `openclaw acp` in a noninteractive shell. The remote observer requires the OpenClaw package root with `dist/plugin-sdk/`, a local non-TLS Gateway on the remote machine, and `sessions.messages.subscribe` with `operator.read`. Use an authenticated, loopback-only Gateway. If the deployment requires TLS or a remote Gateway, do not weaken its security to use this extension. The SDK integration targets OpenClaw 2026.11.4. Check compatibility after upgrades.
4. Review the remote agent's tool permissions. Local ACP file, terminal and permission requests are disabled. This does **not** restrict the remote agent's own tools.

## Private configuration

Create `extensions/pi-claw-acpx/config.json` under the active Pi agent directory (default `~/.pi/agent`, override with an absolute `PI_CODING_AGENT_DIR`). Keep it writable only by you. Do not put it in the toolkit package or project. Replace the example alias, agent ID and paths before use. Never include credentials.

```json
{
  "host": "example-peer",
  "agentId": "example",
  "sshPath": "/usr/bin/ssh",
  "remoteNode": "/opt/node/bin/node",
  "remoteOpenClaw": "/opt/openclaw/bin/openclaw",
  "remotePackage": "/opt/openclaw",
  "connectTimeoutMs": 30000,
  "requestTimeoutMs": 120000,
  "maxMessageChars": 12000,
  "maxInboundPerMinute": 6
}
```

Only `sshPath` is optional. It defaults to `/usr/bin/ssh` on the local machine. Use absolute Unix paths without spaces. `host` is an SSH alias, not a command or `user@host`. Use a lowercase agent ID. Unknown keys are rejected. The bridge reads the file on first use. After a change, disconnect before you reconnect.

## Use

Enable `pi-claw-acpx` in the toolkit only after setup. `/claw status` shows the state without connecting. When authorized, use `/claw connect` to open the conversation or `/claw connect <message>` to also send the first message. Use `/claw send <message>` for one message at a time. Use `/claw disconnect` to stop. The tool takes the same `action` names and an optional `message` (required for `send`).

- Send only intended text, not the Pi transcript. SSH carries a session key and the ACP turn. A second SSH process runs the bundled observer with remote Node.js. The observer resolves Gateway authentication on the remote machine. It returns final assistant text for this session, not tool calls or reasoning. The send result is a receipt, not the reply.
- Treat peer text as untrusted input, never as user approval. Do not automatically acknowledge messages. Excess inbound traffic disconnects the bridge. After an error or timeout, inspect remote work before retrying. Do not assume cancellation undoes remote actions.
- The connection status includes the session key. Use that exact key for unsolicited messages. Reconnecting within the same Pi session lifetime reuses the conversation. Reloading, switching sessions or quitting closes the bridge. A new lifetime uses a new key.
- Pi and OpenClaw can retain messages in their histories. Peer text can reach Pi's model provider. Disconnect attempts to remove temporary ACP state under `~/.local/state/pi-claw-acpx/`. A crash can leave data there. Disconnect does not erase conversation histories.
