---
name: osc
description: Send and receive OSC messages through the existing persistent daemon. Use when OSC is explicitly requested, when configuring or diagnosing an OSC connection, or when a device-specific skill selects OSC as its transport. Do not choose OSC merely because a console or application supports it; use the device skill for targeting, commands, and operational boundaries.
---

# OSC Tool

Use the existing CLI and daemon only after OSC is the selected transport. For Eos or QLab, load the matching device skill first; for grandMA3, follow its Terminal workflow unless OSC is specifically required. Transport support does not determine the target, message semantics, or authority to change show data/output.

Source: `~/Code/osc-mcp/`. The installed entry point is `node /Users/tcj/Code/osc-mcp/dist/cli.js`; `osc` is not currently on PATH. The examples below use this shell-local shorthand (define it in the same shell invocation as the example commands):

```bash
osc() { node /Users/tcj/Code/osc-mcp/dist/cli.js "$@"; }
```

Check `osc status` before connecting. The daemon is shared and supports one connection; reuse the intended connection or resolve ownership before replacing it. Stop or disconnect only a connection you own and are finished with. The connect/start/stop sequence below illustrates a fresh owned session, not a required reset on every request. Generic transport default ports are not device configuration; use the actual device settings, especially QLab's device-specific guidance.

## Daemon Lifecycle

```bash
# Start the daemon (required before any other command)
osc start

# Stop only a daemon/session you own when no longer needed
osc stop
```

The daemon listens on `/tmp/osc-daemon.sock`. One connection at a time.

## Commands

```bash
osc start                                  # Start daemon
osc stop                                   # Stop daemon
osc status                                 # Check connection status
osc connect [transport] [host] [port]      # Connect to device
osc disconnect                             # Disconnect
osc send <address> [args...]               # Send OSC message
osc recv [--no-clear]                      # Get buffered responses
```

## Transports

| Transport  | Default Port | Use Case                              |
|------------|-------------|---------------------------------------|
| `tcp-plh`  | 3032        | ETC Eos consoles (default)            |
| `udp`      | 8000        | QLab, TouchOSC, most OSC apps         |
| `tcp-slip` | 8000        | Some hardware devices                 |
| `websocket`| N/A         | Browser-based apps (pass `--url`)     |
| `serial`   | N/A         | Direct device connections              |

## Workflow

```bash
osc start
osc connect tcp-plh 192.168.1.100 3032
osc send /eos/newcmd "Chan 1 Full Enter"
osc recv
# ... work ...
osc disconnect
osc stop
```

## Waiting for Responses

The daemon buffers up to 100 incoming messages (excluding pings). Use `osc recv` to retrieve them. By default, messages are cleared after retrieval. Use `--no-clear` to peek without consuming.

For request-response patterns (e.g. Eos `/get/` queries), send the request, wait a moment, then read responses:

```bash
osc send /eos/get/patch/1/1/1
sleep 0.3
osc recv
```

---

# ETC Eos OSC Reference

Eos uses TCP with PLH (Packet Length Header) framing on port **3032** by default.

## Connection

```bash
osc connect tcp-plh <console-ip> 3032
```

All Eos OSC addresses start with `/eos/`. You can target a specific user with `/eos/user/<n>/` (0-99).

## Command Line

The most powerful pattern — send any Eos command line syntax:

```bash
# Fire-and-forget command (no echo to command line)
osc send /eos/newcmd "Chan 1 Full Enter"

# Append to command line (visible on console)
osc send /eos/cmd "Chan 1 Thru 10 At 50"
osc send /eos/cmd "Enter"
```

**`/eos/newcmd`** clears the command line first, then executes. Best for atomic commands.
**`/eos/cmd`** appends to the current command line. Use for building commands in steps.

### Common Commands

```bash
# Channel control
osc send /eos/newcmd "Chan 1 At Full Enter"
osc send /eos/newcmd "Chan 1 Thru 10 At 50 Enter"
osc send /eos/newcmd "Chan 1 Out Enter"

# Groups
osc send /eos/newcmd "Group 5 At 75 Enter"

# Cues
osc send /eos/newcmd "Go_To_Cue 1 Enter"
osc send /eos/newcmd "Go_To_Cue 5 Time 3 Enter"
osc send /eos/newcmd "Cue 1 Thru 10 At Full Enter"

# Recording
osc send /eos/newcmd "Record Cue 1 Enter"
osc send /eos/newcmd "Record Preset 5 Enter"
osc send /eos/newcmd "Update Cue 1 Enter"

# Submasters
osc send /eos/newcmd "Sub 1 At Full Enter"

# Palettes
osc send /eos/newcmd "Chan 1 Color_Palette 3 Enter"
osc send /eos/newcmd "Chan 1 Focus_Palette 2 Enter"
osc send /eos/newcmd "Chan 1 Beam_Palette 1 Enter"

# Sneak and timing
osc send /eos/newcmd "Chan 1 At 50 Sneak Time 5 Enter"
```

## Direct Control (No Command Line)

```bash
# Select channel and set level (0.0–1.0 float)
osc send /eos/chan/1 1.0

# Set channel parameter by name
osc send /eos/chan/1/param/pan 0.5
osc send /eos/chan/1/param/tilt 0.5

# Color (RGB, HSI, XY)
osc send /eos/color/rgb 255 0 0        # Red
osc send /eos/color/hsi 120 100 100    # Green

# At commands
osc send /eos/at/full
osc send /eos/at/+ 5                   # Bump up 5%
osc send /eos/at/- 5                   # Bump down 5%
```

## Querying Data

Eos responds to `/eos/get/` requests with OSC messages back. Send the query, wait, then read:

```bash
# Get patch info
osc send /eos/get/patch/1/1/1
sleep 0.3
osc recv

# Get cue list
osc send /eos/get/cue/1/count
sleep 0.3
osc recv

# Get cue data (list/index)
osc send /eos/get/cue/1/index/0
sleep 0.3
osc recv

# Get preset info
osc send /eos/get/preset/1
sleep 0.3
osc recv
```

## Output Subscriptions

Eos can push live data. These arrive as buffered messages in `osc recv`:

| Address | Data |
|---------|------|
| `/eos/out/active/chan` | Currently active channel number |
| `/eos/out/active/wheel/<n>` | Wheel parameter name and value |
| `/eos/out/active/cue` | Active cue list/number/label |
| `/eos/out/softkey/<n>` | Soft key labels |
| `/eos/out/show/name` | Show file name |
| `/eos/out/event/cue/<list>/<cue>/fire` | Cue fired event |

## Connection Testing

Use ping to verify connectivity. Send a ping, wait, then check for `/eos/out/ping` in the response:

```bash
osc send /eos/ping "hello"
sleep 0.5
osc recv
# Look for: /eos/out/ping ["hello"]
```

Note: on initial connect, Eos sends a burst of state messages (active cue, softkeys, show name, all user command lines, etc.). The ping response will be at the end of that burst. A longer `sleep` (0.5–1s) may be needed on first connect.

**Always target a specific user** with `/eos/user/<n>/` — especially in multi-user environments. The base `/eos/newcmd` path may not reach the expected console/user.

**The primary console IP may not be the OSC IP.** Eos systems with multiple NICs or backup processors may accept OSC on a different IP than the main console address.

## Moving / Copying Record Targets

`Move_To` and `Copy_To` work for palettes, presets, cues, groups, and other record targets:

```bash
# Move a color palette to a new number
osc send /eos/user/1/newcmd "Color_Palette 2 Move_To 38 Enter"

# Copy a focus palette
osc send /eos/user/1/newcmd "Focus_Palette 5 Copy_To 10 Enter"

# Move a cue
osc send /eos/user/1/newcmd "Cue 1/5 Move_To 1/10 Enter"
```

**Batch operations:** When executing many sequential commands (e.g. renumbering 50+ palettes), use `time.sleep(0.3)` between commands to give the console time to process each one.

**Ordering matters for moves:** If moving records to numbers that are currently occupied, move the occupants out first. Plan moves in phases — clear conflicting destination slots before moving into them.

## Key Names Reference

Use these in `/eos/newcmd` or `/eos/key/`:

`At`, `Full`, `Out`, `Enter`, `Thru`, `And`, `Except`, `Chan`, `Group`, `Cue`, `Sub`, `Record`, `Update`, `Delete`, `Go_To_Cue`, `Move_To`, `Copy_To`, `Sneak`, `Time`, `Delay`, `Block`, `Assert`, `Next`, `Last`, `Color_Palette`, `Focus_Palette`, `Beam_Palette`, `Intensity_Palette`, `Preset`, `Effect`, `Macro`, `Snapshot`, `Live`, `Blind`, `Go`, `Stop_Effect`, `Undo`, `Clear`

## Key Presses

```bash
# Press a key directly (alternative to command line)
osc send /eos/key/go
osc send /eos/key/stop_effect
osc send /eos/key/blind
osc send /eos/key/live
osc send /eos/key/undo
osc send /eos/key/clear
```
