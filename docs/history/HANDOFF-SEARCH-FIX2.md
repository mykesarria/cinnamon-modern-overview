# Window handoff, chrome reveal and first-search pacing - alpha25-handoff-search2

This revision addresses three live Cinnamon observations from alpha24.

## Windowed Overview entry

The empty-desktop path is unchanged. When windows are present, the first mapped
Overview frame is now transparent and a short 150 ms native root crossfade
hands the live desktop to the compositor-clone scene. Window geometry then
continues through a 420 ms native ease-in/out transition. Closing remains
opaque until clones return to desktop geometry, preserving the alpha24 exit
behavior that already looked correct.

## Launcher chrome and window overlays

Search and the Janelas/Aplicativos switcher begin their fade 70 ms after the
window handoff starts and fade over 180 ms, so they join the scene near the
start rather than appearing after the windows have settled. Window captions,
borders and close buttons are separately suppressed at the WorkspacesView
level until the complete opening transition finishes. This prevents focus
selection or mapped/style callbacks from exposing a border before its window.

## First search input

The expensive Workspaces -> Search surface switch is no longer executed inside
the first Clutter.Text `text-changed` callback. It is trailing-edge deferred by
150 ms and rescheduled while printable keys keep arriving. Result-tree
reconciliation retains its existing 160 ms trailing-edge delay. Explicit
navigation or Enter flushes the pending Search surface immediately, so keyboard
navigation semantics do not gain an extra step.

The goal is to keep physical key delivery and text painting ahead of actor-tree
mapping and themed row construction while retaining prompt search activation
once typing pauses.
