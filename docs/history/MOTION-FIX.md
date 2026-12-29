# Overview motion correction - alpha21-motion1

This revision targets the flash-like entry and exit reported after the fluidity/search work.

## What changed

- The Overview root is created at opacity 0 and reset to opacity 0 before `show()`, so the first mapped frame cannot expose a fully opaque backdrop.
- The global entry lasts 280 ms and exit 220 ms with `EASE_IN_OUT_QUAD`, avoiding the strongly front-loaded opacity jump of the previous `EASE_OUT_CUBIC` entry.
- The backdrop has its own opacity transition. Combined with the scene crossfade, wallpaper dimming now ramps in and out instead of appearing at nearly full strength immediately.
- Foreground chrome receives only a small vertical settle (8 px in, 6 px out); no scale animation is applied to the full-screen actor, avoiding another compositor-heavy transform.
- When closing from Windows, `WorkspacesView.hide()` now drives the existing window clones back to their desktop geometry during the same 220 ms exit.
- Search/application contents are left visually intact until the hide animation completes. Cleanup still occurs immediately afterward through the existing deferred teardown.
- If the close is reversed, the workspace leave state and in-flight clone transitions are cancelled, then the Overview geometry is restored without duplicating actors or modal grabs.

## Validation

The compiled simulated-runtime suite includes dedicated motion regressions for first-frame opacity, reverse window motion, search close continuity, and rapid close/reopen reversal. These tests verify state and transition ownership, not real compositor FPS. Visual confirmation on Cinnamon 6.6.x remains required.
