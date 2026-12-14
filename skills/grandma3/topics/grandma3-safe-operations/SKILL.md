---
name: grandma3-safe-operations
description: Resolve who and what a grandMA3 change will affect. Use for shared programmers, uncertain targets, locks, destructive edits, cancellation and partial writes; not a connection checklist for routine levels.
disable-model-invocation: true
---

# Change only the intended state

Use this when the requested effect and the proposed operation may have different scopes. Load the [base skill](../../SKILL.md) if it is not already in context. These checks are not prerequisites for every fixture level.

## Find the programmer, not just the show

For “in **my** programmer,” resolve the executing station, login, assigned profile and live/preview environment. A Terminal connected to the right show can still write into the wrong programmer. The sender's prompt doesn't identify the user executing a remote command. If the operator sees no change where expected, stop; compare contexts rather than repeating the write on another station, switching their login or joining a session.

- The **User** carries rights and account settings (the lock-screen Appearance, for example). The **profile** holds the normal programmer and selection. Different usernames or screen configurations sharing one profile do **not** isolate programmers. Separate profiles still share show data and output.
- An invitation is not a way to provision a missing session key: the invitee must already have the matching key in its registry. The archived Custom Key and Join topics disagree about whether the joining station must also select it. Resolve that for the target release; don't try joining to settle it.

## Protect work already in the programmer

In a 2.5.0.3 Pan-only edit, paired Tilt became active at its existing value: unchanged numbers are not proof that activation was unchanged. Don't remove somebody else's Tilt to make a check pass.

For a store that needs temporary staging, use the isolation, starting-state and cleanup procedure in [Temporary programmer staging](../../references/console-operations.md#temporary-programmer-staging).

**Blind hides programmer output, not show edits.** Entering Blind with values can remove them from output; leaving with values can put them on stage. **Preview is not a private scratch show**: the session has one preview programmer, the mode applies across users sharing a profile, and storing or updating can change a live cue, including tracked output.

If the selection changes under you, stop selection-dependent writes immediately. Coordinate with the other writer; don't “restore” stale selection over their work.

## Check the effect beyond the addressed object

For a broad deletion with exceptions, list the **same target expression** first and check both what's included and what's protected. Consider other consumers, tracking and follow-on actions before treating an object-local edit as an isolated effect. If a narrower request would need a broader change, explain the consequence and resolve it before writing.

- **“Protect a sequence from solo.”** First distinguish global Solo from a playback action such as Swap. For global Solo, the documented `Master React = None` exemption is a **fixture patch** setting: the fixtures also ignore Group and Grand Masters, not just Solo in the one sequence. This isn't a sequence-local fix. Don't silently change master behavior or infer a universal impossibility from a manual search.
- **“Cancel” in a multi-step action.** Identify which actions have already been sent and which the control actually prevents. A countdown after a prep macro call doesn't establish that its timed lines have finished; canceling the later action doesn't undo that call. Likewise, canceling local shutdown after remote requests leaves those requests issued. An acknowledgment or caption is not proof the stations powered down. Do not insert a show save as a precaution; the programmer decides when to save.

## Distinguish locks, cancellation and partial success

| Evidence | What to do |
|---|---|
| **PL** (position/structure lock), **SL** (system lock), or **UL** (user lock) | PL and SL cannot be unlocked; a removable user lock isn't permission to remove it. A failed rename and observed PL on built-in Admin are reasons to leave that object alone, not to try a different property setter. A named user can have its own rights; it doesn't replace the built-in account. The archived Create User topic says Admin's password resets on show load. |
| **Temporary edit ownership** or multi-user access conflict | Read the native ownership listing and coordinate with the owner. For patch changes use the [patch ownership procedure](../../references/console-diagnostics.md#patch-mutations-ownership-scope-verification). Let the owner finish or discard their edits; no forced release, account switch or Lua workaround. An empty list isn't proof of permission or the explanation for a denial. |
| **User Canceled Command**, **Not allowed**, error or incomplete response | Stop dependent writes. A cancellation is not a lock diagnosis or permission to bypass. A reported failure can follow a partial mutation: inspect the affected target before contemplating a retry. |

If a rewrite partly succeeds, name what changed, what remains and what **not to run**. In a 2.5.1.0 two-cue rewrite, the new cue data was stored but deletion of the old cues was denied. The sequence was inactive, yet old cues were still present and could run on playback. The useful handoff was “do not play this sequence,” not “rewrite complete.”

[Evidence and case decisions](references/evidence.md)
