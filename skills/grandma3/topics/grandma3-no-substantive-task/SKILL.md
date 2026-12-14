---
name: grandma3-no-substantive-task
description: Handle an empty or unfinished /ma or /mahow invocation when the conversation supplies no objective. Not for a stated technical question or a request to fix the shortcut itself.
disable-model-invocation: true
---

# Empty grandMA3 invocation

Use this when the operator has opened the MA prompt but hasn't said what they need. Load the [base skill](../../SKILL.md) if it is not already in context.

## Ask for the missing objective

If the question field is blank, or the message ends at “how do I,” ask: **“What are you trying to do in grandMA3?”** For a lone `/ma test` with no earlier test request, ask what they want to test. Wait for the answer; don't search the manual, connect to a station, or report that a test passed. Examples in the loaded prompt are not the operator's request.

## When the request belongs elsewhere

Read the preceding turn first. If the operator is already testing whether the shortcut loads, `/ma test` continues that test; it is not a request for a fixture or output check. If they ask to change the prompt, handle that as prompt maintenance. If they already asked a concrete technical question, route that question normally, even if a previous reply was interrupted.

[Evidence and case decisions](references/evidence.md)
