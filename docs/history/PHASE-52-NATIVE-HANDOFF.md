# Phase 52 — native desktop handoff and frozen exit layout

`0.20.0-alpha.52` is a conservative pre-RC hardening pass inspired by newer Cinnamon compositor code, GNOME Shell's window-layout lifecycle and KWin's layout-quality criteria. The goal is not to copy another desktop visually; it is to reuse proven ownership rules that remove first/last-frame races while keeping the extension lightweight on Cinnamon 6.6.

## 1. Compositor-native desktop background

The Overview now asks for the best background primitive actually exposed by the running shell/compositor instead of assuming a version number:

1. `Main.createFullScreenBackground()` when a newer Cinnamon provides it;
2. `Meta.create_background_for_monitor()` when Muffin exposes the per-monitor primitive independently;
3. `Meta.X11BackgroundActor.new_for_display()` on Cinnamon 6.6 X11;
4. a neutral actor on older experimental Wayland when none of the safe primitives exists.

Only the first three cases are marked as trustworthy desktop coverage. This matters because the live window group may only be hidden if the Overview can replace the desktop beneath its clones without revealing an empty stage.

## 2. Window-group handoff

For a window Overview with trustworthy background coverage:

```text
real desktop visible
        ↓
replacement wallpaper + clones staged at desktop geometry
        ↓
global.window_group hidden
        ↓
Overview maps and clones move
        ↓
clones return to desktop geometry on close
        ↓
global.window_group restored + Overview unmaps in the same JS turn
```

This prevents the real full-screen/maximized window from remaining paintable underneath its moving clone. The original visibility of `global.window_group` is remembered; Modern Overview never force-shows a group that another shell component had already hidden.

On Cinnamon 6.6 experimental Wayland, where the public wallpaper primitive may be absent, the extension deliberately keeps live windows visible and retains the older safe fallback rather than risking a blank background. This is a compatibility fallback, not a claim that the ghost is fully solvable there without compositor support.

## 3. Exit layout freeze

The intended clone-to-desktop destinations are issued first. Immediately afterward, window layout is frozen for the rest of the exit animation. Resize, workarea, hotplug-adjacent or window-list callbacks may still arrive, but they cannot replace the in-flight targets.

A reversed close thaws the layout before `zoomToOverview()`, so reopening remains responsive. A normally completed close retires the window scene as before.

The freeze is event-driven: there is no frame loop and no polling source.

## 4. Layout robustness and quality gates

Monitor geometry is sanitized at the boundary: positions remain allowed to be negative, while non-finite positions fall back safely, dimensions remain finite and positive, and margins stay inside the available area.

The approved alpha45 visual topology is unchanged. New tests merely measure that representative 4/5/8/11-window layouts continue to use at least 92% of the intended workarea envelope instead of collapsing into a small central island. This follows KWin's useful principle that layout quality should be testable, not only judged by screenshots.

## 5. What phase 52 intentionally does not change

- no GNOME-style continuous state machine yet;
- no search-provider architecture rewrite yet;
- no `Clutter.BlurEffect` or custom shader;
- no per-frame JavaScript animation;
- no polling;
- no panel-launcher redesign;
- no changes to the alpha51 Escape hierarchy;
- no changes to the alpha45 window row topology.

A future architectural release can consider the larger GNOME/KDE ideas without putting the current RC candidate at risk.
