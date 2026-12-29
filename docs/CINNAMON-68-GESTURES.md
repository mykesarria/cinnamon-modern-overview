# Cinnamon 6.8 touchpad gestures under Modern Overview

How touchpad swipes and extension reloads work on Cinnamon 6.8, and what Modern Overview does for them. Fixed on 2026-12-16, first released in 1.0.0. The problems appeared during the Linux Mint 27 compatibility audit of another extension, Adaptive Panel; their cause was here.

## The Cinnamon 6.8 gesture API

Cinnamon 6.8 can make a touchpad swipe follow the fingers. The "follow" phase is set in Cinnamon's gesture settings, and the code is `js/ui/gestures/actions.js`. Two actions touch the Overview.

**`TrackedViewAction`** (`TOGGLE_OVERVIEW`, `TOGGLE_EXPO`) calls the view directly:

- `Main.overview.gestureBegin()`, which returns `false` to refuse the swipe;
- `gestureUpdate(progress)`, with progress from 0 (closed) to 1 (open);
- one `gestureEnd(target, duration)`.

A refused swipe does nothing: there is no fallback to the discrete action.

**`TrackedWorkspaceSwitchAction`** (`WORKSPACE_*`) runs whenever `Main.overview.visible` is true:

- it reads `Main.overview.workspacesView` and calls `workspaceScrollBegin()`, which returns `{ snapPoints, progress }` or `null`;
- it then calls `workspaceScrollUpdate(progress)` and `workspaceScrollEnd(target, duration)`;
- before each step it checks that `Main.overview.workspacesView` is still the same object.

`overviewBridge.ts` routes `show`, `hide` and `toggle` from the stock `Main.overview` to Modern Overview, and mirrors `visible` and `animationInProgress` back onto it. It routed neither of these gesture APIs.

## Fixed: an opening swipe left a stuck modal grab (P1)

**What happened:**

1. The stock `gestureBegin()` ran on the dormant stock Overview. It pushed the stock modal and built the stock scene, with `_shown = true`.
2. The bridge then mirrored Modern Overview's `visible = false` and `animationInProgress = true` onto the stock object.
3. The stock `_gestureDone()` saw `visible = false` and returned early.

Nothing appeared on screen, `Main.modalCount` stayed at 1, input stayed grabbed, and every later swipe was refused. On Wayland the session needs recovery or a logout, because restarting Cinnamon ends the session.

**Isolation** on the Mint 27 test machine, each run from a clean state:

| Enabled extensions | Before | After |
| --- | --- | --- |
| none (stock Cinnamon) | opens and closes | opens and closes |
| Adaptive Panel only | opens and closes | opens and closes |
| Modern Overview only | **stuck** | opens and closes |
| Modern Overview + Adaptive Panel | **stuck** | opens and closes |

**Fix:**

- `gestureBegin`, `gestureUpdate` and `gestureEnd` are added to `DELEGATED_METHODS` in `overviewBridge.ts`.
- `Overview` (`overview.ts`) implements them and exposes `gestureInProgress`:
  - one swipe at a time; `gestureBegin()` refuses while another swipe or an animation is running;
  - the direction is fixed at begin, from `_shown`;
  - `gestureEnd(target)` commits with the regular `show()` or `hide()`.
- Modern Overview has no progressive reveal, so **the opening and closing do not follow the fingers**: the Overview opens or closes, with its usual animation, when the fingers lift. A cancelled swipe changes nothing.
- The stock gesture path never runs while the bridge is enabled. Disable restores the stock methods.

## Fixed: workspace swipes did nothing inside the open Overview (P3)

**What happened:** with Modern Overview open, `Main.overview.visible` is mirrored as `true`, so Cinnamon used the Overview path. But the stock `workspacesView` is `null`, so the swipe was refused. Nothing broke, but switching workspaces with the touchpad was not possible in the Overview.

**Fix:**

- **`Overview`** implements Cinnamon's scroller contract on top of the existing pointer swipe:
  - `workspaceScrollBegin()` accepts only an open, settled Overview in the Windows view, with a scroll adjustment and no pointer swipe. It sets `_dragStartValue`, `_swipeInProgress` and `_trackedSwipe`, emits `swipe-scroll-begin`, and returns snap points `0…n-1` with the current adjustment value.
  - `workspaceScrollUpdate(progress)` writes the clamped value to the scroll adjustment. While swiping, `WorkspacesView._onScroll` moves and crossfades the strip without activating a workspace.
  - `workspaceScrollEnd(target)` finishes through `_finishWorkspaceSwipe(SWIPE, target)`. `WorkspacesView._swipeScrollEnd` then activates the target once and runs its usual settle.
- **`overviewBridge.ts`** owns one scroller object for its lifetime, so the identity stays stable across a swipe.
  - While Modern Overview is visible, `_syncState()` points the stock `workspacesView` field at that object; while it is closed, it restores the field's own descriptor.
  - `disable()` restores the field too, and only removes the scroller if the field still holds it.
  - Closing mid-swipe cancels the swipe through the existing `cancelWorkspaceSwipe()` path and withdraws the scroller. Cinnamon's identity check then skips the remaining steps.
- **Unlike the opening, this swipe follows the fingers.** On the test machine, a capture at progress 0.5 shows the two workspaces half way with the crossfade.

The stock field is replaced only while the mirrored `visible` tells Cinnamon to read it. Stock code that uses `workspacesView` for its own scene runs only when the stock Overview is shown, which the bridge prevents.

## Fixed: reload kept running the old modules (P4)

**What happened:** Cinnamon 6.8 gives each extension its own importer, `Extension.imports` (`imports[UUID]` with the extensions folder as search path). It loads `extension.js` from there and clears that importer on unload. Modern Overview's modules looked each other up through `imports.extensions[UUID]`, a second importer for the same folder that Cinnamon 6.8 never clears.

As a result:

- `ReloadXlet`, or disabling and enabling the extension, loaded a new `extension.js` that kept using the old `overview.js`, `theme.js` and the rest until the session restarted. On Wayland, restarting Cinnamon ends the session.
- Two copies of a module could exist at once, one per importer. Tools that read `imports.extensions[UUID]` from `Eval`, such as `scripts/benchmark-native.py`, could change a copy the running extension did not use.

Cinnamon 6.6 has no per-extension importer: it deletes `imports.extensions[UUID]` on unload, so that path reloads there.

**Fix:**

- Every module resolves `Extension` once, at load, through `imports.ui.extension.getCurrentExtension()`. During load Cinnamon 6.8 returns the extension being loaded; for a module first loaded later, it finds the extension from the call stack. The result is used only when its `uuid` ends in `modern-overview@mykesarria` (the `test-spice` script of Cinnamon Spices puts `devtest-` before it) and it has `imports`.
- Otherwise, on Cinnamon 6.6, in tests and in minimal contexts, it falls back to `imports.extensions[UUID]`. `activationController.ts` keeps its optional lookup because smoke tests load it alone.
- Every runtime lookup (`theme.bind`, `constants.preferences`, `constants.ease` and others) now goes through that `Extension` constant, so module loading stays lazy as before.
- `scripts/benchmark-native.py` reads the live modules through `getExtension(UUID).imports`, with the same fallback.
- The resolver is repeated in each module because it is what makes the other modules reachable; it cannot live in a shared module.

## Where it is tested

- Simulated: `tests/overview-workflow-regressions.js` (opening and closing swipes), `tests/motion-regressions.js` (workspace swipes through `Main.overview.workspacesView`) and `tests/architecture-regressions.js` (reload on 6.8 and 6.6). They failed before the fixes.
- Native, Cinnamon 6.8.7 on Wayland, 2026-12-16, through the API that `actions.js` calls: 28 of 28 view swipes, 19 of 19 workspace swipes and 4 of 4 reloads, alone and together with Adaptive Panel. Later runs, with X11 and two monitors, are in [TEST-MATRIX.md](TEST-MATRIX.md).
- The full report of the day: [history/TESTING-UNTIL-1.0.0.md](history/TESTING-UNTIL-1.0.0.md).
