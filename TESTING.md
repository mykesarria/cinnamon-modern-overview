# Testing

What has been tested on which system is in [docs/TEST-MATRIX.md](docs/TEST-MATRIX.md). The dated records of earlier versions are in [docs/history/TESTING-UNTIL-1.0.0.md](docs/history/TESTING-UNTIL-1.0.0.md).

## Automated

```bash
npm ci
npm run validate
```

This is the complete gate and must pass before a release. It takes well under a minute on a laptop and does not touch the running session. It checks:

- versions, strict types of every source, and that no `any` or compiler suppression slipped in;
- the build, its public bindings, its translations, and that the output has no Node or ES module syntax, no shell strings and no `eval`;
- every simulated test, against the build;
- what the extension uses of Cinnamon, against the Cinnamon installed on this computer (`private-api-contract-native.js` and the other native tests; CJS or GJS is needed, otherwise those are skipped and say so);
- installer, uninstaller and archives, in temporary folders;
- that a failed build leaves the previous one untouched.

While editing, `scripts/check-fast.sh` runs only the simulated tests, in parallel. Name parts select files: `scripts/check-fast.sh search grid`.

### How the simulated tests work

`tests/runtime-harness.js` loads the generated modules in a Node VM with simulated actors, timers, signals, windows and modal grabs. It checks logic, ownership and cleanup. It does not paint: layout by St, the look, the GPU and frame rates need a real session.

Tests reach the extension only through `tests/access.js`, and `tests/access-policy.js` rejects any other way. See "Test access" in [ARCHITECTURE.md](ARCHITECTURE.md).

| Area | Files (`tests/`) |
| --- | --- |
| Start, stop, bridge to Cinnamon, reload | `activation-smoke`, `bridge-smoke`, `architecture-regressions`, `construction-regressions`, `extension-compatibility-native`, `private-api-contract-native` |
| Windows, workspaces, dragging | `window-*`, `workspace-topology-regressions`, `dnd-*`, `overlay-reveal-regressions`, `spare-scene-regressions` |
| Motion and background | `motion-regressions`, `dim-backdrop-regressions`, `shadow-regressions`, `clone-motion-benchmark` |
| Applications | `grid-*`, `app-usage-regressions` |
| Search | `search-*`, `places-search-regressions`, `caret-regressions` |
| Keyboard and whole flows | `keyboard-regressions`, `overview-workflow-regressions`, `overview-general-regressions`, `ui-regressions` |
| Screens, theme, languages | `adaptive-regressions`, `accessibility-scale-regressions`, `theme-menu-regressions`, `locale-regressions` |
| Settings and panel button | `settings-*`, `overview-preferences-regressions`, `panel-*` |
| Leaks and amount of work | `soak-regressions`, `performance-regressions`, `fluidity-regressions` |
| Build, installer, packages | `build-integrity`, `distribution-regressions`, `installer-locale-regressions`, `spices-layout` |

### Adding a test

Write it before the fix and watch it fail for the expected reason. Add the file to `scripts/test.sh`, which `check-fast.sh` reads too, and to `runtime/validate-runtime.sh` when it can run from the installed package.

## In a real session

Use this for what the simulation cannot show. Install with `bash install.sh`, then log out and in: reloading the extension on Cinnamon 6.6 keeps old modules in memory. Note the Cinnamon version, X11 or Wayland, scale and monitors.

1. **Open and close** with the shortcut, a hot corner and the panel button. Twice in a row opens Applications. Interrupt an opening half way.
2. **Windows**: choose, close, minimize and maximize from the preview and its menu. Close the last one: Overview stays open and says there are no windows. Close one that asks to save: its dialog appears.
3. **Drag** a window to another workspace through the screen edge, to another monitor, back to where it came from, and cancel with Escape.
4. **Keyboard only**: arrows, Tab, Page Up/Down, Enter, Menu and Escape in Windows, Applications and Search. A single press of Alt, Ctrl, Shift or Super must not take the focus.
5. **Search**: type fast and press Enter at once; try an application, a file, a place, `2+2`, an address; accents, emoji, an input method; change the text while files are arriving.
6. **Look**: light and dark theme, changed while Overview is open; scale at 200 % or fractional; large text; a portrait or small screen.
7. **Session**: plug a monitor in and out, suspend, and lock the screen, each with Overview open.
8. **Switch the extension off and on**, also during an animation. Cinnamon's own Overview and the panels must come back whole.
9. The log must have no new error: `journalctl --user -b | grep -i cinnamon`, `~/.xsession-errors`, or Looking Glass (`cinnamon-looking-glass`).

Mark the result in [docs/TEST-MATRIX.md](docs/TEST-MATRIX.md).

## Measurements

`npm run benchmark`, `benchmark:fluidity` and `benchmark:search` count simulated work; they say nothing about FPS. The tools for a live session are in [tools/README.md](tools/README.md), and the results in [PERFORMANCE.md](PERFORMANCE.md).
