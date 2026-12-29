# Integrated panel Apps launcher — alpha36

`0.20.0-alpha36-integrated-panel1` replaces the temporary alpha35 companion-applet experiment with a **single Extension Spice**. The user-facing preference remains **Show Applications button on the panel** and stays off by default.

When enabled, Modern Overview creates one extension-owned launcher based on Cinnamon's native `Applet.IconApplet` class and inserts it initially in the left zone of the default live panel. Because the actor is a real Cinnamon Applet object, panel edit mode can drag it through the standard panel DND path just like ordinary panel items. The launcher itself is deliberately not registered in `enabled-applets`, so there is no second Spice, no second UUID to install, and no dependency on a custom `install.sh` for catalog deployment.

Cinnamon's native panel DND writes the proposed panel, zone and order onto the Applet object. Modern Overview commits the actor to that native drop target and stores only three hidden `generic` extension settings (`panel-launcher-panel-id`, `panel-launcher-zone`, `panel-launcher-order`) so the chosen position survives extension reloads and sessions. If another normal applet is moved across the integrated launcher, an event-driven `enabled-applets` change captures the launcher's resulting ordinal after Cinnamon finishes its own reordering; there is no polling.

The click path continues to use the explicit `toggleAppsLauncher()` bridge: closed -> Apps, Windows/Search -> Apps, Apps -> close. It does not simulate the 500/300 ms activation sequence. Disabling the preference destroys the integrated actor and its native tooltip/context support state; re-enabling restores the saved position. Disabling the extension removes the actor before the Overview bridge is released, so no dead panel button remains.

For alpha35 development upgrades, the controller recognizes `modern-overview-apps@lhosty` entries, imports their last panel/zone/order once, and removes only those obsolete definitions. The manual installer also deletes only that exact obsolete applet directory. New installations never create anything under `~/.local/share/cinnamon/applets`.

## Publication contract

The publishable runtime contains only `modern-overview@lhosty` under the Cinnamon **extensions** hierarchy. The panel shortcut therefore works when the extension is installed by the Cinnamon Extensions catalog without executing a second applet installer. Native validation still needs to confirm drag/reorder behavior in a real Cinnamon panel, including cross-zone and cross-panel moves where available.
