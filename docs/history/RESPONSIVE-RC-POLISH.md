# Responsive RC polish — alpha46

`0.20.0-alpha46-responsive-rc1` keeps alpha45's approved aligned window layout and applies the final responsiveness/stability pass before daily-use RC testing.

## Search: one readiness contract

The first-search path no longer has two independent timers racing each other. Alpha45 could switch the Overview to Search before the 160 ms result reconciliation had completed, allowing one empty search-card frame and making the first session search feel heavier. Alpha46 uses a 100 ms trailing-edge debounce only for the result build. The Overview remains on the current surface while the user is actively typing and enters Search only after the first synchronous result pass has built rows, selected the default result and calculated the adaptive card height.

`SearchResults` no longer owns actor visibility. It builds while hidden and publishes readiness to the Overview, which remains the only owner of surface mapping. On the first printable key, Window Overview overlays (border/title/close affordance) are suppressed immediately. Once results are ready, the outgoing workspace/app surface is retired in the same frame and only the already-populated Search surface performs the short fade-in. Clearing a pending search restores the workspace overlays even if Search never mapped. Arrow navigation and Enter flush the latest pending build synchronously before acting.

## First-search icon validation

GTK icon existence checks now use a small in-memory boolean cache keyed by icon name and lookup size. The cache is shared by Grid and Search for the enabled extension lifetime, avoids repeating synchronous `Gtk.IconTheme.lookup_icon()` calls for the same themed icon, and is invalidated on the native GtkIconTheme `changed` signal. The signal is disconnected and the cache is cleared during extension catalog teardown.

## Panel handoff

Panel ownership is no longer released in the same callback that unmaps the final Overview scene. After `_hideDone`, the bridge remains in Overview mode until the next Clutter stage `after-paint`, then `leaveOverviewMode()`, input/chrome region synchronization and the `hidden` signal run in order. This is refresh-rate independent; there is no hard-coded “17 ms = one frame” assumption. A 48 ms timeout exists only as a safety fallback if the stage cannot paint. Rapid reopen cancels the pending release and keeps panel ownership continuous.

## Stability hardening

Transient Muffin states are handled defensively without changing normal behavior. Window context-menu workspace navigation now tolerates `MetaWindow.get_workspace()` temporarily returning `null`; DND logging does the same. Restack reconciliation skips compositor actors whose `MetaWindow` disappeared between `get_window_actors()` and the coalesced restack callback.

## Responsive motion profile

The motion profile was shortened without making transitions instantaneous:

- Overview/App-grid enter: 300 ms (was 380)
- Overview/App-grid exit: 250 ms (was 320)
- Window Overview enter: 360 ms (was 480)
- Window Overview exit: 300 ms (was 420)
- initial window handoff movement: 320 ms (was 420)
- view enter/exit: 130/90 ms (was 160/110)
- ordinary window move: 260 ms (was 300)
- workspace motion/crossfade: 180 ms (was 220)
- swipe settle: 145 ms (was 180)
- chrome reveal delay/enter: 45/130 ms (was 70/180)

All motion still uses native Clutter easing and Cinnamon's animation policy; no JavaScript frame loop was added.

## Validation

The full simulated suite now covers **187 interaction scenarios**, including dedicated readiness/no-empty-card, icon-cache invalidation, after-paint panel release, transient workspace detachment and disappearing-restack-window regressions. Alpha45 and alpha46 produce identical 600-app allocation/work benchmark output and identical fluidity work counters. These are simulated work counters rather than native FPS/input-latency measurements, so daily Cinnamon use remains the final RC gate.
