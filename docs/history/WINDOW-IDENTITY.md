# Window identity UX — alpha41

`0.20.0-alpha41-window-identity1` keeps the alpha40 compositor handoff and all frozen functional paths, and changes only the identification chrome shown below each Overview window preview.

Each preview now uses a stable **32 px application icon** centered below the window and a **single-line 12 px medium-weight window title** centered below the icon. Long titles remain ellipsized and are bounded by the window slot, so a verbose document/browser title cannot expand into neighbouring previews. The title continues to update from `notify::title` on the existing label; the overlay is not rebuilt.

The old horizontal raised caption card has been removed. The identity block is transparent over the already-shaded Overview backdrop, with direct theme-derived text binding so third-party Cinnamon themes cannot silently override label contrast. The existing 1 px accent focus outline stays immediate. Focus also gives only the application icon a short 32 -> 34 px transform; the actual window clone geometry is deliberately not rescaled, avoiding interference with DND, workspace layout, snap-back or the alpha40 full-screen handoff.

No new gettext strings, settings, timers, polling loops, file I/O, window actors or background work are introduced. The change reuses the existing overlay lifecycle, app icon lookup/fallback, title notification, focus selection and theme engine.

## Alpha42 follow-up

Native dense-window testing found that alpha41 could compute the first window slots before the vertical caption had its final St allocation, so the title of an upper row could enter the preview below. Alpha42 fixes that by reserving preferred icon/title geometry plus row clearance during slot computation. It also restores the previous GTK-derived raised surface around the **title only**; the 32 px application icon remains directly on the Overview backdrop.
