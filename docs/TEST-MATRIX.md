# Test matrix

What has been proven, where, and what has not. A cell is only marked verified when there is a native run on that environment, with a date and a record ([PERFORMANCE.md](../PERFORMANCE.md), the [CHANGELOG](../CHANGELOG.md) or [history/](history/)). Simulated coverage (`tests/`, the runtime harness) is listed separately because it checks logic and lifecycle, not Muffin, St or the GPU.

Legend: **✔** verified natively · **sim** simulated only · **✘** not tested · **–** not applicable

## Environments

| Id | Cinnamon / Muffin | Session | Outputs | Machine |
|---|---|---|---|---|
| A | 6.6.9 / 6.6.3 | X11 | 2 × 1920×1080@60 (one 3840×1080 screen) | Dell Latitude 3440, Intel RPL-U (development PC) |
| A1 | 6.6.9 / 6.6.3 | X11 | 1 × 1920×1080@60 (eDP only) | same |
| B | 6.8.7 / 6.8.9 | Wayland | 1 × 1366×768 | Positivo Master A2100, i3-7100U, HD 620 (Mint 27 test machine) |
| C | 6.8.7 / 6.8.9 | X11 | 1 × 1366×768 | same machine as B, Linux Mint 27 final release |
| C2 | 6.8.7 / 6.8.9 | X11 | 2 × 1366×768 | same machine as B and C with an external monitor |
| D | 6.8.7 / 6.8.9 | Wayland | 2 × 1366×768 | same machine and screens as C2 |
| E | 6.6.x | Wayland (experimental) | any | – none available yet |
| N1 | 6.6.9 / 6.6.3 | X11 on Xvfb, software rendering | 1 × 1366×768 or 1920×1080 | isolated session on the development PC: behavior and main-thread cost only, no frame rates |
| N2 | 6.6.9 / 6.6.3 | Wayland nested in Xvfb, software rendering | 2 × 1280×720 (dummy monitors) | same |
| F | 6.6.9 / 6.6.3 | X11 | 1 × 1366×768 | AMD A10-9700, NVIDIA GeForce 210 on nouveau, Linux Mint 22.3 |
| F2 | 6.6.9 / 6.6.3 | X11 | 1 × 1366×768 | same machine without the GeForce: the APU's Radeon R7 on amdgpu/radeonsi |
| G | 6.8.7 / 6.8.9 | X11 | 1 × 1366×768 | same machine as F2, Linux Mint 27 final release, Mesa 26.2.4 |
| N3 | 6.8.7 / 6.8.9 | Wayland nested in Xvfb, software rendering | 2 × 1280×720 (dummy monitors) | isolated session on the machine of G: behavior only, no frame rates |

The runs one by one, with what each of them found: [history/TEST-RUNS-1.0.0.md](history/TEST-RUNS-1.0.0.md). In short, between them F and F2 passed the opening, closing, Applications, search, workspace, drag, theme, settings, stability and lightweight-mode groups on Cinnamon 6.6; G passed clicks, keys, windows, dialogs, full screen, Applications and random use on 6.8. They have no column below.

After those runs, on 2026-12-28, the corrections of the last code review (calculator separators, hooks shared with other extensions, places, usage history, workspace crossfade during a drag) were checked live on Cinnamon 6.6.9, in an isolated session on A and in the real session of the machine of F2, now on Linux Mint 22.3 again. The same day they passed on a live Cinnamon 6.8.7 too: in the real X11 session of G and in an isolated Wayland session on the same machine (N3), both followed by the clicks, keys, windows, dialogs and Applications groups, and on G also by full screen, typing in the search and a look at the screenshots. The guard of the workspace crossfade exists only on X11; on Wayland the same drag was checked without it. Frame rates were not measured again. After the UUID became `modern-overview@mykesarria`, the exact Spices package passed the same 24 checks and the clicks group in isolated sessions of 6.6.9 (X11) and 6.8.7 (X11 and Wayland), with its translations.

Last round before the submission, 2026-12-29, the exact Spices package in two real X11 sessions: the machine of F2 (Linux Mint 22.3, Cinnamon 6.6.9) and C2 (Linux Mint 27, Cinnamon 6.8.7, two monitors). On both: the 24 checks, clicks, keys, windows, dialogs, full screen, Applications, search and its menus, the wheel, switching the extension off and on 12 times (no more than 3 MiB of growth), random use, the settings window and a look at the screenshots; on C2 also dragging a window to the other monitor and back and to the next workspace. No failure of the extension, no error of it in the log and Cinnamon never restarted. Frame times agree with [PERFORMANCE.md](../PERFORMANCE.md), and on C2 this build and the previous one, alternated in one session, are in the same range. On C2 the log has five errors of Cinnamon's own Expo: `getWorkspaceName` finds no name, most likely for the thumbnail of a workspace already removed.

Later on 2026-12-29, the changes that took the pattern checker from 28 to 17 warnings (scroll views, icon lookup, translations, opening of files and addresses) passed on a live Cinnamon 6.6.9 in an isolated X11 session on A, with the Spices package. The same afternoon the Spices package with them ran in two real X11 sessions, F2 (Cinnamon 6.6.9) and C2 (Cinnamon 6.8.7, two monitors): the changed parts, clicks, keys, windows, dialogs, full screen, Applications, search and its menus, off and on 12 times and 50 s of random use, all without a failure or an error of the extension in the log; on C2 also dragging between the monitors. Compared with the build before them, alternated and with Cinnamon restarted each time, frames, processor time and memory did not differ beyond the variation between runs. On F2 memory stopped growing after the first uses: 220 MiB after 40 openings and after 100.

The same package then ran on Cinnamon 6.8.7 in real Wayland sessions, on D (two monitors) and on the machine of G: the same groups and off and on 12 times, without a failure or an error of the extension in the log. The dialogs and the random use ran on Wayland in an isolated session on the machine of D, because of the fault of Muffin with orphan dialogs listed below. Note for automatic tests: in a real Wayland session that nobody has touched since the login, Cinnamon announces no mouse or keyboard to the windows, so simulated clicks do not reach them. The first real movement of the mouse ends that.

## Not tested

- Cinnamon 6.6 on Wayland outside a nested session of this version (E). Earlier alphas were used there.
- NVIDIA with the proprietary driver, and refresh rates above 60 Hz.
- A session in a right-to-left language: the layout was checked, a translated session was not seen.
- A second monitor on AMD graphics.

## Problems of Cinnamon itself

Each was reproduced without the extension:

- 6.6: a window that closes during a workspace switch leaves the switch unfinished in Muffin, and window animations stop.
- 6.6: Expo opened again while it closes leaves a copy that blocks the screen.
- 6.6 on Wayland: Muffin aborts when the monitors change around a window that has drawn nothing yet.
- 6.8 on Wayland: when a dialog outlives its window, the session can end.
- 6.8 on Wayland with software rendering: a window that the graphics card drew can end the session, inside Mesa's software renderer (seen in the isolated session with the GTK 4 calculator, also without the extension).
- 6.8: a settings file that holds only `null` stops live changes until the extension restarts.

## Core flows

| Scenario | A | A1 | B | C | D | Simulated |
|---|---|---|---|---|---|---|
| Open / close Windows view | ✔ 2026-12-11 (30 FPS cap, documented) | ✔ 2026-12-11 | ✔ 2026-12-17 batteries | ✔ 2026-12-22 (60 FPS) | ✔ 2026-12-23 (60 FPS) | sim |
| Pre-built scene adopted on opening | ✔ 2026-12-11 | ✔ | ✔ 2026-12-14 | ✔ 2026-12-22 | ✔ 2026-12-23 | sim (`spare-scene`) |
| Apps open / close, grid scroll | ✔ 2026-12-11 | ✔ | ✔ 2026-12-17 | ✔ 2026-12-22 (60 FPS) | ✔ 2026-12-23 open and close (60 FPS) | sim |
| First Apps opening of a session | ✘ | ✘ | ✔ 2026-12-17 (140.6 → 36.9 ms) | ✘ | ✘ | sim |
| Search typing, clear, results | ✔ 2026-12-11 | ✔ | ✔ 2026-12-17 | ✔ 2026-12-22 | ✔ 2026-12-23 | sim |
| View switch Windows ↔ Apps | ✔ | ✔ | ✔ 2026-12-18 | ✔ 2026-12-22 | ✔ 2026-12-23 (60 FPS) | sim |
| Workspace switch inside Overview | ✔ 2026-12-11 | ✔ | ✔ 2026-12-17 | ✔ 2026-12-22 | ✔ 2026-12-23 | sim |
| Pointer workspace swipe | ✔ | ✔ | ✔ 2026-12-17 | ✔ 2026-12-22 | ✘ | sim |
| Touchpad gestures (6.8 tracked actions) | – | – | ✔ 2026-12-16 via API, no physical touchpad | ✔ C2 2026-12-23 via API | ✔ 2026-12-23 via API | sim. A physical touchpad was tried by the author, reported 2026-12-28 without the environment |
| Drag window within / to another workspace | ✔ again 2026-12-22, also between outputs | ✔ | ✔ 2026-12-17 | ✔ 2026-12-22 | ✔ 2026-12-23 between outputs | sim |
| Drop without flicker (X11 fix) | visual check pending | pending | – | ✘ | – | sim |
| Wallpaper dim (shader on 6.6, opacity on 6.8) | ✔ 2026-12-11 shader | ✔ | ✔ 2026-12-18 opacity + screenshot | ✔ 2026-12-22 opacity + screenshot; ✔ C2 2026-12-23 brightness measured, 0.36 | ✔ 2026-12-23 brightness measured, 0.36 | sim (`dim-backdrop`) |
| Light theme veil | ✘ | ✘ | ✘ | ✔ 2026-12-22 screenshots | ✔ 2026-12-23 screenshots | sim |
| Panel launcher and Adaptive Panel together | ✔ 2026-12-13 | ✔ | ✔ 2026-12-16 matrix 28/28 | ✘ | ✘ | sim |

## Lifecycle and stability

| Scenario | A | A1 | B | C | D | Simulated |
|---|---|---|---|---|---|---|
| Long soak (memory, actors, grabs) | – | ✔ 2026-12-13, 300 open/close only | ✔ 2026-12-18, 120 mixed rounds (30 min), flat; after the module split, 20 rounds flat | ✔ 2026-12-22 short: 14 mixed cycles, flat | ✘ | sim (`soak-regressions`, 40 mixed rounds + 10 enable cycles) |
| Module split (overview, workspace, search): no behavior change | pending | pending | ✔ 2026-12-18 battery + soak + journal clean (CHANGELOG) | ✔ C2 2026-12-23 | ✘ | sim (full suite) + method-by-method diff of the compiled runtime against alpha.57 |
| Disable / enable / reload | ✘ | ✘ | ✔ 2026-12-16 reload 4/4 | ✔ 2026-12-22 disable and enable, 7 times | ✔ 2026-12-23 20 times | sim; N1, N2 and F2 2026-12-23: switched off and on at random moments of the motion and of monitor changes, 150 rounds, the stock Overview given back whole each time |
| Disable during an animation | ✘ | ✘ | ✔ 2026-12-22 opening, closing, Windows to Apps | ✔ 2026-12-22 opening, closing, Windows to Apps | ✔ 2026-12-23 opening | sim; N1, N2 and F2 2026-12-23, same runs |
| App installed / removed while open | ✘ | ✘ | ✔ 2026-12-22 (also F2) | ✘ | ✘ | sim (`grid-catalog`) |
| Theme or wallpaper changed while open | ✘ | ✘ | ✔ 2026-12-22 | ✔ 2026-12-22, found the backdrop bug (CHANGELOG) | ✔ 2026-12-23 wallpaper | sim (wallpaper reload) |
| Monitor hot-plug while open / closed | ✘ | ✘ | ✔ 2026-12-22 size and scale only, every view | ✔ 2026-12-22 screen size only, every view; ✔ C2 2026-12-23 two monitors, through xrandr and with the cable by hand | ✔ 2026-12-23 through DisplayConfig, every view | sim; N1 (screen size) and N2 (1 ↔ 2 monitors, primary change) 2026-12-22, in every view and during opening and closing. 2026-12-22, N1 and N2 again with random actions while the monitors really change (324 changes with the final build), and the wallpaper of each monitor checked: it did not follow before (CHANGELOG) |
| Suspend / resume with Overview open | ✘ | ✘ | ✘ | ✔ C2 2026-12-23, by hand: Overview closed, the window has the focus | ✘ | N1, N2 and F2: what Cinnamon does around it (the signals, the process stopped for 2 s, the monitor event) from every view, without suspending. F2 cannot do the real one: after each suspend its PCIe port 00:02.4 floods the kernel with "PME: Spurious native interrupt" until the machine stops answering, with or without Overview |
| 30+ windows, 6+ workspaces | ✔ 2026-12-22, 39 windows, 4 workspaces (PERFORMANCE.md) | ✘ | ✘ | ✔ 2026-12-22, 37 windows, 4 workspaces (PERFORMANCE.md) | ✔ 2026-12-23 40 windows | sim (40 windows); N1 2026-12-22 with 40 windows and 6 workspaces; N1 with 100 windows and N2 with 60, the application killed at five moments; F2 with 40, 2026-12-23 |
| Screen locked while Overview is open | ✘ | ✘ | ✔ 2026-12-22 internal screen shield from 7 states, without a password | ✔ 2026-12-22 internal screen shield from 7 states, without a password; C2 2026-12-23 by hand, with the password | ✘ | N1 2026-12-22: the grab cinnamon-screensaver takes before locking succeeds from every view, with menus open, during the opening and with the longest closing time. 6.8 locks inside Cinnamon: see C |

## Input, display and accessibility

| Scenario | A | A1 | B | C | D | Simulated |
|---|---|---|---|---|---|---|
| Keyboard-only navigation | ✔ 2026-12-22, search, result menu, Esc steps | ✘ | ✔ 2026-12-22; every view and menu 2026-12-23 in a private session | ✔ 2026-12-22, search, result menu, Page Up/Down, Esc steps | ✔ 2026-12-23 every view and menu | sim (`keyboard`, `grid-navigation`) |
| Input method composition | ✘ | ✘ | ✔ 2026-12-22 IBus engine and dead keys (also F2) | ✘ | ✔ 2026-12-23 IBus engine | sim (`caret`) |
| Screen reader (Orca) | ✘ | ✘ | ✘ | ✘ | ✘ | sim; N1 2026-12-23 through the AT-SPI events Orca receives. Tried by ear by the author, reported 2026-12-28 without the environment |
| Scale 2× and fractional | ✘ | ✘ | ✔ 2026-12-22 125% at 1280×720; 2× on F2 only | ✔ 2026-12-22 2× after a Cinnamon restart; fractional untested | ✔ 2026-12-23 125% beside 100% | sim (`accessibility-scale`) |
| Right-to-left locale | ✘ | ✘ | ✘ | ✘ | ✘ | sim (swipe direction, result rows); native layout on F2 2026-12-22, N1 2026-12-23 |
| Animations disabled / lightweight mode | ✘ | ✘ | ✘ | ✔ 2026-12-22 both | ✘ | sim |

## Security review

| Area | Status |
|---|---|
| Search actions that open URLs, files and run commands (calculator, places, web) | reviewed 2026-12-22 by reading the source: no shell anywhere, only `http(s)` addresses open, a file name is never part of a command, launchers and executables found as files are not run (no default application), nothing is sent to the web before Enter, menus and labels take no markup. Found the cut address and the emoji error (CHANGELOG) |
| Settings values and schema validation | sim (`settings-values`, `settings-native`) |
| Installer and uninstaller scripts | sim (`distribution`, `installer-locale`) |

## Updating this file

Tests and native tools reach the extension through `tests/access.js` (the Overview by its actor name `cmo-overview`, classes by name wherever they live, Overview-owned objects through named helpers). `tests/access-policy.js` rejects the direct forms, so a refactor updates one file instead of every test.

Mark a cell ✔ only with the date and a pointer to where the run is recorded. When a change touches a flow, reset that row's native cells to "pending" until it is measured again on at least B and one of A/A1.
