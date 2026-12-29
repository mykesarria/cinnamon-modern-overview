# Background and full-screen handoff fade — alpha40

Real Cinnamon captures showed that alpha39 removed the nested parent/shade pulse but still exposed two distinct visual problems during entry: the adaptive background did not read as one continuous fade, and a maximized/full-screen real window could remain visible underneath the clone as that clone started moving toward its Overview slot.

Alpha40 removes the root Overview actor from visual opacity animation entirely. The root is only a container and remains opaque while mapped. Apps, Search and empty Workspaces fade the complete wallpaper+tint actor from 0 to 255 on entry and 255 to 0 on exit. Their chrome/content is staged at opacity 0 before the root maps and then fades/slides with the existing native Clutter timings.

Window Overview uses a stricter desktop handoff. Before the first mapped frame, the replacement wallpaper is already opaque, every visible clone is still at its real desktop geometry, and the adaptive tint is transparent. The root is then mapped once, the clones start their native geometry movement, and only the tint fades from 0 to 255 over the window-entry duration. On close the inverse happens: wallpaper coverage remains opaque, the tint fades out, and clones return to their desktop frames before the replacement scene is hidden. This prevents the real maximized/full-screen window from bleeding through behind a moving clone without touching the real MetaWindowActor opacity.

No blur shader, per-frame JavaScript animation, polling, background worker or new dependency is introduced. The existing theme-derived translucent backdrop is still rendered by St/Clutter native actors. The change is ownership and staging of opacity, not a heavier visual effect.

The motion regression suite now includes a dedicated full-screen first-map contract and verifies that Apps map with a transparent background actor, Window Overview maps with opaque wallpaper plus transparent tint, the root never owns a fade, and window close retains opaque wallpaper coverage. These are simulated actor/lifecycle contracts; real Muffin/Clutter testing remains required to judge the perceived flash and clone-to-real-window handoff.
