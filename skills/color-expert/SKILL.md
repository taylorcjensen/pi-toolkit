---
name: color-expert
description: Use when color itself needs analysis or design—choosing or comparing palettes, perceptual matching, color-space conversion, contrast, gamut, pigment mixing, or naming colors. Do not load for general UI, image, lighting, or styling work merely because it contains colors, or to apply an already-specified color value.
---

# Color work

For applying a specified hex value, using an existing theme role, moving a colored element, or changing a fixture's intensity, follow the relevant project or device instructions instead.

If the user supplies a trusted color reference library, read its `SKILL.md` and select relevant entries from `references/INDEX.md` when available. Resolve links from that library. No external library is bundled or required.

1. Establish the use case and medium. Identify the input color space or profile, target gamut, background, and viewing conditions that matter. Ask for missing information if it could change the answer. Label any assumptions.
2. Choose the method for the task:
   - **Palette or contrast:** Assign roles, then check actual foreground/background pairs, including compositing and interaction states. For accessibility, use the applicable standard and a compatible contrast checker. Report the criterion, measured result, and pass or fail. Do not rely on hue alone to convey meaning.
   - **Conversion or matching:** Use a color-managed tool with explicit source and destination spaces. Check gamut before clipping or mapping. For a nearest match, state the candidate set, comparison space and distance metric, and compare the final output values after rounding. Flag approximations.
   - **Paint, print or light:** Distinguish physical samples from screen previews. Use measured data, a manufacturer chart or a proof under the intended lighting. Do not infer a pigment recipe from an RGB average or claim an exact physical match from an uncalibrated photo.
   - **Naming:** Identify the naming system, if any. Distinguish an exact named swatch from a descriptive name or a nearby sample.
3. Give usable values with units and space or profile. State what you checked and what still requires a measurement or proof. If a necessary tool or reference is unavailable, explain how to verify the result rather than inventing measurements.
