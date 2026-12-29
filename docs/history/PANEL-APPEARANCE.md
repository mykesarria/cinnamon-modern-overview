# Panel launcher appearance and quick settings — alpha37

`0.20.0-alpha37-panel-appearance1` keeps the alpha36 single-Spice/native-panel architecture and adds two panel UX features without changing the Overview core.

The panel shortcut now mirrors the Cinnamon menu's customization model: **Use a custom icon and size** reveals an `iconfilechooser` and a 16–96 px size control. With customization disabled, the launcher keeps the Modern Overview grid icon and follows the Cinnamon panel zone's native symbolic-icon size. With customization enabled, icon names or existing icon files are accepted and the requested size is capped by the current panel height so an oversized setting cannot overflow the panel. Invalid/missing custom icons fall back to `view-app-grid-symbolic`.

Appearance changes are event-driven through extension-settings signals and update the existing panel actor in place. No polling, actor rebuild or Overview relayout is required. Panel height/icon-size changes continue through Cinnamon's native Applet callbacks; the launcher reapplies the custom size after the base zone-size update, matching the behavior used by Cinnamon's Menu applet.

Right-clicking the shortcut now exposes one native **Configure...** action. Since alpha38, that label and the Applications tooltip are translated by the Modern Overview gettext domain in all packaged languages; Cinnamon's global catalog is only a defensive fallback. The action launches `xlet-settings extension modern-overview@lhosty` through structured argv (`Util.spawn`), so it opens the Modern Overview extension settings directly without shell-string execution. The integrated launcher still does not expose a misleading Remove/Applet configuration item because its presence remains controlled by the extension's **Show Applications button on the panel** preference.

The launcher remains part of one Extension Spice, remains movable through Cinnamon panel edit mode, and still never adds a definition to `enabled-applets`.
