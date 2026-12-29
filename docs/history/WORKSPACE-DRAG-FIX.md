# Workspace drag motion — alpha28-workspace-drag1

This revision keeps the approved alpha27 Overview entry/exit motion and changes only workspace-switch motion.

## Mouse workspace drag

While the background/workspace surface is dragged, the two neighboring workspace actors now track the fractional scroll value with a position-driven crossfade. The source fades out as the destination fades in; opacity uses a smoothstep curve derived from gesture progress, not a timer, so visual feedback stays under the pointer. Releasing the gesture settles both position and opacity with native Clutter easing instead of hiding the outgoing workspace at commit time.

## Window DND across workspace edges

A held window is temporarily owned by Cinnamon DND and remains untouched under the pointer. When edge dwell activates a neighboring workspace, the outgoing and incoming workspace scenes crossfade for 220 ms. Both scenes are pinned to their monitor-local stage coordinates during the fade, avoiding a full workspace-group sweep across physical monitor boundaries. The held clone is never transformed by this transition.

Interrupted DND transitions are cancelled cleanly on drag end, actor opacity is restored before the next gesture, and hidden workspaces are reset only after the visual settle completes.

## Validation

The simulated suite adds coverage for fractional mouse-drag opacity, native opacity/position settle, and edge-switch DND crossfades that preserve the DND-owned clone. Native Cinnamon testing is still required for compositor frame pacing and pointer feel.
