# Modern Overview runtime

Modern Overview targets Cinnamon 6.6 and 6.8.

From the extracted runtime directory, check the package and install it with:

```sh
bash validate-extension.sh
bash install.sh
```

Enable Modern Overview in System Settings → Extensions. After an update, log out and log in so Cinnamon reloads all modules. Installation requires `flock` from util-linux, included in Linux Mint.

The installer copies runtime modules, settings controls, styles and translations. Tests and development tools stay in the extracted package. Installation and uninstallation share a lock; a failed update restores the previous runtime and its user gettext catalogs.

The preferences have three pages: Overview, Panel shortcut and Diagnostics. Cinnamon stores choices under `$XDG_CONFIG_HOME/cinnamon/spices/modern-overview@mykesarria/` (normally `~/.config/cinnamon/spices/modern-overview@mykesarria/`). It also supports legacy-only preferences under `~/.cinnamon/configs/modern-overview@mykesarria/`.

Updates preserve valid choices. Opening the preferences window does not save displayed fallbacks for invalid values. Explicit import or editing can canonicalize invalid booleans. For a manual uninstall, disable Modern Overview in System Settings → Extensions and run `bash uninstall.sh` from the extracted package. The script checks Cinnamon's state and preserves the preference files for reinstallation. It deletes the history of applications used in `~/.cache/modern-overview@mykesarria/`.

The validator covers configuration, lifecycle, interaction, native API and translation contracts. `diagnose-extension.sh` collects selected settings and matching lines from the user journal, the current session log and its rotated copy when available. Review the report for personal details before sharing it. Verbose logging is off until you turn it on in Diagnostics.
