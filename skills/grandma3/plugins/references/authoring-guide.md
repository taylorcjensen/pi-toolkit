# Authoring and testing grandMA3 Lua plugins

The [playlist videos](series-index.md) teach Lua progressively. This reference checks their MA-specific lessons against primary documentation. MA's pages under the `/2.5/` path do not all display the same internal revision; verify behavior and available APIs in the target installation. Code examples are illustrative unless explicitly identified as historical observations; the history review did not re-execute them on a console.

## Build the smallest plugin

1. Define the requested behavior, MA version, execution context, show-data target, failure behavior, and whether any command can change live output. If the user wants a one-off *read-only* query, a short `Lua "..."` command may be enough; a reusable plugin needs a pool object and Lua component. Do not create a plugin by default for a routine console command. [MA Plugins](https://help.malighting.com/grandMA3/2.5/HTML/plugins.html) · [MA Lua keyword](https://help.malighting.com/grandMA3/2.5/HTML/keyword_lua.html)
2. Create/edit an empty object in the **Plugins Pool**, add **New Component Lua**, edit its code, and save in Lua Input. A plugin has at least one Lua component. The first component runs when the pool object is tapped or `Plugin <number-or-name>` is called; `Plugin <plugin>.<component>` calls a specific component. The `Plugin` keyword accepts an optional quoted argument. [MA Plugins](https://help.malighting.com/grandMA3/2.5/HTML/plugins.html) · [MA Plugin keyword](https://help.malighting.com/grandMA3/2.5/HTML/keyword_plugin.html)
3. Write source in a local `.lua` file when practical and paste it into the onPC editor, or use an intentionally installed/external component workflow. Keep the source, plugin XML, any exported `.lua` files, and the tested MA software version together. No local editor can prove MA-runtime behavior. [MA Plugins](https://help.malighting.com/grandMA3/2.5/HTML/plugins.html)

### Entry point and argument

MA's documented example returns a function; the first parameter is the display handle and the second receives the optional command-line string. Do not confuse the first parameter with a user argument. A plain `return main` is also shown in the [episode 1](https://www.youtube.com/watch?v=8PdGpYeo7Kc); the form below follows MA's documented keyword example. [MA Plugin keyword](https://help.malighting.com/grandMA3/2.5/HTML/keyword_plugin.html)

```lua
return function(display_handle, name)
    if type(name) ~= "string" or name == "" then
        ErrPrintf("Pass a name: Plugin 1 \"Example\"")
        return
    end
    Printf("Hello, " .. name)
end
```

This is read-only feedback, not a tested console execution. Do not hard-code `Plugin 1` in production instructions unless that is the confirmed pool location; replace the help text when installing. MA documents [`Printf`](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_printf.html) and [`ErrPrintf`](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_errprintf.html). Keep helpers and temporary variables `local`; a community [forum report](https://forum.malighting.com/forum/thread/8274-plugin-installation/) describes global-name collisions affecting other code. grandMA2's `gma.*` API should not be assumed in MA3. [MA forum](https://forum.malighting.com/forum/thread/68108-readout-executortime-value-error-gma-is-a-nil-value/)

### Handles and errors

`ObjectList("Sequence 1")` returns a table of handles for the current context. A missing object may yield no result or an empty table, so guard both cases before indexing. Properties and available methods depend on the object's class; inspect the current-version Object API and use read-only `:Dump()` for discovery. `ObjectList` is not evidence that a property is writable. [MA ObjectList](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_objectlist.html) · [MA Object API](https://help.malighting.com/grandMA3/2.5/HTML/lua_object.html) · [episode 9](https://www.youtube.com/watch?v=7-GeHsObv2k)

```lua
return function()
    local sequences = ObjectList("Sequence 1")
    if not sequences or not sequences[1] then
        ErrPrintf("Sequence 1 was not found in the current data pool")
        return
    end
    Printf("Sequence 1: " .. tostring(sequences[1].name))
end
```

### Addresses, identity and typed properties

- **Preserve the object keyword in generated commands.** A numeric `Addr` string resolving through `ObjectList` does not prove the same string is interpreted correctly after a playback verb. In a 2.5.1.1 selected-sequence macro, a bare numeric root path produced an operator-reported Go+ error. The correction used `ToAddr()` output such as `Sequence 11`; generated text and target resolution were checked without firing playback. Consult the target's [Addr](https://help.malighting.com/grandMA3/2.5/HTML/lua_object_addr.html)/address contracts. A non-playing generation check is not an executed playback test.
- **A row address can change while the object survives.** Deleting a network-output row was observed to compact later rows on 2.5.1.0. Finding something at the deleted address is not proof deletion failed. Re-enumerate the affected collection and identify the actual remaining objects; do not invent a GUID getter or retain handles across arbitrary reloads.
- **Cloned objects can have different handles but corresponding meaning.** Comparing a Geometry handle in LivePatch with one in the editable Patch copy falsely reported a changed fixture type. Compare verified relative paths and relevant properties within the corresponding fixture types, not raw handle equality across copies. Stop if structure or ownership has changed.
- **A successful text Set can convert a DMX value.** In a 2.5.1.1 Highlight/Lowlight edit, textual `1` read back as raw `65793`; a typed numeric assignment in the owned Patch edit copy preserved `000001`. Establish the property's native type and compare raw staged values before committing an authorized type edit. MA's installed lowlight example was useful evidence for that case, not a general permission to write properties directly or bypass locks. This targeted check is not an extra readback requirement for routine level commands.

These are scoped historical observations; source sessions and limits are in [review provenance](../../references/versions.md#historical-review-provenance).

### Selection and hierarchy code

Prefer direct child handles over broad wildcard expansion when walking a known hierarchy. Capture a finite selection count, reject repeated/missing indices, and bound child/target traversal. SelectionFirst/Next use patch indices, not FIDs. Do not alter selection while discovering targets. A documented loop is not inherently invalid, but unbounded traversal can still hang a console.

Resolve the target list **and validate its composed MA grammar before clearing selection**. Historical failures accepted ClearSelection and then rejected the generated target command; checking each address separately and mocked tests had not caught the combined syntax. Long generated commands can also fail inside a macro even if the outer invocation succeeds. Keep batches bounded for the actual target, stop on an inner error, and distinguish command-intercepted target-generation tests from execution on an authorized disposable target-version show. A console hang reported while onPC remained healthy is not fixed merely because an onPC dry run passes.

Sources: [Children](https://help.malighting.com/grandMA3/2.5/HTML/lua_object_children.html), [SelectionCount](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_selectioncount.html), [SelectionFirst](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_selectionfirst.html), [SelectionNext](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_selectionnext.html).

### Prompting for input

`MessageBox` accepts a table and returns a result table; use command-button values plus `success`/`result` to distinguish continuation from cancellation. Without a timeout or command button, the dialog may be difficult to dismiss. The example deliberately changes no show data. [MA MessageBox](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_messagebox.html) · [episode 5](https://www.youtube.com/watch?v=Fg-_MACz9p0)

```lua
return function()
    local answer = MessageBox({
        title = "Preview action",
        message = "Continue with a read-only check?",
        commands = {
            { value = 1, name = "Continue" },
            { value = 2, name = "Cancel" },
        },
    })
    if not answer or not answer.success or answer.result ~= 1 then
        return
    end
    Printf("Confirmed; no show data was changed")
end
```

## When commands are necessary

A Lua plugin can invoke grandMA3 commands with `Cmd("...")`; MA says `Cmd` executes synchronously in the Lua task, blocks that task, and may block the system if a command is bad. It does **not** need `Please` or `Enter` appended. [`CmdIndirect`](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_cmdindirect.html) and [`CmdIndirectWait`](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_cmdindirectwait.html) run commands via the main task with different ordering/wait behavior. Choose by actual ordering needs and verify the target version; episode 3 discusses the distinctions. [MA Cmd](https://help.malighting.com/grandMA3/2.5/HTML/lua_objectfree_cmd.html) · [episode 3](https://www.youtube.com/watch?v=nKOK51fbYjo)

Before any command or writable property operation, verify the intended show, station, user rights, object range, current selection, and whether a live operator owns the object. Construct commands only from validated/allowlisted input; Lua string escaping is not automatically grandMA3 command-line quoting. Make failure observable; do not quietly fall through after a failed command or missing handle. For patch/property edits, use the ownership checks in [console diagnostics](../../references/console-diagnostics.md#patch-mutations-ownership-scope-verification); never use Lua writes to bypass an owner lock. Avoid implicit `Clear`, `ClearAll`, `Store`, patch, cue, playback, output, or save operations. Test these only when the user explicitly authorizes their precise effects.

For a reviewed task-local Lua file too large for a short Terminal line, MA's documented [LuaFile](https://help.malighting.com/grandMA3/2.5/HTML/keyword_luafile.html) can execute it without importing a plugin. Resolve the file on the **target station** and inspect its entire effect first. This is a documented option, not runtime validation by the historical review, and it has the same authorization boundaries as inline Lua.

## Source, installation, and packaging

- On Taylor's Mac, stage every importable plugin XML and its companion Lua file(s) directly in `/Users/tcj/MALightingTechnology/gma3_library/datapools/plugins/`, not a subfolder. This is the local root-only convention for plugin files; MA supports subfolder paths elsewhere, and the matching library path on another drive or machine must be verified. Keep development sources under version control separately if useful.
- `HelpLua` exports `grandMA3_lua_functions.txt` under `gma3_library` on the installed version; the Lua Input **API Description** lists signatures. Consult these and the version-matched manual before relying on an obscure API. [MA HelpLua](https://help.malighting.com/grandMA3/2.5/HTML/keyword_helplua.html) · [MA Plugins](https://help.malighting.com/grandMA3/2.5/HTML/plugins.html)
- Export from Edit UserPlugin produces XML. A component with a valid `.lua` `FileName` can produce a companion Lua file, but only when `InStream` is `Yes`; otherwise code may be embedded in XML as base64 or sourced from the local library. Import requires XML **and** referenced Lua files in the drive's `gma3_library/datapools/plugins` directory. Verify the exported bundle before moving it. [MA Plugins](https://help.malighting.com/grandMA3/2.5/HTML/plugins.html)
- With `Installed=Yes`, a component can update from its local file archive; MA says it sets `InStream=No` and external edits need `ReloadAllPlugins` to take effect. Verify `Full Path`, `File Exists`, `Source`, and `SyntaxError` in the editor instead of assuming the show contains the new code. [MA Plugins](https://help.malighting.com/grandMA3/2.5/HTML/plugins.html) · [ReloadAllPlugins](https://help.malighting.com/grandMA3/2.5/HTML/keyword_reloadallplugins.html)
- Plugin/component `UserRights` exist but do not establish a security sandbox. MA warns plugins can reach deeper into the system than ordinary console use, may need migration rewrites, and are not supported by MA technical support. [MA Plugins](https://help.malighting.com/grandMA3/2.5/HTML/plugins.html)

## Validation before an operator sees it

1. Run `luac -p <file.lua>` or an equivalent parser to catch syntax errors; a local Lua interpreter is **not** the target MA build and cannot validate MA APIs. Keep source and XML under version control. The playlist's [decoding lesson](https://www.youtube.com/watch?v=h28xo0yndbk) discusses local editor tooling; do not trust captioned code spelling.
2. Use a disposable offline onPC show, isolated from a live session/output. Test initial run, missing objects, malformed arguments, cancel/timeout, permission/ownership failures, and repeated execution. Read the matching result in Command Line History and errors in System Monitor. A successful command response is not physical-output verification.
3. Export and re-import the exact bundle into a disposable show if deployment requires distribution. Back up the intended production show and get explicit approval before copying/importing/running on a live console. Recheck when updating grandMA3.

The [grandMA3 2.5 release notes](https://help.malighting.com/grandMA3/2.5/HTML/rn_otherenhancements-2-5.html) state Lua core 5.5.0 and warn that bytecode must be recompiled. The [Plugins page at the 2.5 URL](https://help.malighting.com/grandMA3/2.5/HTML/plugins.html) still says 5.4.8 and displays a 2.4 version header. Check `Version` on the actual system; avoid bytecode distribution across software versions.

## Community references

- [patopesto/GrandMA3-Plugins](https://github.com/patopesto/GrandMA3-Plugins): practical templates, UI examples, and file layouts. Inspect each source before adapting; its [PluginTemplate](https://github.com/patopesto/GrandMA3-Plugins/tree/master/PluginTemplate) is an illustration, not a verified version-independent contract.
- [MAcTirney/GrandMA3-API-Documentation](https://github.com/MacTirney/GrandMA3-API-Documentation): supplementary API discovery; the installed `HelpLua` and version-matched MA docs remain authoritative.
- [MA forum on handle `Set`](https://forum.malighting.com/forum/thread/7793-how-does-lua-set-work/): examples distinguish an object's `:Set` method from a global function. Confirm property mutability on the actual object/version before using it.
