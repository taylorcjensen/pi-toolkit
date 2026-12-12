---
name: osc
description: Send and receive OSC messages using an authorized OSC client or persistent daemon. Use when OSC is explicitly requested, when configuring or diagnosing an OSC connection, or when a device-specific skill selects OSC as its transport. Do not choose OSC merely because a console or application supports it; check device-specific targeting, commands, and operational boundaries.
---

# OSC Tool

First confirm the device, session, network interface, port, framing and intended effect with the operator. Use the matching device skill if available or the installed version's OSC documentation. For grandMA3, prefer its Terminal workflow unless OSC is specifically required. Do not use live control, playback or edits as connectivity tests. Require explicit authorization for the exact target and change.

Use the operator's existing OSC client on a trusted network. The commands below describe an optional single-connection daemon CLI, not a bundled executable. Use `osc` as shorthand for the confirmed entry point only if its help matches this interface. Otherwise use equivalent connect, send and receive operations in the authorized client. If no compatible client exists, ask for one. Do not assume a command called `osc` implements this interface.

## Shared daemon

Check `osc status` before connecting. The daemon is shared and supports one connection; reuse the intended connection or resolve ownership before replacing it. Stop or disconnect only a connection you own and are finished with. The command list below is a syntax reference, not a sequence to run. Generic transport default ports are not device configuration; use the actual device settings, for example QLab TCP double-END SLIP on port 53000 by default.

## Commands

```text
osc start                                  # Start daemon
osc stop                                   # Stop daemon
osc status                                 # Check connection status
osc connect [transport] [host] [port]      # Connect to device
osc disconnect                             # Disconnect
osc send <address> [args...]               # Send OSC message
osc recv [--no-clear]                      # Get buffered responses
```

## Optional daemon transport defaults

| Transport  | Default Port | Use Case                              |
|------------|-------------|---------------------------------------|
| `tcp-plh`  | 3032        | ETC Eos consoles (default)            |
| `udp`      | 8000        | UDP OSC endpoints                     |
| `tcp-slip` | 8000        | Some hardware devices                 |
| `websocket`| N/A         | Browser-based apps (pass `--url`)     |
| `serial`   | N/A         | Direct device connections              |

## Request and reply

1. Check status. If the daemon is stopped, start it only with permission. Connect only if the connection is available and yours to use.
2. Inspect pending messages. This daemon buffers up to 100 incoming messages and can filter pings. `osc recv --no-clear` peeks; `osc recv` consumes the shared buffer. Coordinate before consuming messages.
3. Check argument types. A CLI can convert numeric text or empty strings to numbers despite shell quoting. If the exact OSC type matters, require a documented typed interface.
4. Send one documented read request. Wait for a fresh matching reply; allow for a burst of initial state messages. For UDP, check the receiver's configured reply destination and local listener separately.
5. A successful send is not an acknowledgment. For an authorized change, capture state first, then check the response and read back the effect independently. If the result is unclear, inspect before retrying. Disconnect or stop only what you own.

## ETC Eos

Confirm the OSC interface; it may differ from the primary console address on multi-NIC or backup systems. Eos uses TCP Packet Length Header framing by default. For an authorized connection with the default port and confirmed host in `EOS_HOST`:

```bash
osc connect tcp-plh "${EOS_HOST:?}" 3032
osc send /eos/ping "hello"
sleep 0.5
osc recv --no-clear
```

Look for a fresh `/eos/out/ping` with the matching payload. If absent, check filtering and incoming state traffic before concluding the console is offline. Use documented `/eos/get/` queries for inventory, not control commands. Verify query syntax for the running build.

For commands, always target the confirmed console user with `/eos/user/<n>/`. The `newcmd` suffix clears the command line first; `cmd` appends to existing input. Check for another operator's pending input before either. For authorized `Move_To` or `Copy_To` work, inventory source and destination slots first. Resolve conflicts with the operator before moving occupants. Pace sequential commands and check each result before continuing.
