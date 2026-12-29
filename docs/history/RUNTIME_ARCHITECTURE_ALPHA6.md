# v20 extension architecture

## Runtime graph

```text
Cinnamon 6.6.x
│
├── Main.overview (stock object, identity preserved)
│      │
│      └── overviewBridge.js
│             ├── delegates show/hide/toggle/etc.
│             ├── routes toggle() into activationController.js
│             ├── exposes Modern Overview state
│             └── forwards Modern Overview signals back through stock object
│
├── Main.panelManager
│      │
│      └── panelBridge.js
│             ├── enterOverviewMode()
│             ├── leaveOverviewMode()
│             └── getOverviewMonitorGeometry()
│
└── Modern Overview extension actors
       ├── overview.js
       ├── activationController.js
       ├── workspacesView.js
       ├── workspace.js
       ├── appGrid.js
       └── searchResults.js
```

## Why `Main.overview` is not replaced

Replacing `Main.overview` with another JavaScript object looks simpler but can
silently break components that connected signals to the original object during
Cinnamon startup. Those connections keep the old object even after the global
reference changes.

The facade strategy preserves object identity. Existing code continues to call
and listen to the object it already knows, while the bridge delegates behavior
and re-emits the Modern Overview signals from that same object.

## Panel strategy

v19 added methods to Cinnamon's `PanelManager` and `Panel` classes. v20 installs
instance-level hooks only while enabled.

For each panel it records the original property descriptors for:

- `_updatePanelVisibility`
- `_queueShowHidePanel`

The wrappers short-circuit autohide/intellihide only while
`_modernOverviewMode` is true. On exit the current panel state is re-evaluated
using the original Cinnamon function rather than restoring a stale visibility
snapshot.

All descriptors are restored on `disable()`.

## Keyboard ownership and action-level double activation

Modern Overview does not register a global keyboard shortcut and does not
inspect any physical key such as `Super`. Cinnamon continues to own the native
Overview/Scale action and its user-configurable shortcut.

The double-activation feature is implemented at the **action level**. When a
Cinnamon path calls `Main.overview.toggle()`, `overviewBridge.js` delegates that
call to Modern Overview, whose `activationController.js` applies the following
state machine:

```text
closed --1st action--> workspaces --2nd <=500ms--> apps
workspaces/search --1st action--> pending close --2nd <=300ms--> apps
workspaces/search --timeout 300ms--> closed
apps --1 action--> workspaces
```

Explicit `show()`, `showWorkspaces()`, `showAppGrid()` and `hide()` calls remain
explicit operations and cancel any pending activation sequence. This prevents
view-switcher clicks, search typing or other direct UI navigation from being
misread as part of a keyboard double press.

## Module dependency change

The extension copies the v19 UI modules into its own namespace instead of
`imports.ui.*`.

`constants.js` holds `ANIMATION_TIME` so `workspace.js` no longer needs a
circular import back into `overview.js`.

## Deferred future work

1. Runtime retesting on Cinnamon 6.6.9 X11 after full session restart.
2. Multi-monitor and mixed-DPI test matrix.
3. Wayland testing.
4. Compatibility layer for newer Cinnamon architecture.
5. Settings schema for Overview UI behavior only (not global shortcuts).
6. Cinnamon Spices packaging after runtime hardening.


## DND adjustment invariant (alpha5)

A window drag may activate a neighboring workspace while Cinnamon DND temporarily reparents the dragged clone. During that interval the extension must not animate `St.Adjustment.value` and must not restack clone actors. The logical workspace adjustment is clamped and assigned synchronously; actor-level workspace animation remains independent. A final restack is performed after the DND source is released.


## Text-entry and St style invariants (alpha6)

Cinnamon St 6.6.x supports a single `box-shadow` value in the theme parser used by this extension; comma-separated multiple shadows are avoided. The Overview search entry keeps its `Clutter.Text` caret hidden whenever it is not the keyboard-focus owner. Cursor and selection positions are normalized to explicit in-range character offsets before focus and after text changes so Pango never receives stale caret geometry during workspace/DND transitions.
