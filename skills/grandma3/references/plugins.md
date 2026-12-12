# Lua and stored commands

Use [grandma3](../SKILL.md) for authorization and version checks. Author offline by default. A source file, an importable bundle, an imported plugin and a working show control are separate deliverables.

## Trace the command before writing code

1. Identify the key's resulting command, assigned object, calling station, user, pool, arguments and intended target separately. Check whether a native assignment or macro is sufficient. An explicit Off request must leave the target off even on repeated calls; a toggle is different.
2. Read every relevant macro row in order. Disabled rows skip. AddToCmdline appends to existing command text. Execute provides the final Please; without it the command can remain pending. Wait applies **after** the row. `Follow` adds no delay, a number waits in seconds and `Go` waits for another Go+. These are not proof of completion of a nested task. Check cue-part command enablement and delay too.
3. Preserve native references. For a fixed stored-command target, resolve one object in the destination show and pool. Convert it with [HandleToStr](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_handletostring.html); resolve the complete returned token with [ObjectList](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_objectlist.html) and compare the handle with the original. Stop on mismatch. Store the verified token with the authorized verb and read it back without firing it. Never reuse another show's token. Keep intentionally dynamic slot, caller or selection targets dynamic.
4. Before moving or replacing an object, inspect both native references and text in macros, cue parts, plugins and external callers. A clean native reference list does not rule out text references. Preserve surrounding clauses and existing rows.

## Keep plugin work bounded

Use a returned function with local state. This feedback-only example does not read or change show objects:

```lua
return function(display, argument)
    Printf('Plugin entry reached')
end
```

For a real action, validate inputs and resolve exactly the expected objects. Never interpolate arbitrary text into commands. Snapshot selection before iterating it, bound traversal and validate the final composed selection. Use the version's API Description for signatures and return values. Do not mutate objects directly to bypass a failed command.

- For [MessageBox](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_messagebox.html), require both success and the intended affirmative result. Cancel and timeout can report success. Make dismissal a safe exit. Ignore stale callbacks from another panel or show.
- `Cmd` returns synchronous feedback in the Lua task. `CmdIndirect` dispatches asynchronously; `CmdIndirectWait` orders main-task execution. Neither indirect form returns a success string. For deferred actions require a completion signal, not a countdown measured from dispatch.
- After a yield, recheck job ownership, show and target. Bound timer repetitions. Do not assume `Timer` returns a cancellation handle. Unhook only the registered hook ID. Release panel, handler and progress resources on success, error or cancellation. Report work already dispatched; cancellation cannot undo it.

## Diagnose stale code without running it

Verify XML component names and paths. Compare decoded embedded code or referenced files to the intended source. Check the actual imported component and its syntax status, not just a library file. Changing a file on disk does not replace an embedded show copy. Inspect inner diagnostics even after outer command acceptance. Distinguish local syntax checks, bundle parity, import readback and authorized runtime tests. Never import or execute to verify a draft unless separately authorized; use a backed-up, output-isolated environment for runtime work.
