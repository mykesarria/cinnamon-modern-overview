# alpha26-window-entry1: desktop-origin window entrance

Native Cinnamon testing of alpha25 showed an asymmetric opening: the currently visible/focused desktop window could appear already settled in its Overview slot while other layers still animated. Closing looked correct because the reverse path always moved clones back to their recorded desktop frames.

## Root cause

`Overview._layoutContents()` ran before the `showing` signal and called `WorkspaceMonitor.positionWindows(0)`. That synchronous layout wrote the final Overview x/y/scale into every fresh clone before `WorkspaceMonitor.zoomToOverview()` had a chance to start its native `INITIAL | ANIMATE` transition. The later ease therefore had no meaningful geometry delta for a clone that had already been snapped to its destination.

## Fix

The first layout now computes monitor/content geometry without positioning window clones. The `showing` signal becomes the first operation that moves active-workspace previews, so each visible clone begins at the frame captured from its real desktop window (`origX`, `origY`, scale 1) and eases to the Overview slot. Relayout callbacks that arrive during the same opening handoff also preserve the in-flight clone geometry instead of snapping it to the destination.

The short root handoff fade was lengthened from 150 ms to 220 ms and uses the same ease-in/out family as the window motion. The backdrop uses that curve during a windowed opening as well. Empty-workspace timing is unchanged.

## Regression coverage

A new motion regression instruments the first `WorkspaceMonitor.positionWindows()` call during a fresh windowed opening. It requires that the first call be `INITIAL | ANIMATE` (never an earlier zero-flag snap), and verifies that every visible clone still matches its recorded desktop position and unit scale immediately before easing.
