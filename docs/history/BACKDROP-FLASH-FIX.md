# Backdrop flash fix — alpha39

Real Cinnamon testing isolated the previously reported flash: the Overview parent and its translucent backdrop shade were both animating opacity during ordinary opening/closing. Because the backdrop also contains an X11 desktop-background clone, those nested opacity ramps caused the compositor to blend the live desktop, cloned wallpaper and shade in two stages. The effect was especially obvious when the new panel launcher opened Applications directly.

Alpha39 gives ordinary visibility a single owner. The shade is created fully composed (`opacity: 255`) before the first mapped frame; the parent Overview still maps at `opacity: 0`, preserving the transparent-first-frame contract, then performs the visibility crossfade. Apps, Search and empty Workspaces close the same way with the shade held fully composed.

Windowed close intentionally differs. The parent Overview remains opaque while window clones return to their desktop frames to avoid duplicate real-window ghosting, so the shade itself fades out behind those clones. A close-to-open reversal restores the shade directly when the parent is already fading, or reverses the shade fade when a windowed handoff kept the parent opaque.

No timing constants, DND, workspace geometry, search, panel launcher, theme palette, icon behavior or gettext catalogs were changed.
