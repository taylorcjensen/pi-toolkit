# Glass-reflection retouching

## Diagnose the edge before changing the effect

If the user likes the cleaned glass but sees a boundary around it, inspect the mask. A rough polygon can leave a strip of untreated glass next to foliage, frames, or branches. Broad feathering softens that strip but also brings the reflections back. Keep the approved effect and carry the selection to the actual glass boundary.

This workflow came from IMG_9190, a Lapland entrance photograph. Taylor accepted the third version after rejecting the initial mask and a wider blending pass. The scripts are a worked example, not an automatic reflection-removal tool.

## When this approach fits

Use localized surface reconstruction when the glass covers a relatively smooth panel or sign and the unwanted reflections can be replaced with a plausible clean surface. It does not recover hidden scene detail. Transparent windows with important objects behind them need a different approach; do not blur or invent those objects to make the reflection disappear.

## Workflow

1. **Preserve the source and establish coordinates.** Convert HEIC if needed, check orientation, dimensions, and color profile, and keep a full-resolution working copy. A smaller preview helps trace the selection, but map its coordinates explicitly to the source. Save scripts, masks, and useful versions in a durable artifact directory.
2. **Separate the effect from the mask.** Build the cleaned surface independently. Protect original lettering, logos, people, and other details that must survive. Threshold-based text extraction needs visual inspection: it can thin strokes, clip flourishes, or retain reflections beside letters.
3. **Trace the glass, including gaps.** Follow the glass boundary around individual branch groups and include pockets between needles. Mark real branches and lights as protected. Color alone does not establish whether an object is foliage or a reflection; inspect the source before assigning it a label.
4. **Refine the selection with GrabCut.** Use certain glass and certain foreground seeds, with an uncertain band around the hand tracing. Inspect a mask overlay. Hard seeds placed on the wrong object cannot be corrected by the solver. A narrow inaccurate tracing can shave off needles; unconstrained segmentation can leave large untreated patches.
5. **Build a trimap and solve the edge matte.** Use closed-form alpha matting for fine needles and mixed edge pixels. In this example, white means replace glass, black means preserve the scene, and gray means uncertain. Keep explicit protected seeds for thin branches and light cores that might otherwise disappear.
6. **Estimate foreground edge colors.** Mixed pixels contain some original glass color. Simply fading the replacement over them can leave blue halos. Estimate the retained foreground using the inverse of the glass alpha, then composite it against the cleaned surface.
7. **Extend the same cleaned surface behind every selected edge.** Do not sample foliage into the replacement blur or fade back into untreated glass. In the example, nearest-valid interior samples followed by smoothing extended the clean surface. Inspect extrapolation for bands and streaks; it is not reliable for arbitrary backgrounds.
8. **Restore protected detail and inspect.** Compare the full image and source-resolution crops of every difficult edge. Check text, branches crossing the glass, light cores, small gaps, and reflected shapes near the boundary. A convincing full-frame preview can hide damaged details. Save a new version rather than replacing the user's original.

## Reusable matting core

Dependencies: `numpy` and `pymatting`; the worked example also uses Pillow, SciPy, and OpenCV.

The following assumes RGB arrays in the same color space, normalized to `[0, 1]`, with matching dimensions. `trimap` contains `0`, `0.5`, and `1`, with both certain classes present. It is an initial selection, not a blurred opacity mask.

```python
from pymatting import estimate_alpha_cf, estimate_foreground_ml

# White = replace the glass; black = retain the foreground.
glass_alpha = estimate_alpha_cf(
    original, trimap,
    laplacian_kwargs={"epsilon": 1e-6},
    cg_kwargs={"maxiter": 2000},
)
retained_foreground = estimate_foreground_ml(original, 1 - glass_alpha)
a = glass_alpha[..., None]
composite = retained_foreground * (1 - a) + clean_surface * a
```

Preserve original pixels outside the affected area. Apply separately inspected protection masks for lettering or other essential content after compositing. Solver settings and selection widths above are starting points, not quality guarantees. Work on a crop when possible to limit memory use, and map the result back without changing its scale or alignment.

## What failed in the example

- **Coarse interior polygon:** removed the main reflections but left obvious changes in glass tone around the edge.
- **Wider feathering and multiscale blending:** softened the seam while retaining unwanted original glass near the foliage. This did not meet Taylor's request to keep the stronger effect.
- **One attempted Poisson-blending implementation:** produced visible streaks and was discarded. This is an observed failure of that implementation, not evidence that Poisson blending never works.
- **Hard segmentation alone:** clipped fine needles and parts of crossing branches. Trimap refinement and foreground-color estimation improved the result.

## Code and evidence

- Bundled code: [`../assets/glass-reflection-example/`](../assets/glass-reflection-example/README.md).
- Original local working directory: `~/chatting/artifacts/glass-retouch-img-9190/`.
- Accepted output: `IMG_9190-retouched-v3.jpg` in that directory; also delivered to the Desktop.
- Earlier versions remain in the artifact directory for comparison. They are not recommended alternatives.

The bundled scripts retain the actual accepted processing path, including photo-specific coordinates and color thresholds. Reuse the technique, not those values. The private photograph is not bundled with the skill.
