# Generate images

Create the requested visual, rather than returning only a prompt. Choose between deterministic drawing and an image model according to the result: SVG or raster drawing for exact geometry and lettering; generative models for synthesized imagery, illustration, and visual exploration. Don't silently substitute one for the other when it changes the desired style or fidelity.

## Establish the visual brief

Use supplied context and reference images. Resolve only consequential gaps: purpose, subject, composition, style, aspect ratio, required text, transparency, and elements that must match exactly. If a reference's role is unclear, distinguish style reference from an element to preserve.

Keep the original references intact. A request to use private material locally is not permission to upload it to an external model; establish that the remote use fits the request before sending sensitive images. Use existing authenticated tooling, not a new service or subscription by default.

## Pi image-model path

This path is optional. Use it only if the installed Pi has codemode and documents the image methods below in its `docs/codemode.md`. Otherwise use an available authorized image tool according to its own schema. If none is available and deterministic drawing won't meet the brief, report the missing capability.

Discover currently authenticated image models; don't assume the chat model or an API-key name implies image-generation support:

```js
const available = await models.getAvailableOfType("image");
text(available.map(m => ({ provider: m.provider, id: m.id, input: m.input })));
```

Choose a discovered model suitable for the request. Keep the chosen provider and ID for the next call. If none are available, report that Pi's authenticated image-model catalog is empty. Check another established integration only if available and appropriate; otherwise ask for the smallest provider/access step. Don't claim generation works, invent a model ID, or change provider settings to bypass the gap.

After selecting a model, the documented call shape is:

```js
// Replace these placeholders with the discovered provider and ID.
const model = await models.getModelOfType("image", "PROVIDER", "MODEL_ID");
if (!model) throw new Error("Selected image model is no longer in the catalog");
const result = await models.generateImages(model, {
  input: [{ type: "text", text: "The concrete visual brief" }],
}, {
  aspectRatio: "16:9",
  size: "2K",
});
if (result.stopReason !== "stop") {
  text(result.errorMessage ?? result.stopReason);
} else {
  for (const block of result.output) {
    if (block.type === "image") image(block);
    else text(block.text);
  }
}
```

Choose options for the actual deliverable, not the example. The API accepts `aspectRatio` and `size`; size values are `1K`, `2K`, or `4K`, subject to provider support. Omit unsupported options rather than inventing parameters. Generation can take minutes; don't set a short codemode deadline.

For reference images or generative edits, the API accepts image blocks alongside the text prompt. Read a local image through `tools.read({path})` in codemode, verify it returned an image block, and include it in `input` for a model supporting image input. Name what to preserve and what to change. Generated edits can alter unrelated details; use the [editing guide](../editing/README.md) for exact masking and compositing.

## Deliver an actual file

- Check `stopReason` and whether output contains an image; provider text alone is not a completed image.
- Send image blocks to `image(block)`, never print base64 with `text` or `console`. If codemode returns temporary file paths, use them as the source for delivery. Otherwise use the integration's documented file export.
- Copy useful outputs from those returned paths to a durable project/artifact destination before finishing. The raw `generateImages` result is not itself a saved deliverable.
- Inspect the saved image for the requested subject, composition, obvious artifacts, text accuracy, and preservation of required elements. Verify dimensions or alpha with an image library when material to the request; requested options do not prove the returned format.
- Revise against concrete defects, not an automatic candidate tournament. Keep useful alternatives when requested. Describe material limitations honestly.
- Provide the output path. Open a separate viewer or browser only when requested.
