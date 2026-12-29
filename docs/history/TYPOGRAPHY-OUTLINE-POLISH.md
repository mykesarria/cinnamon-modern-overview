# alpha32 typography and outline polish

This pass is intentionally visual-only and builds on the alpha30 hardening plus the alpha31 adaptive palette work.

## Typography hierarchy

- The Overview no longer forces the generic `sans-serif` family. Text now inherits Cinnamon's/system font family and rendering choices.
- `Janelas | Aplicativos` is a primary navigation control: 14 px and bold.
- Search/result titles are bold while descriptions remain normal weight, preserving a clear title/secondary-text hierarchy.
- Window captions expose a dedicated `cmo-window-title` role at 13 px bold.
- Grid application labels use 13 px normal weight so the icon remains primary while names are easier to read.
- Search hint and empty-state copy remain normal-weight body text.

## Softer outlines

- The window focus ring is reduced from 2 px to 1 px.
- Search, switcher, cards, captions, close buttons and selected/hover borders retain theme-derived colors but use lower alpha.
- Shadows are slightly lighter; no blur, shader or per-frame styling was introduced.
- Secondary text is moved a little closer to the theme foreground while retaining the existing 4.5:1 contrast floor.

## Pointer feedback

The focused-window outline now paints at full opacity in the same pointer-enter event that selects the preview. The close button still uses a very short native opacity easing, and leave feedback remains softly animated with the existing 90 ms pointer-crossing grace.

No Overview opening/closing motion, DND/workspace transition, search timing, translations, X11/Wayland guards or security hardening were changed.
