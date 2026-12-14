---
name: grandma3-plugins
description: Author, package, or diagnose grandMA3 Lua plugin components, dialogs, callbacks, and imported versions; assess third-party plugins without running them. Not a live-show test or a substitute for native inspection.
disable-model-invocation: true
---

# grandMA3 Lua plugins

Use this for a reusable plugin or a failure at the boundary between Lua, the show, and the operator. Load the [base skill](../../SKILL.md) if it is not already in context. Writing a component does not authorize importing it, pressing its button, saving the show, or testing its effect on a device.

## Choose the smallest implementation

A native command or short inline Lua may already meet the request. Respect a request for a macro rather than silently creating a Plugin Pool dependency. For a reusable component, start with the [entry point and argument](../../plugins/references/authoring-guide.md#entry-point-and-argument): the returned function receives a display handle and then the optional argument. A bare `Plugin` object call **runs** code; it is not an inspection command.

Use the [target-version manual](../../references/manual.md) and the target's API Description or identified `HelpLua` export for MA names, types and returns. The 2.5 release notes specify Lua 5.5.0; the Plugins page at the 2.5 URL labels itself 2.4 and says 5.4.8. Use the actual target's reported version for interpreter-sensitive work. The [lesson index](../../plugins/references/series-index.md) is useful for concepts, not for transcribing executable code from auto-captions.

## Resolve the caller, target, and requested action

- A key's **Resulting Command**, the object assigned to the executor, and the object the Lua argument resolves to are three different facts. Keep the group or sequence assigned if the key is meant to control it. Inspect the [custom command](../../references/console-operations.md#custom-executor-commands-inspect-the-command-ma-will-actually-run) instead of hardcoding the last executor tested. Validate the argument grammar, require one intended match, and check its class and assignment before writing. Report the address and class on a mismatch; don't silently use the current selection instead.
- If the button says **Off**, make repeated calls leave the target off, including from intermediate and already-off levels. An endpoint toggle is a different operation. In MAster Fade the repair was an *optional explicit destination*, preserving the existing toggle for other callers. A missing or unreadable current level is not zero. An interpolated fade that yields also needs a policy for retriggering or manual intervention; the historical mocks did not establish one.
- When code derives targets from the user's selection, snapshot them in the intended user/DataPool context, bound traversal and validate the *composed* selection before changing anything. A historical macro cleared selection successfully and then got `Illegal number`; checking individual addresses had not validated their combination. Preserve unrelated programmer values. See [selection and hierarchy code](../../plugins/references/authoring-guide.md#selection-and-hierarchy-code); neither a universal batch size nor a line-length limit follows from this failure.

## Make the dialog and pending work agree

Use `MessageBox` for ordinary choices. A button named Cancel can return `success=true`; dispatch only on the intended `result` as well. Choose timeout behavior deliberately—timeout can also report success. Dismissal must not accidentally select an action. If the task is to edit a macro, resolve the intended macro uniquely and hand it to MA's native editor rather than recreating a command grid; leave the editor unobstructed.

For a custom `BaseInput` panel, the historical MAster Switch source illustrates the lifecycle, **not a portable widget specification**: bind the click to this component's currently visible overlay and show, ignore stale signals, yield while waiting, and release the handler and panel on close, error, or context change. Decide where Close/Escape goes; if it means exit, don't fall back into a loop that reopens Main. A mock click or Escape property proves neither layout nor key behavior on the console. Removing a plugin prompt does not remove an MA prompt, authorize skipping a save, or turn validation failures into success.

**Dispatch is not completion.** `Cmd` runs synchronously in the Lua task and returns command feedback; `CmdIndirect` submits to the main task asynchronously and `CmdIndirectWait` orders main-task execution. Neither indirect form returns a success string. Even an accepted call to a timed prep macro does not establish that its last row finished. If the next action depends on that fact, require an explicit completion signal; a countdown starting at dispatch is not one. Cancel can suppress a future action, not undo one already dispatched.

Give deferred work an owner and an exit condition. After a yield, validate the current job, show and target before the next consequential step. Bound timer repetitions; don't invent a timer cancellation handle (`Timer` is documented to return nothing). Keep a hook's returned ID to unhook **that** hook. A progress bar is feedback, not a stop mechanism: retain the handle from `StartProgress` and use `StopProgress` on completion, error, or cancel. Report which steps actually ran when work stopped.

## Diagnose the copy MA is using

1. **Check the bundle.** An importable plugin needs XML and any referenced component files. If code is embedded, compare the decoded content with the intended source; if referenced, check the actual filename and source. A lone editable `.lua` is not an importable pool object. Use [Taylor's library-root convention](../../plugins/README.md#local-plugin-file-location) on this Mac; identify the chosen drive elsewhere.
2. **Distinguish library from show.** For an embedded show copy, replacing files on disk does not replace that component. For an externally installed component, `Installed=Yes` sets `InStream=No`; reloading external files is a different, broader operation from replacing one embedded object. Check Source, Installed, InStream, version and Full Path before proposing either. Preserve the intended slot and callers when an update is authorized.
3. **Follow the inner error.** On onPC 2.5.1.1 an `OK: Plugin …` was followed by the *old component's* diagnostic. Comparing that text with the changed source identified the stale-copy problem; the operator reported success after re-import advice. In another investigation a short `FileContent` read did not contain the whole component; the exported XML held more. Inspect the complete source before diagnosing corruption. For `unfinished string`, inspect the *saved/error text*: an actual newline inside a short quoted string survived a change of quoting strategy.
4. **State what was verified.** Local parsing and mocks exercise syntax and chosen branches. XML parity checks the bundle. Import readback with `SyntaxError=No` establishes the recorded component state, not the scheduler, rendered panel, fade, packet delivery or device response. Don't run the plugin to strengthen an import-only result. If runtime testing is requested, agree on an isolated target and the effects that may be exercised.

## Evaluate someone else's plugin

Compare the actual job with native MA first. An editor's API stubs can supply names without implementing a single MA function. A command scanner can flag candidates without proving playback. Neither a seller's build list nor another user's onPC result certifies the console or version at hand. A socket sender is not evidence of a working HTTP request/**response** loop. For a source change, identify the exact version, components and visible symptom; licensing text, a pool icon, or a generic QR function is not proof of the code responsible. Report static findings as such rather than promising a working patch across upgrades.

[Evidence, manual topics and case decisions](references/evidence.md)
