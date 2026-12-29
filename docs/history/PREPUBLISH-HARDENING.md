# alpha30-prepublish1 — publication hardening

This revision intentionally makes no visual redesign. It freezes the approved
alpha29 interaction/motion behavior and strengthens lifecycle, backend and input
boundaries before sustained real-session validation.

## Linux Mint-oriented constraints

The hardening follows the same priorities as the Linux Mint desktop:

- **Lightweight:** no polling loop, resident worker, daemon, background network
  request or new runtime dependency was added. The new checks run only when a
  workspace topology changes, DND crosses an edge, or the validator runs.
- **Stable:** workspace-count changes cancel stale swipe/DND animations before
  actors are removed or appended. Adjustment state is re-clamped to the current
  workspace and no transition is allowed to retain the old actor topology.
- **Safe:** X11-only unredirect APIs are not called on Wayland. User-provided
  search text continues to be passed as argv data or URL-encoded text, never as
  a shell command. Validation now rejects shell-string execution helpers and
  dynamic JavaScript evaluation in runtime source.

## Runtime changes

### Dynamic workspaces

`notify::n-workspaces` is now a topology barrier. Before rebuilding workspace
actors the view:

1. invalidates the current animation generation;
2. cancels edge-switch timers and swipe settling;
3. removes adjustment transitions;
4. clears pending swipe commits and transition visibility;
5. reconciles the workspace list; and
6. restores a finite, clamped adjustment for the real active workspace.

New workspace actors are staged hidden before they are attached, preventing an
occupied dynamically-created workspace from painting one full-opacity frame.
DND is kept alive only while the native drag still exists; if native DND ended
while the topology changed, its monitor is released without re-entering layout
from a destroyed clone callback.

### DND activation timestamp

A window drag now retains the positive native `drag-begin` timestamp. Edge
switching is committed by a timer, where `global.get_current_time()` can be
`META_CURRENT_TIME` (`0`). The timeout uses a fresh positive timestamp when one
exists and otherwise reuses the last real timestamp from the current drag. This
avoids needless Muffin focus warnings and reduces the chance of the wrong window
being selected after a delayed workspace activation.

### Scroll adjustment finite-value gate

Every internal value/upper-bound write used by workspace scrolling is normalized
before touching `St.Adjustment`. Animated writes also pass through the same
finite-value gate. A malformed native/external notify is recovered synchronously
to the active workspace. This does not claim that arbitrary third-party code can
never write an invalid GObject value; it guarantees that Modern Overview's own
write paths do not supply NaN or infinity.

### X11 / Wayland compositor boundary

`Meta.disable_unredirect_for_display()` and its restore call are now explicitly
X11-only and API-guarded. The Wayland backend does not touch this X11 compositor
optimization. Background handling already avoided `Meta.X11BackgroundActor` on
Wayland.

## Compatibility status

- Cinnamon 6.6.x / X11: supported candidate, extensively exercised during
  development.
- Cinnamon 6.6.9 / LMDE 7 / Wayland: experimentally session-tested on Intel UHD
  770 with a dual-monitor 3840×1080 desktop. Core Overview, Apps, Search,
  animations, workspaces and DND were observed working. Cinnamon itself reports
  native gestures disabled on Wayland, so touchpad gesture support is not
  claimed by this extension.

Wayland remains an experimental Cinnamon backend; this project therefore labels
its Wayland support **experimental** until wider hardware/backend coverage exists.

## Publication gate

`alpha30-prepublish1` is a release candidate, **not** the final `VALIDATED`
release. Promotion requires sustained normal daily use plus targeted regression
checks on real Cinnamon sessions. During that period, fixes should be narrow and
regression-driven; visual behavior stays frozen unless a real defect requires a
change.
