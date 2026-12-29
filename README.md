# Modern Overview

Replaces Cinnamon's Overview with one place to see your windows, open applications and search. For Cinnamon 6.6 and 6.8, on X11 and Wayland, in English, Arabic, French, German, Portuguese and Spanish.

![Windows view](assets/spices/screenshot.png)

- [How to use it](assets/spices/README.md): views, keyboard, privacy.
- [Settings](docs/SETTINGS.md): what each option does, its range and default, and known limits.
- [Changes](CHANGELOG.md)

The project began as work to improve Cinnamon's own Overview and later became an extension. That is why seven modules still contain code adapted from it (see [License](#license)).

## Install

The extension is [in review for Cinnamon Spices](https://github.com/linuxmint/cinnamon-spices-extensions/pull/1312). Until it is there, install it from this repository:

```bash
bash install.sh
```

Then enable **Modern Overview** in System Settings → Extensions. The installation is per user; nothing under `/usr/share/cinnamon` is changed. After an update, log out and in so Cinnamon loads the new modules. `bash uninstall.sh` removes the extension and its usage history, and keeps your settings.

With the development dependencies present, `install.sh` builds the source first. Without them it installs the bundled build in `dist/`. It needs `flock` (util-linux, part of Linux Mint).

## Develop

Requirements: Node.js 18 or later, npm, Bash, Python 3 and `flock`. Packaging also needs `rsync` and `tar`.

```bash
npm ci
npm run validate
```

| Command | What it does |
| --- | --- |
| `npm run validate` | The complete gate: types, build, every test and guard |
| `scripts/check-fast.sh [name]` | Only the simulated tests, in parallel, while editing |
| `npm run build` | Writes the installable extension to `dist/` |
| `npm run translations` | Updates the gettext template and checks the catalogs |
| `npm run benchmark` | Counts simulated work (not FPS) |
| `npm run package` | Validates and writes source and runtime archives to `releases/` |
| `scripts/package-spices.sh` | Writes the layout Cinnamon Spices expects |

The source is strict TypeScript, compiled to the plain JavaScript that Cinnamon loads. The lockfile fixes the compiler version. To move to a newer one: `npm update typescript`, then validate again.

## Where things are

| Path | Content |
| --- | --- |
| `src/` | TypeScript sources, one file per module |
| `types/` | Declarations of the Cinnamon APIs used |
| `assets/` | Metadata, settings schema and widgets, stylesheet, shadow images, files of the Spices page |
| `po/` | Translations |
| `runtime/` | Installer, uninstaller, validator and notes that go with the build |
| `scripts/` | Build, validation, packaging and benchmarks |
| `tests/` | Simulated and native regression tests |
| `tools/` | Measurements in a live Cinnamon session |
| `docs/` | [Documentation](docs/README.md); `docs/history/` keeps old reports |
| `dist/` | Generated extension; do not edit |
| `releases/`, `local/` | Archives, and raw measurements of one computer; ignored by Git |

Start with [ARCHITECTURE.md](ARCHITECTURE.md) for the code, [TESTING.md](TESTING.md) for the tests, [docs/TEST-MATRIX.md](docs/TEST-MATRIX.md) for what was tested on which system, and [PERFORMANCE.md](PERFORMANCE.md) for measurements.

## Contact

Found a bug or have a suggestion? Open an [issue](https://github.com/mykesarria/cinnamon-modern-overview/issues) or write to [mykesarria@gmail.com](mailto:mykesarria@gmail.com). For a bug, please say which version of Cinnamon you use, whether the session is X11 or Wayland, and how to make it happen. English and Portuguese are both fine.

## License

[GPL-2.0-or-later](LICENSE): version 2 of the GNU General Public License or, at your option, a later version. `workspace`, `workspacesView`, `windowClone`, `windowOverlay`, `windowContextMenu`, `workspaceSwipe` and `overview` contain code adapted from the Overview of [Cinnamon](https://github.com/linuxmint/cinnamon), by its authors and those of GNOME Shell, under the same license.
