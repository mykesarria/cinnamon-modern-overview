# Modern Overview

Replaces Cinnamon's Overview with one place to see your windows, open applications and search. For Cinnamon 6.6 and 6.8, on X11 and Wayland, in English, Arabic, French, German, Portuguese and Spanish.

![Windows, applications and search in light and dark themes](assets/spices/screenshot.png)

- [How to use it](assets/spices/README.md): views, keyboard, privacy.
- [Settings](docs/SETTINGS.md): what each option does, its range and default, and known limits.
- [Changes](CHANGELOG.md)

The project began as work to improve Cinnamon's own Overview and later became an extension. That is why seven modules still contain code adapted from it (see [License](#license)).

## See it

**Windows**: everything that is open, side by side. Click one to go to it.

![Opening the Overview and choosing a window](https://raw.githubusercontent.com/mykesarria/cinnamon-modern-overview/main/docs/images/open.gif)

**Applications**: a grid of everything installed.

![Opening the application grid and scrolling it](https://raw.githubusercontent.com/mykesarria/cinnamon-modern-overview/main/docs/images/apps.gif)

**Search**: applications, files, calculations and the web, from the first letter.

![Searching for "cal" and calculating 125*4](https://raw.githubusercontent.com/mykesarria/cinnamon-modern-overview/main/docs/images/search.gif)

The recordings were made slowly and play at normal speed, with sample files.

## Install

The extension is [in review for Cinnamon Spices](https://github.com/linuxmint/cinnamon-spices-extensions/pull/1312). Until it is there, install it from this repository:

```bash
bash install.sh
```

Then enable **Modern Overview** in System Settings → Extensions. The installation is per user; nothing under `/usr/share/cinnamon` is changed. After an update, log out and in so Cinnamon loads the new modules. `bash uninstall.sh` removes the extension and its usage history, and keeps your settings.

With the development dependencies present, `install.sh` builds the source first. Without them it installs the bundled build in `dist/`. It needs `flock` (util-linux, part of Linux Mint).

## History and testing

The project began in July 2026 as a [prototype](https://github.com/mykesarria/cinnamon-modern-overview/tree/prototype-2026-07) that patched Cinnamon's own files, and was then rewritten as an extension. That work was done without Git, so the source of 1.0.0 arrived here in a single commit on 2026-12-29. What happened in between is written down in the [changelog](CHANGELOG.md), version by version since September, and in the [reports of the time](docs/history/README.md).

Version 1.0.0 was tested in real sessions of:

| System | Cinnamon | Session | Graphics |
| --- | --- | --- | --- |
| Linux Mint 27 | 6.8.7 | X11 and Wayland, one and two monitors | Intel |
| Linux Mint 27 | 6.8.7 | X11 and Wayland | AMD |
| Linux Mint 22.3 | 6.6.9 | X11 | AMD, and NVIDIA with nouveau |
| LMDE 7 | 6.6.9 | X11, one and two monitors | Intel |

Those runs cover everyday use, random input, switching the extension off and on, and frame times. Automated tests run with `npm run validate`.

Not tested yet: NVIDIA's proprietary driver, screens above 60 Hz, and two monitors on AMD. Cinnamon 6.6 on Wayland was only tried in a nested session. The [test matrix](docs/TEST-MATRIX.md) has the details.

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
