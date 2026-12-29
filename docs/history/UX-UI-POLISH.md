# alpha31-ux-polish1 — restrained UX/UI polish

This pass is visual only. It preserves the alpha30 prepublication hardening, motion timings, workspace/DND behavior, translations and runtime architecture.

## Surfaces and outlines

- Search card, switcher and window captions now use a small theme-derived surface hierarchy instead of sharing one identical translucent paint.
- Borders are calculated from the active GTK palette with restrained alpha; no independent fixed color scheme is introduced.
- Corner radii were normalized to a compact scale and heavy shadows were reduced.
- Focused window outlines use a contrast-corrected form of the GTK accent when the raw accent is too close to the surface.

## Readability

- Secondary text is moved only as far toward black/white as necessary to reach the 4.5:1 contrast target instead of jumping directly to a hard fallback.
- Search hint, result descriptions, captions, switcher text and card text are validated against their actual translucent composite surfaces.
- Direct St.Label bindings remain in place so third-party Cinnamon themes cannot silently override result/app text colors.

## Performance policy

All color mixing is still precomputed only when the GTK/Cinnamon theme changes. Hover/focus paths reuse cached strings. No blur, shader, polling, background worker or extra per-frame JavaScript was added.
