# Publishing on Cinnamon Spices

The repository is [linuxmint/cinnamon-spices-extensions](https://github.com/linuxmint/cinnamon-spices-extensions). It takes one pull request per extension, titled `modern-overview@mykesarria: what it does`, from the GitHub account named in `info.json` (`mykesarria`).

Version 1.0.0 was submitted on 2026-12-29: [pull request 1312](https://github.com/linuxmint/cinnamon-spices-extensions/pull/1312).

1. `npm run validate`
2. `scripts/package-spices.sh` writes `releases/spices/modern-overview@mykesarria/` and checks the layout.
3. Copy that directory to the root of a fork and run the repository's own `./validate-spice modern-overview@mykesarria`.
4. On Cinnamon 6.8, `./test-spice modern-overview@mykesarria` installs a copy to try, named `devtest-…`; turn the normal one off first. On 6.6 that copy cannot find its own modules, because that version only offers them by the folder name: copy `files/modern-overview@mykesarria` to `~/.local/share/cinnamon/extensions/` instead.

The layout holds the generated JavaScript, which keeps the comments of the TypeScript sources, and leaves out what the review rejects or does not need: compiled translations, shell scripts, tests and developer documents. Spices compiles `po/` itself; `constants.initTranslations()` then binds `~/.local/share/locale`.

`assets/spices/` has the files only the website uses: `README.md`, `screenshot.png` (Windows view, taken in an isolated session) and `icon.png` (drawn by `scripts/spices-icon.py`).

## What a reviewer will ask about

The review guide is `.github/copilot-instructions.md` in that repository.

| Point | Here |
| --- | --- |
| Overrides of Cinnamon | `overviewBridge.ts` and `panelBridge.ts` only; both restore the original descriptors on `disable()`, and leave a hook that another extension put on top in place. `workspacesView.ts` holds `global.sync_pointer` back for the 160 ms of a workspace crossfade during an X11 window drag and calls it once afterwards. |
| Synchronous I/O | None while typing or painting. Left: `file_set_contents` for the usage history when the extension is disabled, a one-file delete when that option is turned off, and `file_test` for the translation folder at load and for a custom launcher icon. |
| Programs started | `xlet-settings`, `xdg-open` (fallback), the terminal and calculators, always as argument lists. |
| Network | None. The web result opens the browser when it is chosen. |
| Data written | `~/.cache/modern-overview@mykesarria/app-usage.json`, removed with its option and by `uninstall.sh`. |
| Lock screen | Only `Main.screensaverController.active` is read, so that nothing opens over it. |
| Links | None to code outside Spices, in `metadata.json` or the README. |
| License | GPL-2.0-or-later, shipped as `LICENSE`. Seven modules contain code adapted from Cinnamon's own Overview (listed in the project README). |

## Warnings of the pattern checker that stay

The bot of the repository lists these patterns. None blocks the pull request.

| Pattern | Why it stays |
| --- | --- |
| `~/.local/share` | Cinnamon's `Spices.py` installs the translations in `~/.local/share/locale`, whatever `XDG_DATA_HOME` says. |
| `.cache` | Only the fallback of `GLib.get_user_cache_dir()`. |
| `Meta.BackgroundActor`, `Meta.X11BackgroundActor` | For Cinnamon 6.6, after checking that they exist; `Meta.create_background_for_monitor` is used where Muffin has it. |
| `Gtk.StyleContext`, `Gtk.WidgetPath`, `Gtk.StateFlags` | The only way to read the colors of the GTK theme, so Overview follows it. |
| `Gtk.PolicyType` | The type `St.ScrollView.set_policy` takes. |
| `Meta.disable_unredirect_for_display` | Overview has to be painted over a full-screen window. Always paired with the call that enables it again. |
| `xdg-open` | Fallback when the default application cannot be launched through Gio. |
| `has_icon` | Chooses between icon names of the theme. |
