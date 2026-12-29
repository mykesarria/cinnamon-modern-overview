# Performance records until 1.0.0

Every dated measurement of the alphas and of 1.0.0, newest first, as they were written. The current summary: [PERFORMANCE.md](../../PERFORMANCE.md).

## 2026-12-23 Mint 27 on Wayland with two monitors

Same machine and screens as the next section, Wayland session, medians of `opn.py`:

| | 5 windows: frame / missed | 14 windows: frame / missed |
|---|---:|---:|
| Open Windows | 16.7 ms / 0.4 | 16.7 ms / 0.3 |
| Windows to Applications | 16.7 ms / 0.2 | 17.0 ms / 0.3 |
| Applications to Windows | 16.8 ms / 1.0 | 17.0 ms / 1.7 |
| Close | 16.7 ms / 0.0 | 16.7 ms / 0.0 |
| Open Applications | 16.7 ms / 0.0 | 16.7 ms / 0.3 |
| Close from Applications | 16.8 ms / 1.8 | 23.0 ms / 2.0 |

The same build and hardware run Applications at 31 to 38 ms per frame on X11 with two outputs: there the session is the limit, not the extension. Search and menus: longest paint 5 to 10 ms, none over 12 ms. Memory: 18 visits 274.7 to 272.6 MiB, 20 rounds of off and on 267 to 266 MiB.

## 2026-12-23 Mint 27 on X11 with two monitors

Cinnamon 6.8.7, Muffin 6.8.9, i3-7100U with HD 620 (modesetting), two 1366x768 outputs at 60 Hz, native session, five windows unless noted.

**The wallpaper was painted twice.** `Meta.create_background_for_monitor` returns on X11 an actor with two equal layers of the root pixmap (the upper one fades a new wallpaper in). With the dim made of opacity over black both layers blend: 1 - (1 - 0.36)^2 = 0.59 of the brightness instead of 0.36, and twice the fill. The lower layer is now hidden. Per frame of the motion (medians, `gpu.py`; "GPU" is a `finish()` after the paint):

| | Paint | GPU, opening | GPU, closing | Frame, opening | Frame, closing |
|---|---:|---:|---:|---:|---:|
| Before | 4.5 ms | 15.2 ms | 16.9 ms | 18-20 ms | 17-32 ms |
| After | 3.9 ms | 11.8 ms | 11.4 ms | 17 ms | 17-20 ms |
| Stock Overview | 4.1 ms | 10.9 ms | 11.6 ms | 18-19 ms | 17 ms |

"Frame" is the median of three interleaved blocks of nine openings and closings (`stk3.py`). About every third opening still runs at 30 FPS, with the stock Overview as well: two unsynchronized outputs under one X11 screen, a limit of the session. With one monitor the opening holds 16.8 ms without missed frames.

**Applications** opens, closes and switches at 31-38 ms per frame there with a paint of 6 to 10 ms, short fades that begin with the processor in power saving, as on the AMD machine below.

**Search and menus**: longest paint of each step 6 to 11 ms, none over 12 ms. **Memory**: 18 visits 245.1 to 240.7 MiB, 30 visits 267.9 to 268.7 MiB, with the same number of actors.

## 2026-12-23 Shadows, and why Applications opens at 30 FPS on AMD

Mint 22.3, Cinnamon 6.6.9/X11, AMD A10-9700 with Radeon R7 (radeonsi), 1366x768 at 60 Hz, native session. Paint times are `before-paint` to `after-paint` of the stage.

**St blurs a CSS box-shadow on the CPU again on the first paint after every map and every new size.** A synthetic 900x600 card with a 24 px blur: 593 ms with `box-shadow`, 8 ms without, 3 ms with an image in nine parts (`border-image`). In Overview, longest paint of each step (medians):

| Step | CSS shadow | Nine parts |
|---|---:|---:|
| Results appear | 133 ms | 10-12 ms |
| Results change height | 128 ms | 11 ms |
| Menu of a result / of an application | 55 / 56 ms | 10 / 11 ms |
| End of the Windows opening, five windows | 17-19 ms | 9 ms |

The Windows opening with five windows went from 2.4 missed frames and a worst gap of 35 ms to 0.2 and 21 ms. The Clutter.Canvas that drew the entry's shadow is gone: it had to be redrawn for every size, and each of its faint layers rounded to nothing in 8 bits for weaker shadows. The images are fitted to screenshots of St's own shadows (largest difference 1 to 4 of 255 levels).

**Windows to Applications and back, opening Applications and closing from it stay at 31-33 ms per frame, and that is the machine's power saving.** These fades last 110 to 250 ms and start with the processor at 1.4 GHz (`schedutil`). With two busy loops keeping it at 3.7 GHz, the same build runs all of them at 16.7 ms with 0.2 to 0.6 missed frames. A fade frozen half way, with everything visible, also holds 60 FPS. So it is not GPU fill rate, as earlier sections suspected for this kind of machine; that conclusion stands only for the GeForce 210. No code change: single layers cost at most 2 ms, and hiding the outgoing view at once saves about one frame but looks abrupt.

**Caption reveal**: starting in the frame after the motion ends instead of in its last frame, interleaved in one session: 0.80 to 0.20, 1.00 to 0.67, 1.13 to 0.67 and 0.47 to 0.20 missed frames per opening (n 9 to 15). One caption per frame was no better.

**Memory**: 18 mixed visits (windows, menus, Applications, Search): 307.0 to 308.8 MiB on the AMD machine, 313.8 to 317.6 MiB in a private session, with the same number of actors.

## 2026-12-23 Memory and idle cost of the stability build

N1 (private X11 session, software rendering), memory read after a full GC. The monitor changes its resolution with Overview open, 160 times:

| Open windows | Before | After 40 / 80 / 120 / 160 changes | Closed again |
|---|---|---|---|
| none | 289.9 MiB | 290.9 / 290.8 / 290.9 / 290.9 | 291.0 |
| 10 | 297.4 MiB | 296.9 / 297.0 / 297.2 / 297.1 | 296.8 |

- The number of actors stays the same too (1517 and 1649). The wallpaper that now follows the monitors costs no memory.
- With Overview closed and the screen still, the extension paints nothing: 0.0 frames per second on N1 and N2, 0.2 on the AMD machine (the clock).
- Soak, 30 mixed rounds (5.5 minutes) with eight windows open, no errors and no grab left: AMD (F2) 347.8 → 350.0 MiB, 647 Overview actors from round 12 to the end; N1 262.8 → 263.1 MiB, 706 actors.
- N2 (nested Wayland) grows about 12 MiB per monitor change without the extension: each change leaks the framebuffers of Muffin's nested backend. A log of the large blocks shows that nothing else stays with Overview open. Do not leave that session running through long monitor tests.

## 2026-12-22 Cinnamon 6.8 Wayland and long AMD soak with the typing and theme fixes

- Mint 27 (B: i3-7100U, HD 620, Wayland, 1366×768): Windows opens and closes at 60 FPS (median 16.6–16.9 ms per frame). The first opening of the session takes 33 ms in the call, the next ones 10–14 ms. Windows → Apps: 37 ms in the call, median 18.4 ms per frame. Soak: 301.0 → 300.4 MiB.
- AMD (F2: A10-9700, Radeon R7, X11, 1366×768): 543 mixed cycles in 12 minutes, 307.8 MiB after the first minute, 311–313.5 MiB from then on; file descriptors and actors constant.


## First runs on Mint 22.3 with an old discrete GPU, 2026-12-21

Native, new test machine: AMD A10-9700, NVIDIA GeForce 210 (GT218) driving the display through nouveau, Linux Mint 22.3, Cinnamon 6.6.9 / Muffin 6.6.3, X11, 1366×768, six windows. The slowest GPU measured so far.

- **Apps opening and closing run at about 30 FPS** (32–33 and 35 ms per frame) with almost no JS. It is fill rate: the crossfade paints the live desktop (wallpaper, desktop icons, windows) and, blended over it, the Overview wallpaper, tint and grid. Hiding layers one at a time (grid, backdrop, tint, search bar, desktop icons, windows, wallpaper) changed nothing; hiding the whole desktop, or backdrop and grid together, returned to 17–20 ms. A still Apps view redraws at 60 FPS.
- **Lightweight mode did not help there**: it only replaced the backdrop of the Windows view. It now keeps one opaque backdrop through the Apps and Search transitions while the content fades: 32 → 17 ms per frame opening, 35 → 19 ms closing. The normal mode keeps its crossfade and stays at about 30 FPS on this GPU: recommend lightweight mode for such hardware.
- **Opening Windows** measured every caption in its first frame, although the scene was pre-built (12–17 ms of 40–60). The spare now measures one window per idle after it is built. Same-session A/B, 12 openings each, median `show()`: 48.6 → 39.5 ms here, 21.1 → 16.5 ms on Mint 27 (three windows).
- **Workspace changes have one frame of 45–55 ms** in `_swipeScrollEnd`. That is `Meta.Workspace.activate()`: it takes 36–60 ms with Overview closed too (5–20 ms on Mint 27). Not the extension's.
- 20-round soak: no errors, modal 0, Overview actors 657 after warm-up, RSS 287.3 → 288.7 MiB.
- On Cinnamon 6.6 `ReloadXlet` kept the old modules: a comparison made after it measured the old code. Restart Cinnamon and check that the new methods exist before measuring.

Raw data: battery before (`benchmarks/native/mint223-gt218-battery-before-2026-12-21.json`), battery after (`benchmarks/native/mint223-gt218-battery-after-2026-12-21.json`), soak (`benchmarks/native/mint223-gt218-soak20-2026-12-21.json`).


## 2026-12-22 First runs on AMD graphics (native, Cinnamon 6.6.9/X11)

The same A10-9700 machine without the GeForce: Radeon R7 (carrizo) on amdgpu/radeonsi, Mesa 25.2.8, Linux Mint 22.3, one 1366×768@60 output, light theme.

| Case | Call | Frame interval, median |
|---|---|---|
| Open / close Windows, 5 windows | 23–45 / 7–9 ms | 17–18 / 17–18 ms |
| Windows → Apps | 13 ms, whole grid painted after 28 ms | 33 ms, also in lightweight mode |
| Grid scroll, continuous | – | 17.5 ms, paint 7.6 ms (33 ms on the GeForce 210) |
| Open / close, 37 windows | 51–69 / 21–35 ms | 34–41 / 18–33 ms |

- Changing workspace with 36 windows holds the main loop 147–189 ms here too, with Overview open or closed: it is `Meta.Workspace.activate()` on this CPU, not the GPU and not the extension (8 ms).
- Lightweight and normal mode open equally fast (interleaved: 36–58 and 36–64 ms). A run that measures all of one mode first shows a false difference.
- Soak: 14 mixed cycles and four disable/enable rounds, RSS 329.9 → 326.1 MiB, no errors.


## 2026-12-22 Second runs on the GeForce 210 (native, Cinnamon 6.6.9/X11)

AMD A10-9700, GeForce 210 on nouveau, Linux Mint 22.3, one 1366×768 output, light theme. `after-paint` intervals read through `org.Cinnamon.Eval`.

| Case | Call | Frame interval, median |
|---|---|---|
| Open / close Windows, 4 test windows | 30–33 / 5–6 ms | 17 / 17 ms |
| Windows → Apps | 10.8 ms, whole grid painted after 26 ms | 31–34 ms (GPU fill rate, as on 2026-12-21) |
| Grid scroll, continuous | – | 33 ms, paint 11 ms |
| Open / close, 36 windows | 53–71 / 15–16 ms | 51–56 / 18–28 ms |
| Close from Apps, normal / lightweight | 3–6 / 5–8 ms | 33–34 / 17 ms |

- **Changing workspace with 36 windows holds the main loop for 140–260 ms, and it is not the extension.** `Meta.Workspace.activate()` takes 155–226 ms with Overview closed and 169–175 ms with it open; the methods of WorkspacesView account for 7 ms.
- Soak: 14 mixed cycles and four disable/enable rounds, RSS 295.2 → 295.3 MiB, no errors in the session log.


## 2026-12-22 First runs on Cinnamon 6.8 with X11 (native, Linux Mint 27)

Positivo Master A2100: i3-7100U, HD 620, 3.7 GB RAM, one 1366×768@60 output, Linux Mint 27 final release, Cinnamon 6.8.7 / Muffin 6.8.9, X11 session. `after-paint` intervals read through `org.Cinnamon.Eval`; medians of three openings.

| Case | Call | Frame interval, median |
|---|---|---|
| Open / close Windows, about 5 windows | 14–32 / 3–6 ms | 17 / 17 ms |
| Windows → Apps | 6.5 ms, whole grid painted after 15.5 ms | 18 ms |
| Grid scroll, a wheel notch every 16 ms | – | 17 ms, paint 3 ms |
| Open / close, 37 windows | 26–35 / 12–30 ms | 27–35 / 17 ms |
| Lightweight mode, open / close | 25–33 / 5–10 ms | 17 / 17 ms |

- With one output this session presents at 60 FPS; the 30 FPS cap recorded on the two-output X11 development PC does not appear.
- Soak: 14 mixed cycles and four disable/enable rounds, RSS 246.7 → 245.5 MiB, no errors in the session log.
- A wheel test that sends a notch every 40 ms reports 40 ms between frames: that is the input, not the grid.


## 2026-12-22 Many windows on two outputs (native, Cinnamon 6.6.9/X11)

Dell Latitude 3440, two 1920×1080@60 outputs, 3 real plus 36 GTK test windows, an accessibility client connected. `after-paint` intervals and stage phases read through `org.Cinnamon.Eval`.

| Case | Call | Frame interval, median |
|---|---|---|
| Open / close, 3 windows | 32–36 / 18–21 ms | 30–35 / 30–42 ms |
| Open / close, 39 windows | 40–67 / 26–31 ms | 48–60 / 39–52 ms |
| Windows → Apps, 3 windows | 16 ms (32–41 before the paced reveal) | – |
| Dragging a preview, also between outputs and workspaces | – | 33 ms |

With 39 windows a frame costs 13–17 ms of CPU paint (previews 6, captions 3, everything else 4) and under 1 ms of layout; the rest is the GPU and the vblank wait. The intervals stay at multiples of 16.7 ms, the two-output X11 presentation limit recorded on 2026-12-11. Clipping each preview once instead of twice, or not at all, did not change the paint time, so both clips stay.

## Idle prefetch after the first Apps opening on Cinnamon 6.8 Wayland, 2026-12-21

Native, Mint 27 test machine, extension reloaded before each of three runs, Apps opened three times per run. A 3 ms high-priority timer recorded every period in which the main loop was held for more than 10 ms, next to the duration of each prefetch step.

- The "340 ms frame" reported on 2026-12-18 was a misreading of the frame probe. Its `layout` column runs from the first `before-update` to the next `before-paint`; Muffin also runs updates that paint nothing, so on a still screen the column counts idle time. The other openings had the same gap (163–348 ms) with almost no JS. `layout` and `gap` say nothing about work once motion has ended; use a main-loop stall probe there.
- What did happen, only on the first opening: about 350 ms after it, `_prefetchRow()` built a whole row of ten new icons in one callback, holding the main loop for 30–38 ms (27–35 ms in the row), then 12–14 and 5 ms for the next two rows. That is two missed frames if scrolling or closing starts at that moment.
- A prefetch step now stops after 5 ms and the next idle continues the row: longest step 6.2, 9.1 and 8.2 ms in the three runs. Raw data, after (`benchmarks/native/mint27-apps-prefetch-slices-2026-12-21.json`)

## Search typing cost on Cinnamon 6.8 Wayland, 2026-12-18

Native, Mint 27 test machine (Cinnamon 6.8.7, Wayland, 1366×768). Per-key profile: each `SearchResults.search()` call of four typed words (32 keys: "firefox", "terminal", "arquivos", "configura"), with the work of its callees attributed to the key, before and after the incremental app matching (CHANGELOG, Unreleased).

- App matching (`findAppMatches`): 65 → 47 ms over the 32 keys; on long words 2.5–4.5 → about 1 ms per key. The first key of a word still scans the whole catalog (1–6 ms).
- Whole `search()` call: median 6.6 → 5.7 ms per key, total 290 → 274 ms. The first one or two keys of a word stay the most expensive (12–32 ms): they bind rows to other apps and point their icons at new textures, and the first key that matches a place builds its row (about 8 ms).
- 13-scenario battery, worst-frame extension JS of the first run / median of the other four: `search_type` 58.2–66.8 / 32.7–35.0 ms in the two batteries before → 46.0 / 29.1 ms. Other scenarios within run-to-run spread. Raw data (`benchmarks/native/mint27-battery-search-incremental-2026-12-18.json`)

Correction, 2026-12-21: this section first reported a 340 ms frame after the first Applications opening. There is none; see the next section.

## Mixed-use soak on Cinnamon 6.8 Wayland, 2026-12-18

Native, Mint 27 test machine (Cinnamon 6.8.7, Muffin 6.8.9, Wayland, 1366×768, 4 workspaces), `tools/soak.py --rounds 120 --checkpoint 10`. Each round opens and closes Windows, opens Apps and scrolls the grid, types and clears a search, switches to Apps and back, switches workspace and back, and reverses an opening twice: about 720 openings, 120 searches and 240 view switches in 30 minutes. A GC ran before every checkpoint.

- No error caught by the driver, no JS error or warning from the extension in the journal.
- Overview actors 630 and stage actors 3579 at every checkpoint after the first ten rounds (the first checkpoint, 491 and 3408, is before the launcher and search were built).
- `Main.modalCount` 0 at every checkpoint.
- Cinnamon RSS after GC 241.3 → 244.1 MiB over 110 rounds, highest 245.1 at round 100 and lower after it: no steady growth.

The first run reported a modal grab after every round: the driver checked right after calling `hide()`, which keeps the grab until the close finishes. The driver now checks after the close settles; a 3-round rerun reported none. Raw data (`benchmarks/native/mint27-soak120-2026-12-18.json`)

## First Apps opening and search keystroke on Cinnamon 6.8 Wayland, 2026-12-17

Linux Mint 27 test machine (Cinnamon 6.8.7, Muffin 6.8.9, i3-7100U), fresh session per run, worst-frame extension JS (sum of wrapped JS self time) from `scenrun.py`.

- First Apps opening of a session: 140.6 ms before the launcher warm-up, 36.9 ms after it (opening frame). Two findings made the warm-up pay off: a never-mapped label reports a stale height (23 px instead of 16 px), which made the grid switch from 8 to 10 columns and rebuild twice; and St loads an icon texture only once the icon's style is resolved, so prepared buttons now resolve it while hidden (about 0.7 ms per cold icon).
- An app grid prefetch still runs several one-row idle callbacks back to back after the opening settles (80–100 ms of JS before the next painted frame). Nothing is painted in that interval (frame gap 280–360 ms), so it only delays input that arrives then. Left as is.
- First keystroke of each search: 28–38 ms. Per row, rebinding costs about 1.1 ms of native setters (icon `gicon` 0.4–0.5, name 0.2–0.5, description 0.2); the icon-existence check is already cached. Keeping pooled rows parented instead of re-adding them would save about 1 ms (re-adding six rows 1.3–1.5 ms, hiding and showing them in place 0.3 ms). Not done.
- First search of a session: `_applyViewMode` spends 24–32 ms of self time when the search panel is mapped for the first time (about 4 ms afterwards). Resolving the panel's styles and measuring its labels while hidden (6.4 ms in idle) did not change it (32.5 ms), so the cost is not style resolution or font loading. Its source is still unknown; it is paid once per login.

## Cinnamon 6.8 Wayland on weak hardware: paced caption reveal, 2026-12-14

Native, Linux Mint 27 "Adrien", Cinnamon 6.8.6 Wayland session, Intel i3-7100U (2C/4T), 3.7 GB RAM, HD 620, one 1366×768@60 output. 7 native Wayland windows (2 Nemo, Xed, terminal, calculator, Firefox, welcome). Tools: `tools/frame-probe.js` + `run-baseline.sh` (here with 3.5 s between close and reopen so the pre-built scene is ready), plus a per-frame profiler that wraps every Modern Overview prototype method and attributes self time to the frame it ran in. On 6.8 the Overview group lives in `Main.switcherGroup`, not `global.overlay_group`.

- Baseline: Wayland paints the animation at a true 60 FPS, and closing never missed vsync, even with 4 busy CPU threads. One 1-window opening frame at 30–55 ms. With 7 windows the pre-built scene was adopted 10/10 times and cut synchronous opening JS under load from 53.2 to 32.3 ms.
- The remaining slow opening frame fell at 310–335 ms, when every caption, border and close button is revealed (`_setCaptionVisible`, `fadeIn`, `_syncStyleMetrics`: 12–22 ms of extension JS in that frame). Isolation with live monkeypatches, 8 openings each: suppressing captions removed that frame, while making the search/view-switcher reveal instant did not. Precomputing styles on the hidden spare cut the JS in that frame to 0, but it stayed at 27–40 ms: the native first map/paint is the cost. Revealing one caption per painted frame removed the slow frames there.
- Shipped: a budgeted reveal queue (4 ms per frame, at least ⌈n/8⌉ captions per frame, top window first). A/B on the same machine and windows, 12 openings each:

| scenario | sync JS | 1st paint | worst Δ | missed vsync |
|---|---|---|---|---|
| idle, before | 14.4 ms | 20.9 ms | 32.2 ms | 1 |
| idle, after | 13.4 ms | 18.1 ms | 24.3 ms | 0 |
| 4 busy threads, before | 35.0 ms | 43.9 ms | 30.5 ms | 2 |
| 4 busy threads, after | 26.5 ms | 36.8 ms | 28.0 ms | 1 |

The early 26–30 ms frames at 45–60 ms of the opening carry no extension JS: they are the compositor and GPU starting the zoom on this hardware. 150–250 ms gaps after ≈550 ms are an idle stage after the animation ended, not stalls.

## Dual-output X11 frame cap is a platform limitation, 2026-12-14

Native, Cinnamon 6.6.9/X11 after a fresh login, Intel RPL-U (modesetting + glamor, DRI3), eDP-1 and HDMI-1 both 1920×1080@60 forming one 3840×1080 screen. A test actor (80×80 px, linear 2 s move on `uiGroup`) was timed with stage `after-paint`. With a browser video playing on the other output, it painted at 30.0–30.5 FPS: 33 ms median between paints, with paint itself taking 4–6 ms (`before-paint → after-paint`) and the main thread idle for the rest. A second run in the same conditions gave 39–40 FPS with irregular intervals (20–30 ms, peaks of 45–68 ms). The two outputs run at 60 Hz with different pixel clocks (146.5 and 148.5 MHz), so their vblanks drift relative to each other.

This matches the 2026-12-11 layer ladder. A redraw whose damage covers most of the 3840×1080 stage is presented by a flip on both CRTCs and loses every other vblank. A small damage area is a blit and can hold 60 FPS. Other clients redrawing on the second output (video, a scrolling browser) widen the damage area, so the cadence of any Cinnamon animation depends on what else is moving on screen, not only on Overview. None of this is main-thread or extension work.

Policy: this is treated as a real X11/Muffin presentation limitation. Modern Overview does not ask users to change Xorg options (`AsyncFlipSecondaries` would trade it for tearing on one output) or other system settings. The extension's own levers remain cheap full-stage layers during motion and little synchronous work at the edges of a transition (pre-built scene, deferred controls). A 33 ms cadence doubles the visible cost of any frame that misses its budget.

## 0.20.0-alpha.57 live soak, idle and frame checks, 2026-12-13

Native, Cinnamon 6.6.9/X11, single output (eDP-1 1920×1080@60), 3 windows, alpha.57 installed. Raw data in `benchmarks/native/alpha57-*-2026-12-13.*`.

- **Soak, 300 open/close cycles** driven inside Cinnamon (open, settle, 150 ms, close, settle, 250 ms), GC + sample every 50 cycles: no error, every close released the modal grab (`modalCount` 0). Overview actors constant (29 in `overlay_group` at every checkpoint after warm-up), shell stage actor count flat (3718 → 3658, the drop is outside Overview). Cinnamon RSS after GC 316.4 → 318.5 → 320.6 → 323.8 → 325.1 → 321.5 → 324.4 MiB: +8 MiB over 300 cycles and not monotonic (fell between 200 and 250), so no per-cycle leak is visible; a longer run would be needed to rule out a slow GJS heap drift. Settle time open 318 ms median / 388 p95 / 782 max, close 322 / 419 / 722.
- **Closed-Overview CPU, spare A/B** (60 s each, a tooltip-type popup mapped every 2.5 s): alpha.56 logic (emulated) rebuilt the pre-built scene 24 times, alpha.57 0 times (24 signature checks). Process CPU 16.0/16.1 % vs 15.7/15.4 %, baseline without popups 16.2 %: with 3 windows a rebuild costs ≈8 ms, so the saving is below the noise here and scales with the window count. The ≈16 % idle baseline is compositing other clients (≈12 stage paints/s while the Claude desktop app streamed); Modern Overview keeps no timer while closed.
- **Frame probe, 20 cycles** (`tools/run-baseline.sh`): inside the animation both opening and closing paint at a 16.7 ms median (60 FPS; single output, so the dual-output 30 FPS full-redraw cap does not apply). Opening: 19.5 ms sync JS, first paint 29 ms, one 35–57 ms frame at ≈415 ms when captions/borders are revealed (`_showDone`). Closing: 19.6 ms sync JS, first paint 29 ms. The tool's close `worst Δ` (67 ms) and `dropped~` (7) are idle-desktop paint gaps after the close has finished, not animation stalls.
- **Close handoff profile, 12 cycles**: `_hideDone` 3.2 ms, window-group restore 0.1 ms, deferred teardown 1.6 ms, spare rebuild 8.4 ms (1.5 s later). `_completePanelRelease` 22.8 ms, of which 21 ms are other listeners of `Main.overview` `'hidden'`. Per-listener timing: Adaptive Panel runs a full `syncShellView()` restyle on both `'hiding'` (19.9 ms median, 28 max, in the first close frame) and `'hidden'` (18.7 ms, 22 max). That extension, not Modern Overview, accounts for the slow first close frame and one missed vsync at the handoff.

## Apps, Search and workspace-switch measurements, 2026-12-11

Native, single output this time (HDMI-1 was physically disconnected: 1920×1080@60, eDP-1 only; two maximized windows plus desktop). Format: sync JS / first paint / median / worst paint interval.

- **Apps open** from the desktop: 11–18 ms / ~30 ms / 33 ms / 39–56 ms (30 FPS); first open after a shell restart 169 ms of JS (launcher build). **Apps close**: first paint after 88–113 ms, then 30 ms intervals.
- **Grid scroll** (adjustment ease, one page): 33 ms median, worst 36–86 ms; CPU paint 7–12 ms per frame. Hiding the wallpaper or tint changes nothing; hiding `global.window_group` gives 17–19 ms in 3/4 runs. The live windows stay mapped under the opaque Apps backdrop (`window_group.visible === true`) and are painted every frame.
- **Open/close hitch (all views)**: the first close frame spends 57–119 ms in paint even with animations disabled; main-thread CPU +110 ms over 150 ms. gdb sampling: `st_widget_set_style` from JS on the panel (`Adaptive Panel/styleEngine.js`: background colour, radii, `box-shadow`) → `notify_children_of_style_change` over every applet (icon reloads through the GTK icon theme) and `_st_create_shadow_pipeline` → `blur_pixels` (CPU shadow blur, twice through `st_theme_node_transition`). Not Modern Overview's own shadows (disabling them changes nothing), not unredirect, not offscreen redirects.
- **Search typing**: 0.5–2 ms JS per keystroke, echo painted in 3–15 ms; result updates ~100 ms later (debounce). Clearing back to Windows: 8–10 ms JS, 17 ms frames (one 67–103 ms frame on the first clear only).
- **Workspace switch inside Overview**: 17 ms median; 10–18 ms sync JS (33 ms the first time) and occasional 57–99 ms gaps between frames; gdb shows no dominant JS path (spread, some GJS GC).
- **After hiding covered windows in Apps/Search** (`_showDone` → `_hideDesktopWindowGroup`). Single runs are noisy (other apps' GPU use, e.g. a streaming browser/Electron window, moves results between 17 and 33 ms), so compare interleaved A/B only. Grid scroll, 10 runs each: hidden 8/10 at 60 FPS (median 18 ms), windows mapped 0/10 (33 ms), icons hidden 10/10, rows offscreen-redirected 7/10 (no gain, not adopted). Later pass: scroll 12/12 at 17 ms; Apps open 8/10 (first paint ~30 ms, 10–19 ms JS), Apps close 10/10 after a ~75–90 ms first frame (adaptive-panel restyle). Background `offscreen_redirect` off during the fade: 9/10 vs 8/10, within noise, not adopted. Icons are already native 64×64 `St.ImageContent`; 117 tiles are all mapped (1.6 pages), so culling would save little.
- Refresh rate: animations are time-based (`ease`, `Clutter.Timeline`); no 60 Hz constant in the frame path.

## Per-frame cost investigation, 2026-12-11

**Backdrop during motion.** Ablations on the live dual-output session (6 maximized windows, three stacked per monitor): wallpaper+tint 33 ms; wallpaper only (tint at the end) 26–34 ms; one opaque colour fill 18–32 ms (looked like a cut to a screenshot, worse on light wallpapers; withdrawn); nothing behind the clones 17 ms (black); clones hidden 17 ms. `ClutterStage:background-color` is not painted by Muffin and `X11BackgroundActor:dim-factor` has no visible effect. Per-monitor `Meta.BackgroundActor` with shader brightness/vignette animated by a `Clutter.Timeline` (GNOME Shell's approach): 17 ms in 8/8 runs in the probe, shipped version 16–19 ms in 11/12 openings, closing 17–19 ms in 7/12 (veil exit overlaps the first clone frames). Final version (dark themes keep the dim as the Windows look, no veil; light veil exit 70 ms): opening 17–20 ms in 10/12, closing 17–18 ms in 9/12; x11grab shows the background mean constant from the end of the motion on. The tint/dim swap (Apps ↔ Windows, light themes) uses b(α)·(1−vα) interpolated linearly between b0 and 1−v; static captures at α = 0…1 and an x11grab sequence show the background mean flat within ±2 levels.

**Single-output confirmation.** Same session, HDMI-1 disabled with `xrandr` (stage 1920×1080), 8 runs each: Overview opening 33 ms → 17–18 ms between paints (9–10 → 14–18 paints in 350 ms; one outlier at 33 ms), closing 34 → 17 ms, full-stage fade 33 → 17 ms. With both outputs restored the original layout (HDMI-1 at 0,0; eDP-1 primary at 1920,0) was reapplied. The 30 FPS cap is a property of full-stage redraws on this dual-output X11 configuration.

Native, same machine (Intel RPL-U, modesetting+glamor, two 1920×1080@60 outputs forming one 3840×1080 X11 screen). Main-thread work per Overview frame is ≈5 ms (update ≈0.2 ms, paint/submit ≈4.7 ms) while paints arrive every ≈33 ms, so the 30 FPS cadence is not JavaScript or layout. During the opening only a handful of `queue-relayout` occur (first frame); clones already animate translation/scale, never x/y. Controls outside Overview: any animation whose damage covers ≳75% of the 3840×1080 stage drops to 30 FPS (3000×1080 fade: 33 ms; 2400×1080: 17 ms; one monitor: 17 ms), but a full-stage fade with `window_group` hidden runs at 60. Layer ladder with the live desktop hidden, full-stage fade plus N layers: 2 solid → 60, 4 solid → 30; 1 X11 wallpaper → 60, 2 → 30, 6 → 20. The full-redraw path therefore has a budget of only ≈3 simple full-stage layers; X11 pixmap textures cost about two. Overview ablation: hiding the wallpaper+tint backdrop gives ≈18 ms (≈55 FPS); an opaque single-colour backdrop ≈27–30 ms; offscreen caching of the backdrop, direct window textures and disabled mipmaps change nothing. Xorg reports `AsyncFlipSecondaries: disabled`; full redraws flip both CRTCs, whereas partial redraws are blits, which fits the observed cliff. The fix shipped is a GNOME-style shader-dimmed wallpaper during motion (see below). Xorg options such as `AsyncFlipSecondaries` are deliberately not required or recommended: Modern Overview must not depend on system configuration, so the remaining cap is documented as an X11 limitation (see 2026-12-14).

## Native frame-time baseline and pre-built Windows scene, 2026-12-11

First native (not simulated) measurements, taken with `tools/frame-probe.js` (stage `after-paint` intervals via `org.Cinnamon.Eval`), `tools/run-baseline.sh` and `tools/analyze.py` on Cinnamon 6.6.9/X11, Intel RPL-U, two 1920×1080@60 Hz monitors, 6 windows. Findings: a trivial actor animates at a clean 60 FPS, but the Overview opening and the native Cinnamon Expo both present at ≈30 FPS (≈33 ms between paints); the main thread spends ≈19 ms of CPU per animation frame, so frames miss vsync. `overview-lightweight`, disabling live previews and forcing a higher GPU clock did not change this. Phase timing of a warm opening: `WorkspacesView` construction 13.6 ms (overlays 7.1, clones 2.9), `showing` listeners + `zoomToOverview` 10.4 ms, modal grab 3.7 ms.

The pre-built scene removes construction from the opening path. Same-session A/B, 10 openings each: synchronous opening JS 37.5 → 24.9 ms (−34%), first painted frame 48.5 → 38.6 ms. Against the earlier baseline under 12 busy CPU threads: 53.2 → 32.2 ms. Cold first opening after a shell restart: 55.1 → 48.7 ms. The per-frame cost, and therefore the ≈30 FPS cadence, is unchanged and is the next target. Closing first-paint latency was ≈72 ms with and without the spare in the same session (≈14 ms earlier the same day), so it is session state, not this change.

## Audit measurement correction, 2026-10-09

The general Grid/Search benchmark now advances past the 100 ms search debounce and asserts that results rendered. Its previous zero typing/burst counters measured scheduling and cancellation before rendering, so they cannot support claims about search-rendering cost. With the corrected method and 600 apps, current typing and burst each create 28 simulated actors and perform 11 style writes and 2 easings. These are work counters, not native time or FPS; comparing them with the old zeros would be invalid.

Audit fixes preserve the approved motion profile. Completion fallbacks read remaining native transition time, already adjusted by Cinnamon, then add the existing 120 ms grace. Panel records are pruned on reconstruction, catalog changes reuse the search debounce, and menus wait for native closing completion. No periodic task or per-frame JavaScript was added. The proposed per-layout metric snapshot remains unapplied until its benefit is measured.

## Unreleased filesystem-scan allocation reduction, 2026-09-23

The current source defers `Gio.File.get_child()` and `time::modified` reads
until a filename matches or a directory must be traversed. A regression
with one nonmatch, one match and one directory verifies only the latter two
materialize child objects and only the match reads modification metadata.
`npm run validate` passes. This is a bounded-work improvement in the
simulated Cinnamon runtime, not a measured native RSS/CPU improvement; the
compiled patch is not installed in the live Cinnamon session. The alpha.56
native memory baseline and provider-isolation results are in
`benchmarks/native/RESULTS-2026-09-23.md`.

## 0.20.0-alpha.56 search-lifecycle cost check, 2026-09-22

Alpha.56 adds lifecycle ownership around an already-existing asynchronous directory enumerator and does not add work to the normal animation/render path. The active enumerator is a single reference; idempotent close tracking uses a `WeakSet`, so it does not retain completed Gio objects. Deadline/cancel paths perform one asynchronous close at `GLib.PRIORITY_LOW`. The existing first-search slice budget remains unchanged: at most eight `FileInfo` entries and approximately 1.5 ms per compositor-thread scoring slice, with adaptive overall search budgets up to 420 ms. No polling, synchronous directory close or per-frame JavaScript was added.

## 0.20.0-alpha.55 DND handoff cost check, 2026-09-22

Alpha.55 changes only DND destination classification and per-preview chrome ownership. It adds a weak MetaWindow identity set with no polling/timer and removes the transferred clone's synthetic grow/move transition. Alpha.54 and alpha.55 produce byte-for-byte identical simulated Grid/Search, fluidity and first-search benchmark outputs. Ten close/reopen cycles remain `120/120/50/100` (created/destroyed/styles/eases); the 12-window resize burst remains one layout/one focus refresh; the synthetic filesystem first-slice budget is unchanged. These are deterministic harness work counters, not native Muffin FPS/frame-time measurements.

## 0.20.0-alpha.54 first-search/main-thread budget check, 2026-09-22

Alpha.54 keeps the alpha.53 motion timings and general simulated allocation/work counters unchanged. The normal 600-app benchmark and fluidity benchmark differ only in their runtime label when alpha.53 and alpha.54 are compared. The new first-filesystem-search benchmark isolates work that happens after asynchronous Gio enumeration returns a `FileInfo[]`: under a synthetic 0.8 ms metadata cost per item, alpha.53 scores all 24 items in one callback (24 reads / 19.2 ms synthetic work / no yield), while alpha.54 scores 2 items (1.6 ms synthetic work) and schedules the remainder at `GLib.PRIORITY_LOW`. Production slices are capped at both 8 entries and approximately 1.5 ms. These figures are deterministic synthetic work proxies, not native wall-clock latency, Muffin frame time or FPS. The goal is to bound compositor-thread occupancy, not claim a measured 12× real-world speedup.

The overlay/DND fixes add no polling or frame callbacks: window chrome is withheld while the existing layout animation owns geometry; successful DND restores Cinnamon's saved drag geometry once; destination clones are staged transparent before normal relayout.

## 0.20.0-alpha.53 cleanup/stability cost check, 2026-09-22

Alpha.53 deliberately changes maintenance structure rather than the motion or rendering workload. The exact alpha.52 motion constants are regression-pinned. Alpha.52 and alpha.53 produce byte-for-byte identical simulated benchmark output: first 600-app Grid open remains `410/144/3` (created/styles/eases), repeated switching `0/80/60`, typing and burst `0/0/0`; ten complete close/reopen cycles remain `120/120/50/100`, and resize/restack/workspace counters are unchanged. Centralizing lifecycle cleanup removed roughly forty duplicated defensive catch sites from runtime sources without introducing polling, new timeouts or per-frame JavaScript. The installed extension footprint is also smaller because the installer no longer copies tests/validators/package docs: the measured clean install changed from about 793 KB for the alpha.52 full-runtime copy to about 492 KB for the alpha.53 runtime allowlist (roughly 38% less on-disk payload). This disk reduction is not a RAM/FPS claim. All counters here are simulated harness work, not native Muffin frame-time measurements.

## 0.20.0-alpha.52 compositor/layout cost check, 2026-09-22

Phase 52 adds no polling or per-frame JavaScript. Background selection runs once when the Overview scene is built; `global.window_group` changes only at window-handoff boundaries; layout freeze is a boolean guard on already-existing relayout callbacks. The new KWin-style envelope checks and SemVer gate are validation-only. Alpha51 and alpha.52 produce byte-for-byte identical simulated benchmark output: first 600-app Grid open remains `410/144/3` (created/styles/eases), repeated switching `0/80/60`, typing and burst `0/0/0`; ten complete close/reopen cycles remain `120/120/50/100`, and resize/restack/workspace counters are unchanged. These counters measure allocation/work in the harness and are not native Muffin frame-time or FPS measurements.

## alpha51-escape-keycycle1 input-cost check, 2026-09-22

Alpha51 removes one legacy `key-release-event` close handler from WorkspacesView and adds no runtime work. Escape is already classified by the existing Overview key-press/capture path. There is no new timer, signal, animation, actor, polling source or allocation in steady state. Alpha50 and alpha51 Grid/Search benchmark outputs are byte-for-byte identical (`410/144/3` on first Grid open, `0/80/60` on repeated switching, typing/burst zero), and the fluidity benchmark is also byte-for-byte identical (`120/120/50/100` over ten complete close/reopen cycles, with resize/restack/workspace counters unchanged). Native validation should focus on the exact physical press/release sequence rather than FPS.

## alpha50-escape-routing1 input-cost check, 2026-09-22

The alpha50 change adds no periodic work. It moves hierarchical Escape classification into an already-existing stage capture handler and keeps the stage key handler as a fallback. Alpha49 and alpha50 Grid/Search plus fluidity benchmark outputs are byte-for-byte identical: first Grid open remains `410/144/3` (created/styles/eases), repeated switching `0/80/60`, typing/burst zero; ten close/reopen cycles remain `120/120/50/100` (created/destroyed/styles/eases). These are simulated work counters, not native FPS measurements.

## alpha49-search-escape1 interaction-cost check, 2026-09-22

The Escape fix adds no polling, timers, providers, actors or background work. It reuses `_viewBeforeSearch` and existing cancellation paths. Alpha48 and alpha49 produce byte-identical simulated 600-app Grid/Search and fluidity benchmark outputs: first Grid open remains `410/144/3` (created/style writes/eases), repeated switching `0/80/60`, typing/burst `0/0/0`; the close/reopen, resize, restack and workspace counters are also unchanged. These are deterministic simulated work counters, not native FPS measurements.

## alpha48-input-routing1 corrective cost check, 2026-09-22

Alpha48 only separates native action classification from the existing close implementation. It adds no actor, signal, timer, animation, polling source, search work or compositor effect. The alpha47 immediate-close timing and hover timings are unchanged. Re-running alpha47 and alpha48 produced byte-for-byte identical benchmark outputs: first Grid open `410/144/3` (created/style writes/eases), repeated switching `0/80/60`, typing and burst `0/0/0`; the complete-close/reopen, resize, layout, restack and workspace fluidity counters are also unchanged. These are simulated work counters, not native FPS/frame-time measurements.

## alpha47-interaction-latency1 latency-cost check, 2026-09-21

The alpha47 pass removes work rather than adding it: the stable-open 300 ms activation timeout is gone, and the 90 ms hover-leave timeout becomes a one-shot idle that is cancelled on re-entry. Focus-border removal is synchronous; only the already-existing close-button/icon native easings remain, shortened to 32/45/50 ms. No polling, frame callback, actor, signal, worker or new dependency is introduced. Alpha46 and alpha47 produce byte-for-byte identical simulated Grid/Search and fluidity benchmark output: first Grid open remains `410/144/3` (created/styles/eases), repeated switching `0/80/60`, typing/burst `0/0/0`, ten complete close/reopen cycles `120/120/50/100`, and resize/restack/workspace counters are unchanged. These are simulated work measurements, not native input latency or FPS.

## alpha46-responsive-rc1 responsiveness-cost check, 2026-09-18

The search readiness change removes one competing surface timer and lowers result debounce from 160 to 100 ms; icon validation adds only a bounded in-memory boolean map and one GtkIconTheme `changed` signal for the enabled-extension lifetime. The panel handoff adds a one-shot `after-paint` handler only while a close is completing, plus a 48 ms safety timeout that is cancelled by the paint. No polling or per-frame JavaScript is introduced. Alpha45 and alpha46 produce byte-for-byte identical simulated 600-app Grid/Search allocation/work benchmark output (`410/144/3` first open, `0/80/60` repeated switching, typing/burst `0/0/0`) and identical fluidity work counters. These are work counters, not native FPS or input-latency measurements.

## alpha45-aligned-layout1 layout-cost check, 2026-09-17

Alpha45 adds only one synchronous row-alignment pass to an already-required window relayout and removes the alpha43/alpha44 grid scoring/compaction work. No actor, timer, signal, polling source or frame callback is added. Alpha42 and alpha45 produce byte-for-byte identical simulated Grid/Search and fluidity benchmark outputs: first Grid open `410/144/3` (created/styles/eases), repeated switching `0/80/60`, typing/burst `0/0/0`; ten close/reopen cycles `120/120/50/100`; the 12-window resize burst remains `12` clone builds / `1` layout / `1` focus refresh / `14` eases. These are simulated work counters, not native FPS or compositor frame-time measurements.

## alpha42-window-caption1 layout-cost check, 2026-09-17

The dense-window fix changes only synchronous overlay geometry measurement and theme styling when window slots are positioned or restyled. It adds no signal, timer, polling source, animation, clone, file I/O or background work. Alpha41 and alpha42 benchmark outputs are byte-for-byte identical: 600-app first Grid open `410/144/3` (created/styles/eases), repeated Grid switching `0/80/60`, typing/burst `0/0/0`; fluidity counters also match, including ten close/reopen cycles `120/120/50/100` and the 12-window resize burst `12` clone builds / `1` layout / `1` focus refresh / `14` eases. These are simulated work counters, not native FPS or compositor frame-time measurements.

## alpha41-window-identity1 overlay-cost check, 2026-09-17

The window identity change allocates no additional top-level overlay actor: the existing caption container simply changes from horizontal to vertical and keeps the same icon/title children. Icon size changes from 20 to 32 logical pixels; title updates still mutate the existing label. Focus adds one short native Clutter scale easing on the icon only and does not rescale/rebuild the window clone. No polling, per-frame JavaScript, new search work or background task is introduced. Against alpha40, the 600-app allocation/work benchmark is byte-for-byte identical. The fluidity benchmark is identical except `resize12Windows8Notifications.eases` changes from 13 to 14 because the coalesced focus refresh now performs one icon-only focus easing. Clone rebuilds (12), layouts (1), focus refreshes (1), created/destroyed actors (12/12), close/reopen work, restack coalescing and workspace visibility are unchanged. These are simulated work counters, not native FPS/frame-time measurements.

## alpha40-handoff-fade1 transition-cost check, 2026-09-16

The alpha40 handoff fix changes only which native actor owns opacity and when the initial scene is mapped. Against alpha39, the 600-app simulated benchmark is identical: first-grid-open `created=410`, `styles=144`, `eases=3`; repeated view switching `created=0`, `destroyed=0`, `styles=80`, `eases=60`; typing and burst remain zero. The fluidity work counters are also identical: ten complete close/reopen cycles `created=120`, `destroyed=120`, `styles=50`, `eases=100`; resize/restack/workspace counters are unchanged. These are simulated allocation/work counters, not native frame-time or FPS measurements. The visual flash/full-screen handoff still requires real Cinnamon testing.

## alpha39-backdrop-flash1 transition-cost check, 2026-09-16

The backdrop fix removes the nested child-opacity animation from ordinary Overview/App-grid open/close and leaves the established launcher/grid work counters unchanged. Alpha38 and alpha39 both report, for the 600-app simulated benchmark, first-grid-open `created=410`, `styles=144`, `eases=3`; repeated view switching `created=0`, `destroyed=0`, `styles=80`, `eases=60`; typing and burst counters remain zero. These are simulated allocation/work counters, not compositor FPS. Native Cinnamon testing is required to judge the visual flash.

## alpha38-panel-i18n1 localization cost check, 2026-09-16

The alpha38 change is catalog/extraction hardening plus two existing panel labels switching to the extension-domain gettext helper. No new actor, signal, timer, polling source, animation, file search, panel reconciliation or background task is added. Gettext lookup occurs when the launcher appearance/context menu is prepared, exactly where the strings were already produced in alpha37. Re-running the same simulated benchmarks against alpha37 and alpha38 produced identical counters: first Grid open `410/144/3` (created/style writes/eases), repeated Grid switching `0/80/60`, typing and burst `0/0/0`; fluidity counters also matched exactly, including 120/120 actors over ten close/reopen cycles and one layout for the resize burst. These are simulated work counters, not native FPS or frame-time measurements.

## alpha37-panel-appearance1 panel-appearance cost check, 2026-09-16

The alpha37 appearance controls are event-driven. The custom icon and size are applied only when the related extension settings change, when Cinnamon reports a panel icon-size change, or when the launcher actor is created. No polling source, frame callback, worker, daemon, background network request or new runtime dependency is added. Opening `Configure...` launches Cinnamon's settings process only after the explicit context-menu action. The launcher actor is updated in place rather than rebuilt when its icon or size changes.

Using the alpha37 harness against both alpha36 and alpha37 runtimes produces identical simulated Grid/Search and fluidity work counters. First Grid open remains `410` created actors / `144` explicit style writes / `3` eases; repeated Grid switching remains `0` new actors / `80` style writes / `60` eases; typing and coalesced bursts remain `0` / `0` / `0`. Ten complete close/reopen cycles remain `120` created / `120` destroyed / `50` style writes / `120` eases; a 12-window resize burst remains `12` clone rebuilds / `1` layout / `1` focus refresh / `13` eases; 30 restack notifications still cause `1` window-list read; and an adjacent switch across eight workspaces still paints `2` workspace actors. These are deterministic simulated work counters, not native FPS, input-latency, GPU, RSS or compositor frame-time measurements.

## alpha36-integrated-panel1 panel-cost check, 2026-09-16

The alpha36 launcher remains event-driven. With the preference off there is no panel actor and no panel-topology watcher; the existing extension-settings change signal is the only launcher-related listener. With the preference on, one native `IconApplet` actor is present plus bounded signals for panel topology, neighbouring applet position changes and the current panel's size/icon-size. There is no polling, frame callback, worker, daemon or network activity. The launcher is not represented in `enabled-applets`, so Cinnamon's AppletManager does not load a second Spice. The same simulated 600-app and fluidity workloads were run against alpha34 and alpha36; their work counters are identical. First Grid open remains `410` created actors / `144` explicit style writes / `3` eases, repeated Grid switching remains `0` new actors / `80` style writes / `60` eases, and typing/bursts remain `0` new actors / `0` explicit style writes / `0` eases. The fluidity counter diff is also empty. These are bounded-work counters, not native FPS, GPU time or compositor frame-time measurements.

## alpha35-panel-launcher1 panel-cost check, 2026-09-16

The optional panel launcher adds no polling, animation loop, worker or network activity. With the setting off, runtime work is limited to one settings object and one change signal. With it on, the controller performs a bounded read/write of Cinnamon's `enabled-applets` list only when the preference changes or the extension starts; normal clicks use the direct Overview bridge. The panel actor itself is managed by Cinnamon's native AppletManager. Existing Grid/Search performance counters and compositor motion paths are unchanged.

## alpha34-adaptive-type1 visual-cost check, 2026-09-15

The adaptive Search surface adds no polling, animation loop or background work. Height reconciliation runs only when layout bounds change, a synchronous result tree is reconciled, or asynchronous file rows are inserted; it performs bounded section/row counting plus one preferred-height read. The same 600-app simulated workloads were run against alpha33 and alpha34 and the counters are identical: first Grid open `410` created actors / `144` explicit style writes / `3` eases; repeated Grid view switching `0` new actors / `80` style writes / `60` eases; typing and coalesced typing bursts `0` new actors / `0` explicit style writes / `0` eases. These are bounded-work counters, not native FPS or GPU measurements.

## alpha31-ux-polish1 visual-cost check, 2026-09-15

The UX/UI polish adds no blur, shader, polling, background worker, per-frame color calculation or runtime dependency. GTK-derived surface/contrast colors are precomputed only on the already-coalesced theme refresh path. The same simulated 600-app workloads were run against alpha30 and alpha31 and the counters are identical: first Grid open `410` created actors / `144` explicit style writes / `3` eases; repeated Grid view switching `0` new actors / `80` style writes / `60` eases; typing and coalesced typing bursts `0` new actors / `0` explicit style writes / `0` eases. These are bounded-work counters, not native FPS or GPU measurements.

## alpha30-prepublish1 hardening policy, 2026-09-15

This revision deliberately adds no per-frame loop, polling source, background network request, resident worker or runtime dependency. Dynamic-workspace cleanup runs only on `notify::n-workspaces`; DND timestamp tracking piggybacks existing drag events; finite-value normalization is constant-time and occurs only on workspace adjustment writes; and Wayland now skips an X11-only unredirect call. The approved alpha29 motion timings are unchanged.

The same simulated workloads were run against alpha29 and alpha30. The counters are identical: first 600-app Grid open `410` created actors / `144` explicit style writes / `3` eases; ten warm complete close/reopen cycles `120` created and `120` destroyed actors / `120` eases; a 12-window resize burst still coalesces to `12` clone rebuilds and `1` layout; 30 restack notifications still cause `1` window-list read; and an adjacent transition across eight workspaces still paints `2` workspace actors. A separate 250-cycle open/close stress pass ended with `0` timers, `0` modal owners, `0` stage handlers and `0` harness errors. These are bounded-work/lifecycle checks, not native FPS, GPU time, RSS or compositor frame-time measurements.

Performance acceptance remains based on real session feel plus the existing bounded-work regressions; simulated counters are not presented as FPS/frame-time measurements.

# Performance work — baseline and alpha17 menu/contrast correction

## alpha21-motion1, 2026-09-14

- Overview root starts at opacity 0 before it is ever mapped, preventing an initial fully-painted backdrop frame.
- Visibility transitions are 280 ms in / 220 ms out with ease-in/out timing instead of a front-loaded cubic fade.
- Backdrop opacity transitions independently, softening the change in desktop luminance while the parent scene crossfades.
- Closing from Windows now runs the existing reverse window geometry animation for the full exit interval instead of fading the complete Overview over stationary clones.
- Search/app content is not cleared synchronously at hide start; cleanup runs only after the scene is hidden, preventing a blank-frame flash.
- Close/open reversal cancels the workspace leave state and restores Overview geometry without stacking transitions.

## alpha20-search-icon1, 2026-09-14

The first-search path now yields result actor construction at `GLib.PRIORITY_LOW`, refreshes the shared app catalog once per search session, and keeps application scoring metadata-only. In a 600-entry synthetic broad query, the previous running-state preference made 599 `get_n_windows()` probes per query; alpha20 makes none. A Node-only 200-query scoring loop measured about 168 ms on alpha19 versus 150 ms on alpha20 in this container. These are deterministic work/API-call evidence and JavaScript harness timings, not native Cinnamon frame times. See [SEARCH-ICON-FIX.md](SEARCH-ICON-FIX.md).

## alpha19-fluidity1, 2026-09-14

See [the fluidity correction report](FLUIDITY-FIX.md) and raw counters with hashes (`benchmarks/grid-bottom1-to-fluidity1.json`). The new suite also compares complete launcher closes/reopens, native-size notification bursts, focus refreshes, restacking and workspace visibility. Run `npm run benchmark:fluidity`. All counts use the same current simulated harness for both revisions; no native FPS, frame time, memory or GNOME comparison is claimed. Cold first Grid construction remains unchanged. The following sections retain historical measurements and reports.


## alpha17-menu-contrast1 contract check, 2026-09-14

Foreground styles now bind directly to existing labels, with additional surface-compositing calculations only when the palette refreshes. The thirteen GTK/menu tests verify that hover/selection never call color helpers or query GTK, and repeated identical states do not rewrite CSS. The Grid keeps mounted actors during palette changes and the search keeps its current result rows. These checks do not measure native paint cost or frame time.

## alpha16-menu-theme1 contract check, 2026-09-11

Palette derivation happens once per coalesced GTK/Cinnamon theme change. Hover, keyboard selection and result descriptions reuse those strings; they do not mix colors or query GTK during interaction. The ten menu/theme scenarios exercise edge placement and cleanup with the same simulated runtime as the existing allocation tests. This is not a native compositor or frame-time measurement.

## alpha15-themefix1 preservation check, 2026-09-11

The alpha14 and alpha15 runtimes were measured with the same current harness: first Grid entry creates 410 actors; ten view round trips create 0; separately rendered Firefox prefixes create 154; the coalesced burst creates 28. Grid viewport height changes from 638 to 620 pixels to accommodate the restored search-bar height. See raw counters and hashes (`benchmarks/alpha14-to-alpha15.json`). Theme sampling uses two invisible actors per enabled extension, outside the first-Grid workload, and keeps one coalesced refresh callback. Bindings track live widgets and are removed on teardown. These allocation counts do not measure native CSS painting cost or certify frame pacing.


## alpha14-adapt1 preservation check, 2026-09-10

The same current instrumentation ran against the retained alpha13 runtime archive and alpha14. Both created **410** actors on first Apps entry, **0** across ten view round trips, **154** for separately rendered `firefox` prefixes and **28** for the coalesced prefix burst. The adaptive Grid viewport changed from 1366×636 to 1328×638 in the same 1366×768 desktop. Raw results and input hashes (`benchmarks/alpha13-to-alpha14.json`) record that geometry difference. The `styles` field counts explicit inline `set_style()` calls only; native style-class/pseudo-state updates are outside that counter and must not be interpreted as free styling.

The new geometry/theme suite includes relayout cancellation, font/display changes, deferred DND layout, and monitor replacement during a transition. The earlier motion and bounded-rendering policies remain in place. This check establishes unchanged allocation counts for these workloads, not equivalent native frame pacing or a new native session pass.

## alpha13 performance baseline

This revision reduces UI construction and repeated layout work. It has **not** been measured for native frame rate, input latency, GPU time or resident memory on Cinnamon. GNOME is a motion/design reference; the numbers below compare this extension with its preceding alpha12 runtime, not with GNOME Shell.

On 2026-09-09, the user reported good fluidity and no bugs encountered during general use of alpha13-perf1 on the Mint VM running Cinnamon 6.6.9. The supplied filtered session log shows no JavaScript errors or Pango warnings and includes completed drag lifecycles. This is positive qualitative native evidence; it does not turn the allocation counters below into native frame-time or latency measurements. See [TESTING.md](TESTING-UNTIL-1.0.0.md) for the scope of that report.

## Reproducible work counters

Run `npm run benchmark`. To compare an extracted older runtime with the same current instrumentation, run `npm run benchmark -- /absolute/path/to/older/runtime`. The script builds the current source and loads the chosen generated modules into the Node VM. It does not start or modify a desktop session.

The fixture supplies 600 applications, a 1366×768 simulated desktop and a 636-pixel-high Grid viewport. It counts actor construction/destruction, style writes and easing requests. Icons and actors are simulated; these counts do not estimate bytes, milliseconds or FPS. Native layout, glyph rasterization, icon decoding, painting and compositor scheduling are outside this harness.

| Workload | alpha12 created actors | alpha13 created actors | Reduction |
| --- | ---: | ---: | ---: |
| First Apps entry | 3,060 | 410 | 86.6% |
| Ten Workspaces ↔ Apps round trips | 0 | 0 | Reused in both |
| Seven separately rendered prefixes of `firefox` | 196 | 154 | 21.4% |
| Same seven text changes before one idle render | 196 | 28 | 85.7% |

For separately rendered prefixes, alpha13 destroys 126 actors instead of 168 and requests three feedback easings instead of nine. The stable Firefox app row keeps its actor and highlight. The burst workload deliberately models multiple text notifications before rendering; ordinary human typing across separate frames is represented by the preceding row, not the burst result.

Raw counters, Node version and hashes of the generated module inputs are recorded in `benchmarks/alpha12-to-alpha13.json`. This artifact can be regenerated from the source and the retained alpha12 runtime package.

## Changes and ownership

- **Grid:** reserve lightweight row containers for the full scroll extent and mount only viewport/adjacent app icons. Keep a row alive while it owns keyboard focus or an open context menu. Mount Home/End and arrow destinations synchronously, using reserved geometry before their first allocation. Native theme spacing/padding and measured row heights account for scaling and font size.
- **Search:** invalidate previous file work immediately and reconcile the latest query on a 160 ms trailing edge, preventing themed row/icon construction from running in the inter-key gap. Enter or result navigation flushes pending work immediately. Matching app rows are reused, obsolete rows are pruned, and asynchronous file discovery remains separately delayed.
- **Windows:** coalesce size-change notifications into one layout per monitor, retain the drag geometry guard, refresh keyboard selection once for a group of overlays, and avoid showing overlays on inactive workspaces.
- **Feedback:** avoid style/scale changes when combined hover, focus and selection state has not changed. Use one parent opacity transition during opening, with a small foreground translation instead of multiplying nested fades.

All queued work is owned by its view/monitor and cancelled on teardown. Fourteen performance regression scenarios join the existing 42 UI, drag, caret, keyboard and workflow scenarios. Activation/bridge suites and build integrity checks also run in full validation.

## Motion reference and tuning

GNOME Shell uses native Clutter easing for Overview transitions, including `EASE_OUT_QUAD` and `EASE_OUT_CUBIC`; see the [GNOME 48 overview controls](https://raw.githubusercontent.com/GNOME/gnome-shell/gnome-48/js/ui/overviewControls.js). This extension uses the same native easing families, with its own timings suitable for the existing Cinnamon layout. It does not copy GNOME's entire transition model or claim equivalent frame pacing.

`src/constants.ts` owns the motion policy:

| Transition | Duration | Native curve |
| --- | ---: | --- |
| Empty-workspace Overview entrance / exit | 380 / 320 ms | Ease out cubic / ease in-out quad |
| Windowed Overview handoff entrance / exit | 480 / 420 ms | 150 ms root crossfade + native clone handoff / opaque reverse |
| Initial window placement | 420 ms | Ease in-out quad |
| View entrance / exit | 160 / 110 ms | Ease out cubic / quad |
| Ordinary window placement / workspace switching | 300 / 220 ms | Ease out cubic |
| Pointer swipe settling | 180 ms | Ease out cubic |
| Hover/focus feedback in / out | 100 / 130 ms | Ease out quad |

Reversals retain the existing shortened-duration and generation guards. These are animation durations, not measured input latency. The [Cinnamon 6.6.9 easing implementation](https://raw.githubusercontent.com/linuxmint/cinnamon/6.6.9/js/ui/environment.js) applies native animation settings and replaces interrupted property transitions. No JavaScript frame-by-frame interpolation loop is added. Theme spacing is read using the same [St.BoxLayout mechanism](https://raw.githubusercontent.com/linuxmint/cinnamon/6.6.9/src/st/st-box-layout.c); [St.ThemeNode padding](https://gnome.pages.gitlab.gnome.org/gnome-shell/st/class.ThemeNode.html) reports physical pixels.

## Native comparison still required

Use the same Cinnamon/Muffin version, session type, power profile, GPU, resolution, refresh rate, scaling, monitors, app catalog and window set for both revisions. Record the VM's virtual GPU and host load. Re-login after replacing the extension so old CJS modules are not reused. Compare cold first entry separately from subsequent entries; warm icon caches in the same way for each revision.

1. Exercise 30 opening/closing cycles and 30 Apps/Workspaces round trips, including interrupted/reversed transitions and Tab/Shift+Tab during opening.
2. Scroll the whole catalog slowly and with large scrollbar jumps. Use Home/End, Page Up/Down and the final incomplete row. Repeat with a context menu open, larger fonts and each supported display scale; check for blank rows or lost focus.
3. Type, erase and paste queries with app, math and file results. Press Enter immediately, revert to the previous query before files finish, and close/reopen while results are pending.
4. Use the same 12-window workload to resize/close previews and drag across four workspaces, return to the source while holding, cancel and drop. Repeat with animations disabled.
5. Capture compositor frame times with an instrument capable of observing **Cinnamon/Muffin presentation**, not a browser's FPS counter. Record p50/p95/p99 frame time, missed presentation deadlines, input-to-first-visible-response latency, CPU and resident memory before/after the cycles. At 60 Hz, the frame budget is about 16.67 ms; use `1000 / refreshHz` for other rates. Report cold and warm runs separately and include the capture method.

If comparing visually with GNOME, repeat an equivalent workload and disclose the different compositor/session. Video can expose visible stutter but does not establish compositor frame time. No claim of constant 60/120 FPS or parity with GNOME is supported until these native captures exist.
