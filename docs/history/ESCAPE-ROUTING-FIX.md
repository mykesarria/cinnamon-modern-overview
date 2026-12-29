# Escape routing hierarchy — alpha50

`0.20.0-alpha50-escape-routing1` fixes a native-event routing gap left by alpha49. Alpha49 implemented the correct Search-origin state machine, but its regression emitted only `key-press-event`. In a real Cinnamon modal session, key events first traverse the stage `captured-event` path. The result was that native Escape delivery could still bypass the stage-only hierarchy and close the Overview even though the simulated test passed.

Alpha50 classifies Escape during capture, before the focused `Clutter.Text` or App Grid button can consume/bubble the event. Popup menus are explicitly left alone so their own Escape dismissal remains native. The same hierarchy is retained in the later stage handler as a compatibility fallback:

- Windows/Workspaces -> Search -> Escape -> Windows/Workspaces.
- Applications -> Search -> Escape -> Applications.
- Applications -> Escape -> Windows/Workspaces.
- Windows/Workspaces -> Escape -> close Overview.

The existing `_viewBeforeSearch` remains the only source of truth for Search origin. No new state machine, timer, polling source, animation or provider work is added. Escape during the first-search readiness window still cancels queued/async search work before restoring the originating surface.

The keyboard harness now has a realistic dispatch helper that emits `captured-event` before `key-press-event`, matching Clutter's modal delivery order. Regressions cover both Search origins, direct Apps -> Windows Escape, delayed search callbacks and the final Windows -> close step.
