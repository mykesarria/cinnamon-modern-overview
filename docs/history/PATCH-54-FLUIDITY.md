# 0.20.0-alpha.54 — motion, DND and first-search budget

Alpha.54 is a narrow fluency/stability patch. It preserves the alpha.53 motion constants and visual layout while fixing two native-session artifacts and reducing worst-case main-thread work in the filesystem-backed part of the first search.

## Window chrome follows settled geometry

Window selection is logical state; border/caption/close chrome is visual state. During a native preview reposition, DND ownership or a workspace drag, a preview may cross the pointer before it reaches its final slot. Alpha.54 remembers selection but keeps the complete overlay group hidden until the monitor layout finishes. The selected border is then painted against the settled clone geometry.

This avoids a border being drawn at the destination while the window clone is still travelling. No extra animation or timer is added.

## Successful workspace DND restores Cinnamon-owned drag geometry

Cinnamon 6.6 DND reparents a source actor into `Main.uiGroup`, changes its stage position and may scale/alter opacity. With `restoreOnSuccess=false`, a successful target that wants to keep using that actor is responsible for restoring it. `global.reparentActor()` only changes parent; it does not transform coordinates.

The drop target now restores the source clone's original parent, local x/y, scale and opacity before the native drag completes. The real `MetaWindow` workspace move remains deferred until native drag-end. The destination clone is additionally staged at opacity 0 before it is parented, then enters through the normal target layout. This removes the one-frame off-screen/top-of-stage flash seen when dropping into another workspace.

## Filesystem search yields by CPU budget

Gio directory enumeration was already asynchronous, but scoring the returned `FileInfo[]` still happens on Cinnamon's compositor/main thread. Alpha.54 limits each synchronous scoring slice to at most eight entries and approximately 1.5 ms of measured monotonic CPU-window time, then continues through `PRIORITY_LOW` idle work. Replacing/clearing a query cancels a pending slice.

A deterministic benchmark uses a synthetic 0.8 ms metadata cost per item. Alpha.53 processed all 24 returned entries in one callback (19.2 ms synthetic work); alpha.54 processes two (1.6 ms) and yields the remaining work. These are deterministic harness proxies, not native wall-time, frame-time or FPS measurements.

No polling, worker, daemon, synchronous filesystem traversal, JavaScript per-frame animation, motion timing change or new runtime dependency is introduced.
