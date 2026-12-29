# Test records until 1.0.0

The dated test records of the alphas and of 1.0.0, newest first, as they were written. How to test today: [TESTING.md](../../TESTING.md).

## 2026-12-16 Cinnamon 6.8 touchpad swipes on the A2100

These checks come from the Linux Mint 27 audit of Adaptive Panel, which found that a Cinnamon 6.8 followed swipe left a stuck modal grab when Modern Overview was enabled. The fixes and their design are in [docs/CINNAMON-68-GESTURES.md](../CINNAMON-68-GESTURES.md).

Environment: Positivo Master A2100, Linux Mint 27 beta, Cinnamon 6.8.7, Muffin 6.8.9, native Wayland, 4 workspaces. The swipes were driven through the API that `js/ui/gestures/actions.js` calls (`TrackedViewAction`, `TrackedWorkspaceSwitchAction`), via `org.Cinnamon.Eval`; no physical touchpad input.

Results:

- **Before the fix:** a committed opening swipe stuck the session with `Main.modalCount = 1` whenever Modern Overview was enabled. Stock Cinnamon and Adaptive Panel alone were fine.
- **After the fix:**
  - all four extension combinations open and close;
  - Overview and Expo view swipes pass 28/28: open and close, committed and cancelled, with Adaptive Panel's geometry and ownership checks;
  - workspace swipes inside the open Overview pass 19/19, with and without Adaptive Panel;
  - Adaptive Panel's panel matrix passes 28/28 with Modern Overview enabled;
  - the journal stayed clean.

The first gesture build was loaded by clearing the `imports.extensions[UUID]` cache by hand, because a reload alone kept the old modules. The reload fix in the same document removed that need: with it, disabling and enabling the extension picked up an edited `overview.js` each time (4/4, `reloadprobe.py`), and all the matrices above passed again on that build.

Simulated regressions:

- `tests/overview-workflow-regressions.js`: followed opening and closing swipes.
- `tests/motion-regressions.js`: workspace swipes through `Main.overview.workspacesView`.
- `tests/architecture-regressions.js`: Cinnamon 6.8 reload reads no module through `imports.extensions[UUID]`; Cinnamon 6.6 keeps that path.

Live report and scripts (`benchmarks/native/a2100-gestos-cinnamon687-2026-12-16.md`)

## Native measurement of clone motion

`python3 scripts/benchmark-native.py --frames-only --clone-motion --motion-cycles 40 --refresh-hz 60 --output /tmp/overview-motion.json` records the initial open and close followed by 40 warm cycles. Run the intended reference and candidate in ABBA order on the same session, output layout, refresh rate and window fixture. Use the actual refresh rate for each comparison. For confidence intervals, resample whole cycles within the comparison blocks so that paints from a single animation stay together.

The clone-motion report records command-to-first-paint latency, time to the first observed transform change on a sampled clone, and paint cadence from that observed change to the first paint after clone movement settles. It reports p95 and the count of intervals longer than 1.5 refresh periods. If a transform change was unavailable, the previous transition-request measurements remain available and the observed-motion fields are absent. The sampler reads one clone only until its transform changes. Clutter `after-paint` measures the compositor paint stage. DRM or native presentation timestamps are required when measuring actual delivery to an output.

A functional check with 12 windows on the Mint 27 Wayland VM captured a transform change in all eight actions and completed every clone transition. The new actor and all twelve preview containers reported an offscreen redirect value of zero. Functional capture (`benchmarks/native/mint27-motion-measurement-smoke-2026-12-08.json`)

## 2026-12-08 Caption height requests

The 12-window layout regression checks the preferred-size calls made on repeated layouts. It also checks title, style, width, scale and child resize invalidation, and reads the current allocated caption height on every pass.

In the Mint 27 Wayland VM, a repeated layout made 36 explicit preferred-height requests for the twelve captions and their children with the previous method. The cache reduced that count to zero with the same preview and caption geometry. Both methods agreed on the height when a native icon was resized. Native traces showed that hiding and showing a caption emits child relayout signals. The cache preserves its height measurements across those visibility changes and invalidates them for independent size and style events.

Three ABBA rounds of 200 warm layouts per block measured main-thread CPU using `schedstat`. The batch median per layout was 1.282 ms before and 1.221 ms after, with gains in four of six adjacent comparisons. The test isolated layout while the overview was already open. The physical Mint 27 session is still needed to measure opening phases and presentation. A detached actor with the same constructor properties also reported offscreen redirect zero before and after setting opacity to 128 in Muffin 6.6.3 on X11. Native capture (`benchmarks/native/caption-height-cache-2026-12-08.json`)

## 2026-12-08 Window decoration cadence on the updated Mint 27 guest

The installed development VM ran Cinnamon 6.8.5+mint27, Muffin 6.8.7+mint27 and kernel 7.0.0-48-generic. The private session used native Wayland, disabled Xwayland and rendered through VirGL on Intel graphics at 1920×1080 and 60.0005 Hz. It used the distribution compositor packages and the existing VM display configuration. The December 7 comparison used an ISO session with additional frame queue, wallpaper and VirGL experiments. The absolute frame rates from the two configurations cannot isolate the effect of the package update.

The 4 ms timer is the earlier deferred-chrome reference. Both paint-paced modes also split clone construction into separate actor, texture, signal and drag preparation callbacks. The extra-batch mode starts by scheduling one decoration per stage paint. After 70 ms it may start up to two extra updates while less than 4 ms has elapsed since that paint. The standard reveal handles any geometry still pending. Both paint-paced modes use the same pre-mounting.

There were 12 timed open and close cycles per mode in each condition, with variant order balanced across six blocks. The first cycle per block was a warm-up. CPU workers were pinned one per vCPU and used up to 7 CPU ms per 20 ms. The main A/B allowed 1.60 seconds of preparation for every mode. In the separate pilot at 900 ms, all three openings fell back to synchronous mounting, which reached 65.00 ms in one sample. The first-frame latency runs from the Overview command to the first matched DRM delivery. FPS and frame p95 use DRM intervals in the first 400 ms. The data also record cadence within 220 ms of the first frame and trace guest scheduling and DRM submissions.

| Condition | Mode | Opening FPS | Opening interval p95 | Opening first frame p95 | Closing FPS | Closing interval p95 | Closing first frame p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Quiet guest | 4 ms timer | 26.04 | 52.14 ms | 59.76 ms | 25.93 | 50.22 ms | 43.36 ms |
| Quiet guest | One per stage paint | 24.83 | 66.88 ms | 70.25 ms | 25.16 | 50.41 ms | 45.15 ms |
| Quiet guest | One per paint with late batches | 24.11 | 66.69 ms | 59.14 ms | 24.90 | 59.15 ms | 52.36 ms |
| CPU contention | 4 ms timer | 25.50 | 66.45 ms | 70.44 ms | 25.48 | 50.37 ms | 50.44 ms |
| CPU contention | One per stage paint | 25.22 | 50.21 ms | 77.55 ms | 25.67 | 60.14 ms | 64.91 ms |
| CPU contention | One per paint with late batches | 25.65 | 51.23 ms | 91.17 ms | 25.48 | 50.31 ms | 43.49 ms |

| Condition | Mode | Ready at activation | Longest callback | Reveals with pending chrome | Pending decorations | Runnable time before command return p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Quiet guest | 4 ms timer | 12/12 | 9.64 ms | 0 | 0 | 0.77 ms |
| Quiet guest | One per stage paint | 12/12 | 7.92 ms | 12 | 47 | 4.22 ms |
| Quiet guest | One per paint with late batches | 12/12 | 7.60 ms | 0 | 0 | 1.29 ms |
| CPU contention | 4 ms timer | 12/12 | 17.69 ms | 0 | 0 | 12.54 ms |
| CPU contention | One per stage paint | 12/12 | 15.54 ms | 12 | 48 | 27.64 ms |
| CPU contention | One per paint with late batches | 12/12 | 15.76 ms | 0 | 0 | 14.05 ms |

All screenshot comparisons at both sampled tint opacities matched pixel for pixel. The three modes matched every transform endpoint, easing mode and duration for all 12 previews in opening and closing. An immediate close recovered the desktop. Opening during a partially built clone reached the synchronous fallback and recovered the scene after closing. CPU was the only synthetic pressure source. Memory and I/O pressure counters are included in the data. The extra batches eliminated the pending geometry seen with a strict single update per paint in all 24 measured openings. The candidate stayed within one refresh per measured callback. It remains experimental because quiet opening and closing FPS fell and the first-frame p95 rose under CPU contention. The slowest loaded candidate opening spent 98.74 ms before the first paint and reached the DRM delivery at 123.96 ms. P95 from the DRM request to delivery during opening under contention was 44.85 ms for the timer and 45.74 ms for the candidate. Measurements (`benchmarks/native/mint27-overview-chrome-cadence-2026-12-08.json`) · Incremental prototype (`benchmarks/candidates/overview-chrome-paint-budget.patch`)

## 2026-12-07 Pace window decoration updates by stage paint

The reference prepared one caption, border and close button every 4 ms on a low-priority timer after the first stage paint. The candidate schedules one low-priority update after each stage paint. At reveal, ordinary geometry preparation handles any unfinished decorations. Both used the same split pre-mounting, wallpaper tint, asynchronous Muffin queue, immediate VirGL notification and native animations.

The isolated Mint 27 beta VM used native Wayland with no Xwayland, VirGL through Intel graphics, 896 MiB of RAM, two vCPUs and 1920×1080 at 60.0005 Hz. Each condition used two runs in opposite order. The quiet condition measured 24 open and close cycles per mode. The CPU condition used one worker pinned to each vCPU, with up to 7 ms of CPU per 20 ms, and measured 20 cycles per mode. Preparation had 640 ms before the command in the quiet condition and 840 ms in the CPU condition, equally for both modes in each condition. FPS and frame intervals span successive guest DRM deliveries in the first 400 ms after each command.

| Condition | Phase | FPS, reference → paced | Frame interval p95 | First-frame p95 |
| --- | --- | ---: | ---: | ---: |
| Quiet guest | Open | 51.60 → 52.93 | 33.43 → 33.45 ms | 137.72 → 94.82 ms |
| Quiet guest | Close | 49.97 → 52.06 | 33.52 → 33.49 ms | 61.22 → 60.12 ms |
| CPU contention | Open | 56.20 → 53.38 | 17.18 → 33.24 ms | 119.16 → 137.71 ms |
| CPU contention | Close | 45.59 → 46.83 | 33.76 → 33.76 ms | 66.59 → 71.22 ms |

The timer sometimes ran four updates between paint starts. In the quiet condition, it ran 66 decoration callbacks before the first DRM delivery, versus 37 with pacing. Limiting the comparison to prepared quiet openings, first-frame p95 moved from 106.93 to 94.82 ms and FPS moved from 51.91 to 52.93. Quiet guest peaked at 11.82 ms per measured preparation or decoration callback. Callbacks over one refresh numbered 0. 0 openings used the synchronous reveal for pending geometry. CPU contention peaked at 22.61 ms per measured preparation or decoration callback. Callbacks over one refresh numbered 1. 3 openings used the synchronous reveal for pending geometry.

The compositor's runnable time inside the opening command was 0.61 ms at p95 for the quiet candidate and 22.25 ms under synthetic CPU contention. Guest CPU, memory and I/O pressure counters were recorded. The synthetic workload targeted CPU. Screenshots at both tint opacities matched pixel for pixel, and all preview transform endpoints, easing modes and durations matched during both directions. Cold opening, interrupted preparation and immediate closing reached the expected state. Incremental prototype patch (`benchmarks/candidates/overview-chrome-after-paint.patch`) · Per-frame measurements and test results (`benchmarks/native/mint27-overview-chrome-cadence-2026-12-07.json`)

## 2026-12-07 Overview first paint with premeasured window captions

The isolated Mint 27 beta guest used Cinnamon 6.8.4, Muffin 6.8.6, native Wayland with no Xwayland, and VirGL on the host Intel GPU. It had two vCPUs, 896 MiB of RAM and a 1920×1080 output at 60.0005 Hz. The fixture contained 12 native GTK Wayland windows. Both modes in each comparison used the same two-frame asynchronous queue, immediate host fence notification, cached one-pass tint and native animations.

A ten-cycle profiling run found two delays. The slowest cold path activated before preparation finished and spent 74.40 ms mounting the view. Warm openings still spent time preparing window positions and decorations before the first paint. Deferring decoration geometry alone reduced first-frame p95 from 151.23 to 134.59 ms. Keeping the prepared view hidden on the stage and warming preferred sizes reduced the opening-time caption measurements from 45.53 to 3.37 ms at p95. Four callbacks still exceeded one refresh during overlay construction.

The final comparison split the icon, caption, remaining overlay actors, signal connections, style and preview attachment into separate calls. The preferred sizes were warmed while hidden. Exact slot calculations and native transitions still ran on opening. Final geometry for hidden decorations was prepared one preview at a time after the first stage paint. The reference used an 8 ms low-priority timer and the prototype used 4 ms. Both had a 640 ms preparation opportunity before the benchmark command. Each mode had 32 timed cycles across two runs in opposite order. Frame intervals use guest DRM deliveries in the first 400 ms, and the first frame runs from the command to the first matched delivery.

| Metric | Opening, reference → prototype | Closing, reference → prototype |
| --- | ---: | ---: |
| FPS | 53.89 → 51.61 | 51.57 → 50.64 |
| Frame interval p95 (ms) | 33.44 → 33.48 | 33.53 → 33.57 |
| First frame median (ms) | 71.72 → 59.21 | 38.59 → 41.21 |
| First frame p95 (ms) | 115.93 → 98.72 | 60.87 → 61.02 |

The opening p95 from the command to the start of painting fell from 97.28 to 78.96 ms. Preparation used 3392 callbacks, with a maximum of 19.22 ms. The 384 deferred decoration callbacks peaked at 4.12 ms. One callback exceeded a refresh across the two sets. Median total time to prepare, including waits, was 208.12 ms for the reference and 524.58 ms for the prototype. The 640 ms preparation opportunity is part of the test fixture.

In the visual repeat, pixel comparisons at both tint opacities matched, as did duration, easing, and both transform endpoints for all 12 previews in both directions. The test also covered cold opening, activation during preparation, and closing immediately after activation. The first attempt at the final comparison ran out of guest memory while the GTK fixture was starting. The completed comparison used the same RAM limit after clearing the disposable session's copied capture files. The remaining over-budget preview clone took 19.22 ms, including 6.82 ms when the compositor thread was runnable and waiting for a CPU in the guest. The final candidate remains a benchmark patch. It lowered first-frame p95 in the pooled sample but lowered opening FPS in both runs and closing FPS in one run. Prototype (`benchmarks/candidates/overview-first-paint.patch`) · Per-frame measurements, preparation timings, and visual checks (`benchmarks/native/mint27-overview-before-paint-2026-12-07.json`)

## 2026-12-07 Overview workspace construction in separate callbacks

This comparison used 12 native GTK Wayland windows in an isolated Linux Mint 27 beta session with Cinnamon 6.8.4, Muffin 6.8.6, VirGL through the host Intel GPU, two vCPUs and a 1920×1080 output at 60.0005 Hz. The host memory monitor stopped an initial boot with 1.25 GiB of guest RAM. Both timed runs used 896 MiB. Both modes kept the two-frame asynchronous queue, immediate VirGL fence notification and the cached one-pass wallpaper tint.

The reference built the workspace view and selected windows in one low-priority callback, then added one preview at a time. The prototype scheduled a window scan, view setup, construction of each workspace, final view setup and preview selection in their own callbacks. Preview creation and final stacking used the same calls in both modes. Both used the same 8 ms low-priority timer and 400 ms before the opening command. Each mode had 32 measured open and close cycles across two runs in opposite orders. FPS and frame-interval p95 use consecutive guest DRM deliveries in the first 400 ms after each command. First-frame times are command-to-DRM-delivery.

| Mode | Phase | FPS | Frame interval p95 | First frame median | First frame p95 |
| --- | --- | ---: | ---: | ---: | ---: |
| Reference | Opening | 54.44 | 33.36 ms | 41.06 ms | 60.09 ms |
| Separate callbacks | Opening | 55.04 | 33.35 ms | 40.81 ms | 89.80 ms |
| Reference | Closing | 57.22 | 17.17 ms | 23.25 ms | 46.16 ms |
| Separate callbacks | Closing | 57.98 | 17.01 ms | 23.71 ms | 38.69 ms |

The 27.47 ms callback in the previous experiment was the one that built the view and selected windows. In this A/B, that reference callback reached 24.89 ms, with 24.53 ms on Cinnamon's main thread. The longest callback in the equivalent split portion was 13.19 ms. Across all preparation callbacks, the maximum fell from 24.89 to 13.73 ms and the count above one refresh went from one of 448 to zero of 672. Total median preparation time went from 119.90 to 183.51 ms, including timer waits, and the sum of callback times from 51.88 to 69.32 ms. Both modes had a prepared view on all 32 timed openings.

The repeat matched all pixels at the two sampled tint opacities and all four native clone transforms on each of the 12 windows during both directions. The comparison included animation duration, easing and both endpoints. Cold and interrupted preparation both reached the normal opening path. The prototype remains a benchmark patch because the opening first-frame p95 rose by 29.71 ms despite the shorter callbacks. Three of the slow split openings were already delayed by the time painting began. The other slow split opening waited 65.7 ms between paint start and its DRM request. Prototype (`benchmarks/candidates/overview-prewarm-slices.patch`) · Timing and visual checks (`benchmarks/native/mint27-overview-prewarm-slices-2026-12-07.json`)

## 2026-12-07 Incremental preparation of live Overview previews

The disposable Mint 27 beta guest used Cinnamon 6.8.4, Muffin 6.8.6+mint27, native Wayland with `--no-x11` and VirGL on the host Intel GPU. It had two vCPUs, 1.25 GiB of RAM and one 1920×1080 display at 60.0005 Hz. The two scenes contained two or twelve native GTK Wayland windows. Both opening paths used the current wallpaper, cached one-pass tint and existing animation. Both closing paths used the current animation, the asynchronous Muffin queue and immediate VirGL fence notification.

After the desktop returned, the experimental path created a detached workspace view with deferred windows. An 8 ms low-priority timeout added one live preview per callback. A final callback applied the standard stacking. Opening adopted the detached view when the workspace, monitor geometry and live window scene still matched. A cold opening used the original path. Both modes had the same 320 ms pause before the opening command, and the experimental preparation cost is reported separately from command-to-first-frame latency. The probe ran only in the private compositor.

Each scene had 20 measured cycles per mode across two runs. The repeat reversed the scene order and swapped the order of the variant blocks. Frame intervals span successive guest DRM deliveries in the first 400 ms. First-frame latency is measured from the Overview command to the first matching DRM delivery.

| Windows | Opening mode | Opening FPS | Opening p95 | First opening frame | Closing FPS | Closing p95 |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 2 | Current | 54.94 | 33.31 ms | 56.30 ms | 57.63 | 17.09 ms |
| 2 | Incremental preparation | 54.62 | 33.35 ms | 52.55 ms | 57.62 | 17.20 ms |
| 12 | Current | 54.10 | 33.42 ms | 76.03 ms | 51.28 | 33.49 ms |
| 12 | Incremental preparation | 50.66 | 33.48 ms | 58.96 ms | 53.00 | 33.50 ms |

### Twelve-window VirGL follow-up

| Opening mode with incremental preparation | Opening FPS | Opening p95 | First opening frame | Closing FPS | Closing p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Existing notification | 50.26 | 33.49 ms | 51.42 ms | 55.34 | 33.33 ms |
| Immediate notification | 52.77 | 33.38 ms | 42.69 ms | 55.72 | 33.29 ms |

With twelve windows, the median mount call fell from 28.33 to 1.22 ms. Median first-frame latency fell in both runs and the combined sample changed from 76.03 to 58.96 ms. Its combined p95 moved from 181.39 to 98.12 ms. Opening FPS fell from 54.10 to 50.66 while the frame-interval p95 stayed close to two refreshes. Preparatory slices for this scene took 4.44 ms at the median and 9.50 ms at p95. The longest slice in any of the subsequent VirGL blocks was 27.47 ms. That work takes place on the desktop before the opening command.

Both VirGL variants used incremental preparation. They differed only in the host fence notification during opening. Two runs in opposite order measured 20 cycles per variant. With immediate notification, opening gained FPS in both runs and the median first-frame latency fell from 51.42 to 42.69 ms in their combined sample. Opening intervals lost to guest notification after the host fence was already ready fell from 24 to five. The total missed intervals fell from 56 to 41. The p95 of consecutive deliveries stayed close to two refreshes. Both modes used immediate notifications during closing.

All 4,103 frames matched a guest DRM delivery and the corresponding VirtIO and host fences. All eight settled-state pixel comparisons matched in the two scenes at both sampled tint opacities. The repeat also matched each visible clone's initial and final transform, native easing mode and duration at both window counts. Cold activation and activation during unfinished preparation both reached the original path. After an initial repeat stopped because the sampler required a prepared view on every cycle, the sampler was adjusted to retain fallback openings in the data. The four completed runs provided the numbers above. Prototype (`benchmarks/candidates/overview-preview-prewarm.js`) · Per-frame results, motion checks and separate runs (`benchmarks/native/mint27-overview-preview-prewarm-2026-12-07.json`)

## 2026-12-07 Overview reuse with normal wallpaper ownership

The disposable Mint 27 beta boot used Cinnamon 6.8.4, Muffin 6.8.6+mint27, native Wayland with `--no-x11`, and VirGL through the host Intel GPU. It had two vCPUs, 1.25 GiB of RAM and one 1920×1080 output at 60.0005 Hz. Both scenes used native GTK Wayland windows on the active workspace. The reference used the current Overview. Full reuse retained the native wallpaper actor after closing and reused window positions. Positions only reused the same geometry cache with ordinary wallpaper creation and cleanup. Both caches were cleared before each block and one warm-up cycle per block was discarded.

All modes used the same curves, durations, asynchronous Muffin queue and cached one-pass tint. Immediate VirGL fence notification was active during closing. Both runs included two and twelve windows, with scene and variant order balanced for 20 measured cycles per mode and scene. FPS and frame-interval p95 use successive DRM deliveries in the first 400 ms. Time to first frame runs from the Overview command to its first matched DRM delivery.

### Opening

| Windows | Opening variant | FPS | Frame interval p95 | First frame median | First frame p95 | Missed refreshes |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 2 | Reference | 53.87 | 33.37 ms | 68.45 ms | 115.00 ms | 35 / 325 |
| 2 | Full reuse | 52.40 | 33.35 ms | 63.40 ms | 81.48 ms | 45 / 330 |
| 2 | Positions only | 53.61 | 33.52 ms | 79.35 ms | 129.77 ms | 35 / 312 |
| 12 | Reference | 52.89 | 33.39 ms | 80.52 ms | 135.07 ms | 39 / 312 |
| 12 | Full reuse | 52.87 | 33.47 ms | 85.25 ms | 190.32 ms | 36 / 297 |
| 12 | Positions only | 48.35 | 33.52 ms | 91.33 ms | 172.68 ms | 53 / 265 |

### Closing

| Windows | Opening variant | FPS | Frame interval p95 | First frame median | First frame p95 | Missed refreshes |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 2 | Reference | 56.21 | 33.12 ms | 34.67 ms | 61.91 ms | 20 / 309 |
| 2 | Full reuse | 57.31 | 17.12 ms | 31.26 ms | 41.29 ms | 12 / 320 |
| 2 | Positions only | 57.46 | 17.46 ms | 34.88 ms | 56.72 ms | 13 / 317 |
| 12 | Reference | 52.78 | 33.45 ms | 36.97 ms | 53.39 ms | 39 / 292 |
| 12 | Full reuse | 50.07 | 33.56 ms | 44.18 ms | 62.10 ms | 49 / 283 |
| 12 | Positions only | 46.65 | 33.58 ms | 36.16 ms | 60.46 ms | 66 / 273 |

### Twelve-window delay breakdown

The slowest full-reuse opening took 213.43 ms to present its first frame, with 161.96 ms inside `show()` before the first paint. Mounting the workspace view took 102.10 ms of that call, refreshing the geometry key took 1.54 ms, and retrieving the retained wallpaper took 0.08 ms. Across full-reuse openings with twelve windows, mounting the workspace view took 31.51 ms at the median and 86.66 ms at p95. Using the normal wallpaper lifetime reduced the first-frame p95 from 190.32 to 172.68 ms. Its median was 91.33 ms compared with 85.25 ms for full reuse and 80.52 ms for the reference.

In the twelve-window closing control, 41 of the 49 missed intervals under full reuse occurred before teardown began. The teardown started at 294.88 ms at the median and retaining the wallpaper actor itself took 0.16 ms. Both the reference and full reuse had 30 intervals in which the host fence missed the deadline. Full reuse had 11 late DRM requests following completed paint, compared with five in the reference. It also had six late intervals despite the guest fence being ready, one spent waiting in the kernel and five delayed through the arming of the next vblank. Positions only still missed 66 refresh intervals, with 57 before teardown and 23 caused by late DRM requests.

All 3,875 measured frames matched a guest DRM delivery, guest fence and host fence record. All twelve settled-state pixel comparisons matched at the two sampled tint opacities. Both versions of reuse remain benchmark prototypes. The results come from complete runs after the host restart. Prototype (`benchmarks/candidates/overview-opening-reuse.js`) · Per-frame and per-action timings (`benchmarks/native/mint27-overview-reuse-isolation-2026-12-07.json`)

## 2026-12-07 Overview opening prototypes with two and twelve windows

The disposable Mint 27 beta boot used Cinnamon 6.8.4 and Muffin 6.8.6+mint27 in native Wayland with `--no-x11`. VirGL ran on the host Intel GPU. The guest had two vCPUs, 1.25 GiB RAM and one 1920×1080 output at 60.0005 Hz. Both scenes used native GTK Wayland windows on the active workspace. Within each scene, all variants saw the same window geometry and the same cached one-pass tint, asynchronous Muffin queue and immediate VirGL fence notification during closing.

The reuse prototype retained the native wallpaper actor once Overview was hidden, then reused it and the computed window slots on subsequent openings with the same geometry. The opening choreography, colors and durations came from the reference. The coordinated prototype established the final wallpaper tint on its first frame, started live previews at 105% of their final scale and within 24 stage pixels of their slots, faded the live previews in from zero, and eased previews, search and the view switcher together over 200 ms. The closing animation used the current code in all variants.

FPS is the inverse mean interval between consecutive DRM deliveries within 400 ms of an opening or closing command. The frame-interval p95 excludes the wait before the first delivery, which is measured separately from the command to the first matching DRM delivery. Opening and closing each ran with the same runtime probes. The prototype is scoped to a fixed geometry and theme in the private compositor.

Each scene had 20 measured cycles per variant across two runs, with a warm-up before each block. The repeat reversed the scene order and moved the variant blocks to balance when they ran. The initial capture ended when the twelve-window fixture was still receiving its initial positions. The reported runs waited for stable, fully placed windows before recording.

### Opening

| Windows | Opening variant | FPS | Frame interval p95 | First frame median | First frame p95 | Missed intervals |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 2 | Reference | 56.25 | 33.19 ms | 55.59 ms | 79.79 ms | 22 / 361 |
| 2 | Reuse | 54.95 | 33.39 ms | 53.57 ms | 73.61 ms | 32 / 359 |
| 2 | Coordinated | 49.77 | 33.62 ms | 47.90 ms | 85.04 ms | 40 / 268 |
| 12 | Reference | 54.03 | 33.36 ms | 69.51 ms | 109.12 ms | 36 / 334 |
| 12 | Reuse | 55.33 | 33.28 ms | 72.42 ms | 143.50 ms | 27 / 332 |
| 12 | Coordinated | 45.13 | 50.00 ms | 68.24 ms | 125.91 ms | 58 / 252 |

### Closing control

| Windows | Opening variant | FPS | Frame interval p95 | First frame median | First frame p95 | Missed intervals |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 2 | Reference | 56.61 | 20.25 ms | 28.12 ms | 40.63 ms | 16 / 320 |
| 2 | Reuse | 58.01 | 17.05 ms | 27.52 ms | 36.98 ms | 11 / 323 |
| 2 | Coordinated | 57.82 | 17.07 ms | 25.96 ms | 42.65 ms | 12 / 322 |
| 12 | Reference | 57.12 | 17.99 ms | 34.35 ms | 41.10 ms | 16 / 320 |
| 12 | Reuse | 54.83 | 33.37 ms | 27.73 ms | 42.50 ms | 26 / 318 |
| 12 | Coordinated | 53.19 | 33.37 ms | 30.42 ms | 45.21 ms | 32 / 304 |

With twelve windows, reuse delivered 1.30 more FPS during opening and missed nine fewer refresh intervals. The median and p95 to first delivery increased by 2.91 ms and 34.38 ms. Coordinated motion reached the first frame sooner at the median in both scenes, while the frame cadence fell. In the twelve-window closing control, the blocks following either prototype lost more refresh intervals even though they used the current closing sequence. The prototypes were retained as benchmark candidates.

All 4,053 measured frames matched a guest DRM delivery and the corresponding guest and host fences. All 12 settled-state pixel comparisons matched at both sampled tint opacities. The prototypes ran in the disposable compositor and the benchmark VM shut down after capture. Opening prototypes (`benchmarks/candidates/overview-opening-motion.js`) · Per-frame data and separate runs (`benchmarks/native/mint27-overview-opening-motion-2026-12-07.json`)

## 2026-12-07 Delayed DRM submission after Overview paint

The disposable Mint 27 beta boot used Cinnamon 6.8.4 and Muffin 6.8.6+mint27 in native Wayland with `--no-x11`, VirGL on the host Intel GPU, two vCPUs, 1.25 GiB of RAM and a 1920×1080 output at 60.0005 Hz. The workload used five live Wayland windows, the cached one-pass tint and the original 260/240 ms animation settings. Every comparison used one asynchronous prepared backbuffer and immediate VirGL notification during closing. FPS and p95 use consecutive DRM deliveries within 400 ms of the Overview action.

The probe timed the previous kernel DRM delivery, `drmHandleEvent`, scheduling and execution of Muffin's KMS idle callback, Cogl's completion signal, submission of the queued frame and the next page-flip ioctl. Two balanced runs with reversed order produced 40 cycles per mode and matched all 2,808 measured frames. The repeat also traced the Cinnamon main thread's switches and wakeups. [Exact Mint Muffin source archive](https://mint-packages.c3sl.ufpr.br/pool/backport/m/muffin/muffin_6.8.6%2Bmint27.tar.xz)

The opening reference had nine late DRM requests with paint already finished. Muffin read the previous page-flip event after the next vblank in six cases. In the other three, the KMS feedback idle started after that vblank. The median was 16.97 ms from the previous kernel delivery to the userspace read on those nine frames. Once posting began, the next ioctl took 0.68 ms at the median. In the repeat, the three reference events with late reads spent 16.92–27.07 ms executing on the Cinnamon main thread between kernel delivery and the read. The scheduler trace locates this time on the Cinnamon main thread. Identifying the callback requires call-stack sampling.

The first candidate raised the KMS feedback idle and Cogl source priorities during opening when a prepared frame was waiting. It restored the Cogl source priority before posting and used the original closing path. For queued opening frames, the p95 between scheduling and dispatching the KMS idle went from 0.51 to 0.16 ms. The opening result reversed on the repeat, and the pooled closing p95 moved to two refreshes.

| Run and mode | Opening FPS | Opening p95 | Closing FPS | Closing p95 |
| --- | ---: | ---: | ---: | ---: |
| First, reference | 54.66 | 33.44 ms | 58.05 | 17.22 ms |
| First, KMS/Cogl priority | 54.92 | 33.35 ms | 57.51 | 17.14 ms |
| Repeat, reference | 55.73 | 33.33 ms | 56.80 | 17.58 ms |
| Repeat, KMS/Cogl priority | 50.54 | 33.51 ms | 54.38 | 33.38 ms |
| Combined, reference | 55.19 | 33.36 ms | 57.43 | 17.26 ms |
| Combined, KMS/Cogl priority | 52.74 | 33.42 ms | 55.93 | 33.24 ms |

A separate balanced run measured 20 cycles per mode with an adjustment that raised only the DRM file descriptor's source priority during opening while a prepared backbuffer waited. Its reference measured 53.30 FPS / 33.37 ms p95 opening and 57.28 FPS / 17.69 ms p95 closing. The candidate measured 53.75 FPS / 33.37 ms opening and 57.30 FPS / 17.11 ms closing. Opening intervals missing a refresh fell from 40 of 345 to 34 of 347. The median from kernel delivery to userspace read for queued opening frames fell from 0.53 to 0.43 ms, while the p95 rose from 7.39 to 10.83 ms. This comparison added 1,412 matched frames. Its table and per-frame data are in the `drmSourceFollowUp` object.

Both candidates matched the reference pixel for pixel at wallpaper tint opacities 0 and 255. Closing used the same queue and notification configuration in every measured frame. The opening p95 stayed close to two refreshes with both adjustments. The tests concluded with the reference configuration and the disposable VM shut down. Per-frame measurements (`benchmarks/native/mint27-muffin-prepared-drm-submission-2026-12-07.json`) · KMS and Cogl test patch (`benchmarks/candidates/muffin-frame-queue/presentation-feedback.patch`) · DRM source test patch (`benchmarks/candidates/muffin-frame-queue/prioritize-drm-source.patch`)

## 2026-12-07 Opening cadence with event-driven notification for pending VirGL fences

The disposable Mint 27 beta boot used native Wayland with `--no-x11`, VirGL on the host Intel render node, two vCPUs, 1.25 GiB of RAM and a 1920×1080 output at 60.0005 Hz. Both variants used the asynchronous Muffin queue, five live Wayland windows, cached one-pass tint and the same 260/240 ms animation settings. The reference used immediate VirGL notification only on closing. The candidate also watched unsignaled native fences for 3D submissions on opening. The patch uses control value `2` on opening and retains value `1` for closing in both variants. QEMU's existing poll remains available. The measured blocks ran in balanced order and then in reverse order. FPS and p95 use consecutive guest DRM deliveries within 400 ms. [QEMU fence polling](https://github.com/qemu/qemu/blob/v10.0.13/hw/display/virtio-gpu-virgl.c#L1047)

| Run and mode | Opening FPS | Opening p95 | Closing FPS | Closing p95 |
| --- | ---: | ---: | ---: | ---: |
| First, reference | 54.15 | 33.36 ms | 57.52 | 17.11 ms |
| First, notify pending | 55.82 | 33.30 ms | 57.49 | 17.05 ms |
| Repeat, reference | 54.61 | 33.33 ms | 57.82 | 16.99 ms |
| Repeat, notify pending | 53.26 | 33.41 ms | 54.99 | 33.34 ms |
| Combined, reference | 54.38 | 33.36 ms | 57.67 | 17.07 ms |
| Combined, notify pending | 54.54 | 33.37 ms | 56.24 | 33.22 ms |

The two runs measured 40 cycles per variant. All 2,887 presented frames matched a guest DRM delivery, a guest fence and the corresponding host sync file. The host and guest monotonic clock calibration had offset bounds of at most ±0.033 ms at the four exchange points. With the reference there were 68 missed refresh intervals during opening. In 32 the host fence was already ready but the guest signal arrived late. In 24 the flip request itself arrived late, including 10 queued frames whose paint had already ended by that deadline. The native fence was still pending in nine and the delay came after the guest fence in three.

The candidate watched 462 of 768 opening fences and 374 woke QEMU through the FD handler. On opening, the p95 from native fence signal to guest notification fell from 6.96 to 0.91 ms. The number of opening intervals delayed by notification fell from 32 to three. The candidate still had 68 missed opening intervals overall, with 34 late flip requests and 29 native fences that were still pending. One native signal was within clock calibration uncertainty at the deadline. The closing path watched every measured fence in both variants. In the repeat, closing had 25 missed intervals with the candidate versus 12 with the reference, despite using the same closing configuration.

The 1920×1080 captures at wallpaper tint opacities 0 and 255 matched pixel for pixel. The reference remains in place because the opening tail did not improve and the closing gain did not hold in the repeat. The test VM powered off after the run. Per-frame measurements (`benchmarks/native/mint27-virgl-opening-pending-fences-2026-12-07.json`) · Trial patch (`benchmarks/candidates/virgl-host-fence/pending-opening.patch`)

The same validated extension build was installed per user on the physical LMDE 7 desktop with Cinnamon 6.6.9 and Muffin 6.6.3 on X11. After Cinnamon restarted in the same session, the new Overview modules opened and closed successfully. All four existing windows and the active workspace were retained. Adaptive Panel remained enabled and loaded. This was a functional smoke test on the physical desktop.

## 2026-12-07 VirGL fence return and earlier submission on closing

The disposable Mint 27 beta boot used native Wayland with `--no-x11`, the host Intel GPU through VirGL, two vCPUs, 1.25 GiB of RAM and a 1920×1080 output at 60.0005 Hz. Both variants used the asynchronous Muffin queue, cached one-pass tint, five live Wayland windows and the same 260/240 ms animation settings. Immediate VirGL notification was active during every measured close. The candidate flushed Cogl and GL before EGL swap on closing frames with no pending flip. The repeat inverted the order of the blocks. FPS and p95 use consecutive guest DRM deliveries within 400 ms.

| Run and mode | Opening FPS | Opening p95 | Closing FPS | Closing p95 | Closing missed intervals |
| --- | ---: | ---: | ---: | ---: | ---: |
| First, reference | 55.40 | 33.32 ms | 58.02 | 17.12 ms | 11 / 324 |
| First, earlier flush | 54.39 | 33.41 ms | 58.54 | 17.10 ms | 8 / 324 |
| Repeat, reference | 55.06 | 33.31 ms | 58.36 | 17.01 ms | 8 / 322 |
| Repeat, earlier flush | 52.21 | 33.42 ms | 55.65 | 33.26 ms | 21 / 308 |
| Combined, reference | 55.23 | 33.32 ms | 58.19 | 17.09 ms | 19 / 646 |
| Combined, earlier flush | 53.34 | 33.41 ms | 57.09 | 17.68 ms | 29 / 632 |

The two runs measured 40 cycles per mode and matched all 2,817 frames to the guest's DRM delivery, VirtIO DMA fence and the corresponding host sync file. Host and guest clocks were aligned using virtio serial exchanges with offset bounds of at most ±0.053 ms at the four calibration points. On the reference closing path, the native fence was still pending at the missed vblank in 11 of 19 intervals. Three flip requests arrived after that vblank, two notifications crossed the deadline after the host fence had signaled and three delays occurred after the guest fence was ready. The 19 missed intervals had a 5.97 ms median from host fence creation returning to the native signal, 0.14 ms from native signal to the QEMU callback and 0.24 ms from callback return to the guest signal. The median from native signal all the way to the guest was 0.64 ms, with a p95 of 2.51 ms. The time to native signal includes any wait in the host GPU and driver queue plus the remaining rendering work. [Linux sync-file API](https://www.kernel.org/doc/html/latest/driver-api/dma-buf.html#dma-fence-sync-file)

The repeat also measured the host Intel `drm-engine-render` counter for QEMU from before each action to about 720 ms afterward. Its median and p95 were 83.18 / 88.92 ms on reference opening and 64.21 / 69.65 ms on reference closing. The closing candidate measured 62.50 / 67.70 ms. The counter measures all QEMU render work during that action window. It cannot isolate individual frames, and the candidate presented fewer frames in the repeat. For direct closing flips, the median host fence creation moved from 0.85 ms after the guest flip request to 0.40 ms before it. The median time still pending after host fence creation was 3.74 → 3.72 ms on those frames. [DRM GPU client statistics](https://docs.kernel.org/gpu/drm-usage-stats.html#utilization)

The 1920×1080 captures at tint opacities 0 and 255 matched pixel for pixel. Both runs verified that the candidate's extra flush was disabled in every measured opening. The closing improvement in the first run reversed on the repeat, and pooled opening FPS was lower in the candidate blocks. The reference remains in place. The earlier flush stays as a benchmark patch. Per-frame and GPU data (`benchmarks/native/mint27-virgl-host-fence-retirement-2026-12-07.json`) · Trial patch (`benchmarks/candidates/muffin-frame-queue/direct-flush.patch`)

## 2026-12-07 Closing deadline with the asynchronous queue and VirGL

In the December 4 capture, missed refresh intervals increased from 4 of 164 to 11 of 160 with the same asynchronous queue and event-driven fences. That moved the p95 from the one-refresh population to the two-refresh population. With immediate notification only on closing, there were 9 misses in 161 intervals. In seven of those nine pairs, the next paint started after the previous flip was delivered. The remaining two backbuffers were prepared but the new request arrived more than 21 ms after the previous delivery. The host took 0.03–0.46 ms between GPU signal and QEMU response for those nine frames. Original per-frame fence trace (`benchmarks/native/mint27-muffin-queue-virgl-notify-2026-12-04.json`)

The fresh trial used a disposable Mint 27 beta KVM boot with native Wayland, VirGL, two vCPUs, 1.25 GiB and the installed VM's 1920×1080 monitor profile at 60.0005 Hz. All modes used the asynchronous queue, the cached one-pass tint, and event-driven fence notifications only on closing. The experimental modes advanced scheduled Clutter dispatch by 4 or 8 ms only during closing. The predicted presentation time, animation code and 260/240 ms settings remained the same. FPS and p95 use consecutive guest DRM deliveries within 400 ms.

| Two 60 Hz runs combined, 30 cycles per mode | Opening FPS | Opening p95 | Closing FPS | Closing p95 | Closing intervals missing a refresh |
| --- | ---: | ---: | ---: | ---: | ---: |
| Reference | 55.22 | 33.33 ms | 57.94 | 17.06 ms | 16 / 482 |
| Dispatch advanced 4 ms | 55.13 | 33.36 ms | 57.72 | 17.15 ms | 19 / 489 |
| Dispatch advanced 8 ms | 51.70 | 33.50 ms | 58.19 | 17.01 ms | 13 / 484 |

The reference missed 16 closing refreshes across those two runs. Kernel timestamps showed that the guest fence was still pending at the first missed vblank in 12 cases, and the flip request itself was late in four. With 8 ms advance, the first run improved closing FPS from 57.60 to 59.28 and reduced missed intervals from nine to three. The reverse-order repeat changed closing FPS from 58.29 to 57.10 and misses from seven to ten. Both opening samples with 8 ms advance measured lower FPS even though the advance and the host event notification were disabled during every measured opening. The steady overview captures at tint opacities 0 and 255 were pixel-identical across all modes. [VirtIO GPU vblank arming](https://github.com/torvalds/linux/blob/v7.0/drivers/gpu/drm/virtio/virtgpu_display.c#L119)

The follow-up advanced dispatch by 8 ms only while one flip was pending. With 15 cycles per mode, the opening changed from 54.69 FPS / 33.32 ms p95 to 54.19 FPS / 33.35 ms, and the closing from 57.11 FPS / 17.35 ms to 57.42 FPS / 17.67 ms. All 240 successive measured closing pairs began painting before the previous delivery, up from 197 in the reference. Missed refresh intervals went from 10 to 11, including nine cases where the guest fence signaled after the missed vblank. The follow-up captures also matched pixel for pixel at both opacities. All 4,255 presented frames in the three 60 Hz runs matched a guest vblank, an armed flip, and a host fence record. The experiments stayed on the disposable guest. The asynchronous queue with event-driven notification only on closing remains the reference. Per-frame deadlines and presentation (`benchmarks/native/mint27-muffin-close-deadline-virgl-2026-12-07.json`) · Trial patch (`benchmarks/candidates/muffin-frame-queue/closing-dispatch.patch`)

## 2026-12-04 Asynchronous Muffin queue with VirGL fence notification

The benchmark ran in a disposable Mint 27 beta ISO boot on the same KVM host. It used Cinnamon 6.8.4, Muffin 6.8.6+mint27, QEMU 10.0.13, VirGL on the Intel render node, two vCPUs and 1.25 GiB of guest RAM. Wayland ran natively with `--no-x11` on a 1920×1080 output at 60 Hz. The installed VM stayed running. Host memory pressure ended the first 2 GiB clone, so every measured mode ran in the same smaller configuration. The Overview module checksum matched the installed VM. Both runs used the cached tint, five native Wayland windows and 260/240 ms animation settings.

| First run, 10 cycles per mode | Opening FPS | Opening p95 | Closing FPS | Closing p95 |
| --- | ---: | ---: | ---: | ---: |
| Reference gate and polling | 31.17 | 33.74 ms | 30.89 | 33.59 ms |
| Asynchronous queue | 56.97 | 26.81 ms | 57.05 | 21.90 ms |
| Event-driven fence only | 39.47 | 33.65 ms | 38.88 | 33.61 ms |
| Asynchronous queue with event-driven fence | 56.04 | 33.30 ms | 58.54 | 17.04 ms |

| Follow-up, 10 cycles per mode | Opening FPS | Opening p95 | Closing FPS | Closing p95 |
| --- | ---: | ---: | ---: | ---: |
| Asynchronous queue | 49.89 | 33.40 ms | 50.81 | 33.74 ms |
| Asynchronous queue with event-driven fence | 54.20 | 33.32 ms | 56.14 | 33.26 ms |
| Asynchronous queue with event-driven fence only on close | 56.69 | 33.20 ms | 56.81 | 33.15 ms |

The modes alternated in blocks of five measured cycles after one warm-up per block. FPS and p95 use consecutive guest DRM deliveries in the first 400 ms. All 2,219 measured frames matched Cogl presentation, guest DRM delivery and a unique host fence. The first comparison reduced the closing median from native fence signal to QEMU response from 1.40 to 0.17 ms with the queue active. In the follow-up, enabling immediate notification only on close reduced the same median from 1.35 to 0.18 ms and left every opening fence on the normal polling path. The repeat's closing p95 remained close to two refreshes. The first run's p95 near 17 ms did not recur. The renderer still used vblank and the original QEMU polling fallback. Host and guest durations were measured on their own clocks. [QEMU VirGL polling path](https://github.com/qemu/qemu/blob/v10.0.13/hw/display/virtio-gpu-virgl.c#L1046)

The settled scene matched pixel for pixel at both measured tint opacities, 0 and 255. The follow-up sampler completed all six blocks and exited with status 0. The outer collector observed the transient unit exit between status checks, so the full trace and sampler status were verified independently. The disposable VM shut down after both runs. Per-frame and per-fence data (`benchmarks/native/mint27-muffin-queue-virgl-notify-2026-12-04.json`) · Queue probe (`benchmarks/candidates/muffin-frame-queue/README.md`) · Host fence probe (`benchmarks/candidates/virgl-host-fence/host-fence.c`)

## 2026-12-04 Asynchronous queue with two frames in flight on native Wayland

The installed Mint 27 beta VM ran Cinnamon 6.8.4 and Muffin 6.8.6+mint27 on private native Wayland VT9 with `--no-x11`, VirGL at 1920×1080 and 60 Hz, two vCPUs and 2 GiB of RAM. Each run alternated the original gate, the synchronous pre-render path, and the asynchronous queue across 12 blocks. Every block discarded its first cycle. Two runs with reversed block order provided 40 measured cycles per variant. Both used the cached one-pass tint, five native Wayland windows, the same 2 ms stage delay, and the same animation curves, trajectories and 260/240 ms settings.

| Transition and mode | FPS | Median interval | p95 interval | Median CPU time | Frames / 100 ms CPU |
| --- | ---: | ---: | ---: | ---: | ---: |
| Opening, original | 27.51 | 33.38 ms | 50.31 ms | 119.91 ms | 7.74 |
| Opening, synchronous | 34.61 | 16.87 ms | 51.17 ms | 130.20 ms | 8.73 |
| Opening, asynchronous | 35.32 | 16.81 ms | 50.42 ms | 130.68 ms | 9.22 |
| Closing, original | 25.50 | 33.44 ms | 66.55 ms | 85.54 ms | 9.56 |
| Closing, synchronous | 35.26 | 16.83 ms | 66.53 ms | 108.89 ms | 10.52 |
| Closing, asynchronous | 34.53 | 16.78 ms | 67.03 ms | 102.63 ms | 11.16 |

FPS and intervals are derived from consecutive DRM deliveries in the first 400 ms after each command. CPU time is the Cinnamon main thread's scheduler runtime from immediately before the command through about 400 ms afterward. Efficiency divides all DRM deliveries in the 400 ms window by the aggregate main-thread CPU time. This does not measure GPU time, other process threads or whole-system power. The 60 Hz and 16.67 ms chart references are the display refresh limits. Those markers do not represent a measurement of GNOME 51. [Linux scheduler counters](https://docs.kernel.org/scheduler/sched-stats.html#proc-pid-schedstat) · Fluency and CPU chart (`benchmarks/native/mint27-progresso-fluidez-2026-12-04.png`)

The traces matched all 2,775 measured frames. The asynchronous path posted 920 queued frames. In 838 successive pairs, Clutter's paint completed before the previous DRM event. The queue retained one prepared backbuffer and submitted through stock KMS upon presentation feedback. It used zero synchronous waits in the queued path and verified the output and prepared frame ID before posting. The Linux driver kept one KMS flip pending at a time. Mutter 51 also holds one posted frame and one next frame in its native onscreen queue. [Mutter native onscreen](https://raw.githubusercontent.com/GNOME/mutter/51.0/src/backends/native/meta-onscreen-native.c#L1765)

The asynchronous mode gained FPS over the original in both runs. Against the synchronous path, its opening and closing FPS changed from 34.44 / 34.95 to 36.24 / 36.21 in the first run and from 34.77 / 35.56 to 34.44 / 32.93 in the repeat. Closing p95 changed from 66.53 to 50.39 ms in the first run and from 66.53 to 83.19 ms in the repeat. The 1920×1080 settled overview matched the reference pixel for pixel at four tint opacities. Per-frame and per-transition data (`benchmarks/native/mint27-muffin-frame-queue-virgl-2026-12-04.json`) · Probe and build checks (`benchmarks/candidates/muffin-frame-queue/README.md`)

In a separate 20-cycle comparison per mode, a priority variant raised Muffin's DRM feedback callback for 442 queued frames. It reduced opening p95 from 83.13 to 66.68 ms while opening FPS went from 33.77 to 33.04. Closing p95 was 66.72 → 66.69 ms and closing FPS was 34.69 → 33.84. The synchronous control in that run measured 33.46 FPS / 66.57 ms p95 on opening and 35.07 FPS / 66.65 ms p95 on closing. In the previous async runs, the closing p95 from the previous DRM delivery to dispatching the queued frame was 3.55–3.77 ms. From issuing that next flip request to its DRM delivery, closing p95 was 49.09–68.63 ms. The priority variant matched the reference pixel for pixel at the four sampled tint opacities. Both queue variants stayed in the test compositor. The installed Cinnamon session returned to VT8 with the same Overview module checksum. Priority patch (`benchmarks/candidates/muffin-frame-queue/priority.patch`)

## 2026-12-04 Preparing a frame while Muffin waits for presentation

The installed Mint 27 beta VM ran Cinnamon 6.8.4 and Muffin 6.8.6+mint27 in a private native Wayland session on VT9 with `--no-x11`. The workload used the same five Wayland windows, one 1920×1080 VirGL output at 60 Hz, two vCPUs, and 2 GiB of RAM. Both variants used the cached one-pass tint, 2 ms stage delay and the same animation code and 260/240 ms settings. Each run alternated eight blocks, discarded the first cycle per block and measured 20 cycles per variant. The repeat inverted the block order. FPS is the inverse of the mean interval between consecutive guest DRM deliveries within 400 ms of the command.

| Run and action | FPS, reference → prepare ahead | Median interval | p95 interval |
| --- | ---: | ---: | ---: |
| First run, opening | 29.06 → 35.94 | 33.35 → 16.91 ms | 50.33 → 66.71 ms |
| First run, closing | 27.80 → 33.42 | 33.45 → 16.87 ms | 50.18 → 71.77 ms |
| Repeat, opening | 28.49 → 33.26 | 33.39 → 16.88 ms | 50.11 → 68.49 ms |
| Repeat, closing | 26.92 → 33.15 | 33.42 → 16.87 ms | 50.23 → 71.78 ms |

The candidate let the scheduled Clutter update run with one swap pending, flushed Cogl and GL, then waited for the previous DRM flip before adding the new Cogl frame info and submitting the next flip. The traces matched all 1,773 measured frames to a guest DRM delivery and a Cogl presentation timestamp. Across the two runs, 770 successive frame pairs had `glFlush` return before the previous DRM delivery. The median lead ranged from 10.60 to 11.95 ms by run and direction. This measures submission from the compositor to GL. The phase when the GPU executed that work was outside the capture. The main-thread wait before swap reached 45–60 ms at p95. The opening and closing each presented more frames but had longer gaps at p95 in both runs. This prototype tests overlap with a synchronous submission gate. Mutter 51 also manages a deeper presentation queue with its per-output frame clock. [Frame clock in Mutter 51](https://raw.githubusercontent.com/GNOME/mutter/51.0/clutter/clutter/clutter-frame-clock.c#L1288)

All 2,073,600 pixels matched in the settled scene at each sampled tint opacity, 0, 128, 204 and 255, in a reference, candidate, reference sequence. The candidate ran only in the benchmark compositor. The original Cinnamon process returned on VT8 with the same installed Overview module checksum. Per-frame measurements (`benchmarks/native/mint27-muffin-frame-ahead-virgl-2026-12-04.json`) · Probe and build checks (`benchmarks/candidates/muffin-frame-ahead/README.md`)

## 2026-12-04 Overview preview culling on native Wayland with VirGL

The installed Mint 27 beta VM ran Cinnamon 6.8.4 and Muffin 6.8.6+mint27 on a private VT9 with `--no-x11`, a 1920×1080 VirGL output at 60 Hz, two vCPUs and 2 GiB of RAM. The five GTK3 Wayland windows ran in three layouts with windows centered, touching the screen edges, and extending beyond the left, right and bottom edges. Both variants used the cached one-pass tint and the same animation curves, trajectories and 260/240 ms settings.

Both variants attached the same C probe after Clutter's own actor culling. The candidate additionally skipped content whose transformed paint box missed the stage view or the exact redraw damage region. Each layout alternated eight blocks in ABBA BAAB order, with 20 measured cycles per variant. FPS is the inverse of the mean interval between consecutive guest DRM page-flip deliveries within 400 ms of each command.

| Layout and action | FPS, reference → candidate | Median interval | p95 interval |
| --- | ---: | ---: | ---: |
| Centered, opening | 27.51 → 26.71 | 33.39 → 33.37 ms | 50.19 → 66.65 ms |
| Centered, closing | 26.49 → 26.10 | 33.35 → 33.46 ms | 56.67 → 66.35 ms |
| At the edges, opening | 25.11 → 27.52 | 33.44 → 33.38 ms | 66.72 → 50.34 ms |
| At the edges, closing | 24.77 → 24.00 | 33.50 → 33.56 ms | 66.67 → 66.71 ms |
| Partly off-screen, opening | 26.13 → 27.70 | 33.41 → 33.37 ms | 60.90 → 50.10 ms |
| Partly off-screen, closing | 24.75 → 26.94 | 33.42 → 33.38 ms | 66.76 → 50.16 ms |

The traces matched 1,983 measured frames to DRM delivery. All 9,305 preview visits in the measured transitions intersected the redraw region. The additional branch skipped zero preview paints during those transitions and skipped 150 outside the redraw region from 400 to 710 ms after opening. In the positive control, moving one preview fully outside the stage prevented its paint while four other previews painted. The moved preview painted again as soon as it was partially visible. The settled overview in the centered scene matched pixel for pixel across 2,073,600 RGB pixels. The timing differences do not establish a benefit from the added culling. The candidate remained a benchmark and the original Cinnamon session resumed on VT8. Per-action measurements (`benchmarks/native/mint27-preview-cull-wayland-virgl-2026-12-04.json`) · Probe (`benchmarks/candidates/muffin-preview-cull/README.md`)

## 2026-12-04 Host GPU fence and QEMU response with VirGL

Host profiling ran in a disposable KVM boot of the Mint 27 beta ISO. That image supplied the same Linux 7.0.0-44, Cinnamon 6.8.4, Muffin 6.8.6 and guest Mesa 26.0.8 as the installed VM. The test used the same host Intel render node, QEMU 10.0.13, virglrenderer 1.1.0, SPICE GL, two vCPUs, 2 GiB, and a native Wayland session at 1920×1080 and 60 Hz with `--no-x11`. The five GTK3 windows had matching positions and sizes. Overview used the installed extension build, the cached one-pass shader, the 2 ms stage delay and the original 260/240 ms animation settings. The installed VM stayed running on its original disk and compositor.

The probe related the guest VirtIO fence ID to the exported VirGL sync file, the kernel's native fence signal timestamp, the QEMU response callback and the guest signal. The virtio console clock exchange bounded the host-to-guest offset to 0.18 ms or better in the first run. The guest KMS worker's actual DMA fence wait identified the fence for every measured frame in that run.

| Closing phase | Stock median | Event-driven median |
| --- | ---: | ---: |
| After host submission until the native fence signaled | 4.78 ms | 4.80 ms |
| Native fence signal to QEMU callback | 5.36 ms | 0.22 ms |
| Inside the QEMU response callback | 0.10 ms | 0.08 ms |
| From QEMU callback return to signal in the guest | 0.45 ms | 0.40 ms |
| Full round trip from guest fence emission to signal | 12.89 ms | 7.95 ms |

The first phase measures the remaining time until the GPU fence is ready, including GPU queue time. The GPU may already have executed some of the frame before fence submission. The runtime candidate registers the exported fence FD with QEMU's main loop during closing. It polls VirGL as soon as the FD is readable and retains QEMU's existing polling timer. The guest still waits for the native fence and uses vblank to present the frame. The opening retained the stock response path in every measured frame. [QEMU polling and response paths](https://github.com/qemu/qemu/blob/v10.0.13/hw/display/virtio-gpu-virgl.c#L935) · Host probe (`benchmarks/candidates/virgl-host-fence/host-fence.c`)

| First run, 20 cycles per variant | FPS, stock → event-driven | Median interval | p95 interval |
| --- | ---: | ---: | ---: |
| Opening | 29.23 → 30.42 | 33.38 → 33.35 ms | 34.09 → 33.74 ms |
| Closing | 28.39 → 36.01 | 33.34 → 33.22 ms | 50.06 → 33.73 ms |

| Warmed repeat, 10 cycles per variant | FPS, stock → event-driven | Median interval | p95 interval |
| --- | ---: | ---: | ---: |
| Opening | 31.20 → 29.80 | 33.34 → 33.35 ms | 33.64 → 33.75 ms |
| Closing | 29.64 → 35.45 | 33.34 → 33.19 ms | 33.82 → 33.63 ms |

The trace joined all 1,149 measured frames across the two runs and confirmed 323 event-driven closing responses. The median from legacy page-flip request to guest DRM delivery fell from 25.01 to 20.58 ms in the first closing comparison and from 24.61 to 20.60 ms in the repeat. The repeat measured 5.68 → 0.23 ms from native fence signal to QEMU callback. Closing cadence improved in both runs. The largest p95 change occurred in the first run. All opening frames followed the stock notification path.

The first visual capture preceded the live ISO session's wallpaper load, as confirmed by the black image and background-manager log. The measured blocks began after the wallpaper was visible and warm-up cycles had finished. In the repeat the wallpaper and tint matched across all 2,073,600 RGB pixels at opacities 0, 128, 204 and 255 in a stock, event-driven, stock sequence. Animation timings and curves came from the same extension build in every block. The disposable QEMU process was shut down after verification. Per-frame host and guest timings (`benchmarks/native/mint27-virgl-host-fence-notify-2026-12-04.json`)

## 2026-12-04 VirGL render fence and DRM page-flip timing

The Mint 27 beta VM ran Linux 7.0.0-44, Cinnamon 6.8.4 and Muffin 6.8.6 in a disposable native Wayland session with `--no-x11`. VirGL drove a 1920×1080, 60 Hz VirtIO output with two vCPUs, 2 GiB of RAM and the five GTK3 Wayland windows from the native presentation test. Every mode used the same cached one-pass tint, live previews and 260 ms opening and 240 ms closing settings.

Kernel tracing joined the legacy page-flip ioctl to the atomic state, its worker's `drm_atomic_helper_wait_for_fences`, the `virtio_gpu:controlq` DMA fence context and sequence, the primary-plane flush, vblank arming and DRM delivery. In the closing control, the worker reached the fence after 0.35 ms at the median. It waited 13.21 ms inside the VirtIO fence and armed the flip 0.33 ms after the fence helper returned. Delivery took another 10.56 ms at the median after arming. Of 170 closing flips, 167 missed the first vblank following submission. The fence helper was still waiting at that vblank for 164 of those frames. The controlq fence signaled a median 8.21 ms after the first vblank. Every measured flip in the detailed run was delivered at the first observed vblank after arming. These measurements include the guest's wait for VirGL rendering and notification. The timing inside the host renderer and physical display is outside this capture. [Linux atomic commit order](https://github.com/torvalds/linux/blob/v7.0/drivers/gpu/drm/drm_atomic_helper.c#L1906) · [VirtIO CRTC code](https://github.com/torvalds/linux/blob/v7.0/drivers/gpu/drm/virtio/virtgpu_display.c#L119)

The stage probe kept the default 2 ms delay on opening. On closing it compared the 2 ms control with a 0 ms scheduling delay and with immediate update scheduling. Immediate scheduling retains Clutter's gate for the previous pending swap. The probe applies the delay at the start of the update, so the first closing update may already have been scheduled with the previous delay. A settled redraw restores the 2 ms setting before the next opening. The probe recorded the effective delay on every measured update. The two trial paths retained buffer fences and vblank synchronization. All 2,073,600 RGB pixels matched the closing control at each of four fixed wallpaper tint opacities, 0, 128, 204 and 255. Frame probe (`benchmarks/candidates/muffin-sync-delay/muffin-frame-probe.c`)

The detailed run measured 20 cycles per mode with kernel function and DMA fence tracing. The lighter repeat measured 24 cycles per mode with DRM request and delivery tracing. The warmed ABBA BAAB confirmation began with eight stock cycles before the measured blocks and started with the 0 ms candidate. It measured 20 cycles per mode. Each block in all three runs discarded one warm-up. Cadence uses consecutive guest DRM deliveries in the first 400 ms of each action.

| Run | Closing mode | Opening FPS | Opening interval p95 | Closing FPS | Closing interval p95 |
| --- | --- | ---: | ---: | ---: | ---: |
| Detailed | 2 ms | 26.87 | 50.30 ms | 25.29 | 50.49 ms |
| Detailed | 0 ms | 27.42 | 50.12 ms | 26.76 | 50.37 ms |
| Detailed | Immediate | 26.28 | 50.20 ms | 25.33 | 50.40 ms |
| Light repeat | 2 ms | 24.82 | 81.33 ms | 24.20 | 75.01 ms |
| Light repeat | 0 ms | 26.68 | 50.24 ms | 27.10 | 50.26 ms |
| Light repeat | Immediate | 26.80 | 50.20 ms | 26.94 | 50.36 ms |
| Warmed confirmation | 2 ms | 27.48 | 50.13 ms | 26.14 | 50.20 ms |
| Warmed confirmation | 0 ms | 26.69 | 50.11 ms | 27.85 | 50.21 ms |

The first control block of the light repeat had gaps near 100 ms in both directions. The other three control blocks in that run had 27.28 FPS on opening and 26.80 FPS on closing, with p95s of 50.25 and 50.34 ms respectively. The table retains the complete run. The stock opening delay was measured in every opening frame, so the opening variation reflects session and workload timing shared by all three modes.

In the warmed confirmation, 0 ms moved the next closing update from 3.70 to 2.00 ms after the previous delivery at the median. The median closing interval was 33.40 → 33.36 ms and the native page-flip request-to-delivery time was 26.04 → 27.03 ms. Advancing the stage recovered some refresh opportunities without changing the typical interval or the long gaps. At 60 Hz a refresh slot is 16.67 ms, and the control fence typically signaled 8.21 ms after its first slot. The prototype remained in the temporary Cinnamon process. The VM returned to its original compositor and installed extension. Per-frame timings and visual comparison (`benchmarks/native/mint27-virgl-drm-page-flip-fences-2026-12-04.json`)

## 2026-12-04 Muffin native Wayland presentation with VirGL

The Mint 27 beta VM ran Cinnamon 6.8.4 and Muffin 6.8.6+mint27 in a disposable seat0 session on VT9. Cinnamon started with `--wayland --display-server --no-x11 --sm-disable`, held `/dev/dri/card1`, and reported VirGL on the native EGL/GBM backend. The regular desktop stayed on VT8. The test used one 1920×1080 output at 60 Hz, two vCPUs, 2 GiB of RAM, the same five GTK3 Wayland windows as the nested trial, and the same 260 ms opening and 240 ms closing settings.

Clutter and Cogl frame counters identified each swap. Kernel tracing matched the test process's legacy page-flip ioctl and its DRM file's delivery event. The two runs matched all 1,892 measured frames to a DRM delivery and a native Cogl presentation timestamp. In all 1,676 successive measured pairs, the next stage update began after both the previous DRM delivery and the corresponding Cogl callback. With the cached shader, opening and closing took 0.50–0.57 ms at the median inside EGL across the two runs. From page-flip request to DRM delivery, the median was 25.69–25.81 ms on opening and 25.05–25.16 ms on closing. Closing paint reached the swap in 1.82–1.84 ms at the median. The native request already went out before Clutter emitted `after-paint`. In the previous nested control, the next update began about 30 ms before the previous X Present completion, and the wait appeared inside EGL before submission. [Muffin source archive](https://mint-packages.c3sl.ufpr.br/pool/backport/m/muffin/muffin_6.8.6+mint27.tar.xz) · [Linux KMS page-flip semantics](https://docs.kernel.org/6.12/gpu/drm-kms.html) · Nested trace (`benchmarks/native/mint27-muffin-present-queue-virgl-2026-12-03.json`)

The first run alternated four blocks per variant with five measured cycles. The ABBA BAAB repeat used four blocks per one-pass variant with six measured cycles. Every block discarded one warm-up. FPS is the inverse of the mean interval between consecutive guest DRM deliveries within the first 400 ms of a transition.

| Run | Tint | Opening FPS | Opening median / p95 | Closing FPS | Closing median / p95 |
| --- | --- | ---: | ---: | ---: | ---: |
| Balanced | Stock two passes | 27.42 | 33.39 / 66.45 ms | 26.48 | 33.39 / 66.48 ms |
| Balanced | Original one pass | 27.22 | 33.35 / 50.37 ms | 27.49 | 33.34 / 50.26 ms |
| Balanced | Cached one pass | 28.32 | 33.36 / 50.00 ms | 27.24 | 33.39 / 50.24 ms |
| Repeat | Original one pass | 26.40 | 33.43 / 66.56 ms | 24.04 | 33.42 / 66.98 ms |
| Repeat | Cached one pass | 28.13 | 33.38 / 50.04 ms | 27.35 | 33.38 / 50.11 ms |

Opening gained 1.10 and 1.73 FPS with the cached one-pass shader. Closing performance varied by round. The original and cached one-pass variants produced identical wallpaper and tint RGB values at opacities 0, 128, 204 and 255 in both directions, across 2,073,600 pixels per image. The difference from stock two-pass rendering was at most two values on an 8-bit channel. The screen layout and animation settings were identical throughout. The experiment took place in the temporary Cinnamon process and the desktop returned to the original VT and installed extension. Per-frame native timings and visual comparisons (`benchmarks/native/mint27-muffin-native-wayland-virgl-2026-12-04.json`)

## 2026-12-03 Muffin paint and presentation queue with VirGL

A private Cinnamon 6.8.4 Wayland session on the Mint 27 beta VM ran Muffin 6.8.6+mint27 through EGL Xlib on fullscreen Xwayland. The nested Cogl renderer reported VirGL. The VM had two vCPUs, 2 GiB of RAM, a 1920×1080 output at 60 Hz and five GTK3 test windows. The normal Overview ran with 260 ms opening and 240 ms closing settings. The four-variant run used four measured blocks of five cycles per variant. The two-variant repeat used four blocks of six cycles per variant, ordered ABBA BAAB. Each block discarded one warm-up. FPS is the inverse of the mean interval between X Present completions in the first 400 ms of each transition.

The trace joins the Clutter update and paint signals to the Cogl swap and the X Present request and completion. Muffin waits for the offscreen view before emitting `after-paint`, then copies the texture to the Xwayland stage window and enters EGL swap. On the closing control, offscreen completion took 24.42 ms at the median in the first run and 27.69 ms in the repeat. The request took another 37.20 and 33.66 ms respectively to complete after submission. The repeat recorded 597 waits inside EGL across the complete session. Every wait returned a PresentCompleteNotify. The closing control began the next stage update about 30 ms before the previous completion, yet sent the next request only after that completion. This matches the sequence in Mesa's DRI3 loader for a nonzero swap interval. The measured X Present completions all reported Copy. Virtual DRM events also include other work on the host output. [Muffin source archive](https://mint-packages.c3sl.ufpr.br/pool/backport/m/muffin/muffin_6.8.6+mint27.tar.xz) · [Mesa DRI3 swap path](https://chromium.googlesource.com/external/gitlab.freedesktop.org/mesa/mesa/+/3bc9950ca14683a2b1428bdf9ef8692e6854dd24/src/gallium/frontends/dri/loader_dri3_helper.c#1105)

The scheduling trial cleared `target_msc` on the synchronous X Present requests during closing. Xwayland chose the next eligible presentation while buffer fences, Present options and the EGL swap interval stayed in effect. Across 586 pairs of successive closing frames in the control and trial, the completion counter matched the original driver target, one past the preceding completion. The trial therefore showed no advance in the window's reported media stream counter (MSC). The probe changed no opening request. Both paths used the cached fused tint shader and the same animations. In each run the wallpaper and tint matched exactly at each sampled opacity of 0, 128, 204 and 255 across all 2,073,600 RGB pixels.

| Run | Transition | FPS, control → trial | Median interval | p95 interval |
| --- | --- | ---: | ---: | ---: |
| Balanced | Open | 21.54 → 21.56 | 49.23 → 48.37 ms | 67.96 → 66.82 ms |
| Balanced | Close | 19.87 → 21.29 | 50.50 → 47.94 ms | 70.56 → 70.37 ms |
| Repeat | Open | 21.20 → 20.29 | 49.29 → 50.20 ms | 67.52 → 67.96 ms |
| Repeat | Close | 21.07 → 21.14 | 49.18 → 49.53 ms | 67.51 → 67.56 ms |

The first run reduced median closing latency from `after-paint` to completion from 53.70 to 49.41 ms. The repeat went from 47.10 to 52.33 ms. A separate trial replaced the offscreen finish with a flush. The offscreen median fell from 24.42 to 0.31 ms, the wait from swap entry to X Present submission grew from 5.41 to 31.68 ms and total paint-to-completion latency grew from 73.32 to 79.03 ms. The target change stayed experimental because its gains varied between runs and opening cadence fell in the repeat. The private session ended with the main Cinnamon process and installed extension intact. Native probe (`benchmarks/candidates/muffin-present-queue/README.md`) · Per-frame and visual comparison data (`benchmarks/native/mint27-muffin-present-queue-virgl-2026-12-03.json`)

## 2026-12-03 Muffin fused tint pipeline reuse with VirGL

The Mint 27 beta VM ran Cinnamon 6.8.4 and Muffin 6.8.6+mint27 with two vCPUs and 2 GiB of RAM. The private Wayland compositor reported VirGL through fullscreen Xwayland at 1920×1080 and 60 Hz. Every run used five GTK3 windows, the original animation settings, four blocks per variant, six measured cycles per block and one discarded warm-up per block. The first 400 ms after each command supplied the frame intervals.

The tested approaches reused one mutable pipeline, retained immutable derivatives by 8-bit opacity, and sampled the gradient directly at scale-1 texel centres. The final probe combined immutable pipelines and linear sampling for opening with immutable pipelines and direct sampling for closing. It created two base pipelines and 29 opacity derivatives. It reused 525 derivatives and skipped 1,088 separate shade draws, of which 204 used direct sampling. No fused paint fell back. At four representative opacities, all 2,073,600 RGB pixels in each of the two paths matched the original fused shader.

| Source | Transition | FPS, two passes / original fused / revised fused | Median interval | p95 interval |
| --- | --- | ---: | ---: | ---: |
| Isolated window X Present | Open | 21.63 / 20.74 / 22.14 | 47.72 / 49.12 / 47.54 ms | 68.23 / 69.47 / 67.39 ms |
| Isolated window X Present | Close | 21.31 / 22.05 / 20.80 | 48.11 / 45.97 / 49.53 ms | 68.04 / 67.73 / 68.10 ms |
| Virtual output DRM | Open | 21.56 / 21.47 / 22.19 | 49.97 / 49.98 / 49.90 ms | 66.80 / 66.79 / 66.71 ms |
| Virtual output DRM | Close | 21.89 / 22.40 / 21.30 | 49.83 / 49.86 / 49.94 ms | 66.79 / 66.81 / 66.76 ms |

The final variant increased the isolated-window opening cadence and shortened the opening paint median from 22.38 to 20.63 ms against the original shader. Closing cadence fell on both the isolated window and the display. Direct sampling on both transitions improved closing in its separate trial and reduced opening cadence. The combined path did not reproduce that closing improvement. The X Present events are pixmap completions in the isolated stage window. The parent DRM events include other host compositor updates. The private session ended and the VM kept its original compositor and extension. Full final capture and earlier block summaries (`benchmarks/native/mint27-muffin-fused-tint-cache-virgl-2026-12-03.json`)

## 2026-12-03 Muffin wallpaper and tint in one Cogl draw

A private Cinnamon 6.8.4 Wayland compositor ran on the Mint 27 beta VM using Muffin 6.8.6+mint27 and a fullscreen Xwayland host window at 1920×1080 and 60 Hz. The compositor itself reported `virgl (Mesa Intel(R) Graphics (RPL-U))`. It used a separate configuration directory, runtime directory, Xwayland display and D-Bus session. Five GTK3 windows exercised the regular Overview with live previews and the same animation settings in both paths.

The native trial module (`benchmarks/candidates/muffin-fused-tint/fused-tint.c`) added the premultiplied Cairo gradient to the wallpaper's Cogl fragment shader and used the existing shade actor's animated opacity. The candidate created 601 tinted paint nodes and skipped 601 separate shade draws, with zero fallbacks. The entire 1920×1080 background-only capture was compared at opacities 0, 128, 204 and 255. Maximum RGB differences on an 8-bit channel were 0, 1, 2 and 1 respectively. The test module is pinned to the single-monitor trial geometry and Muffin ABI.

| Source | Transition | FPS, reference → fused | Median interval, reference → fused | p95 interval, reference → fused |
| --- | --- | ---: | ---: | ---: |
| Virtual output DRM | Open | 19.70 → 22.09 | 33.55 → 33.61 ms | 153.35 → 83.08 ms |
| Virtual output DRM | Close | 23.77 → 22.97 | 33.69 → 33.68 ms | 66.59 → 66.59 ms |
| Private Muffin stage | Open | 28.91 → 28.22 | 33.54 → 33.58 ms | 55.96 → 58.58 ms |
| Private Muffin stage | Close | 27.51 → 26.12 | 33.63 → 33.94 ms | 59.07 → 63.17 ms |

The trial used two balanced orders and 24 measured openings and closings per variant. Each block discarded one warm-up. Intervals use two endpoints within the first 400 ms of an action. The median native `before-paint` to `after-paint` duration fell from 18.59 to 17.42 ms on opening and from 19.40 to 17.64 ms on closing. The nested Cogl feedback had no per-frame presentation timestamp. The DRM rows measure delivery on the VM's virtual output and include the compositor hosting the fullscreen window. The private stage rows count paints. The opening benefit varied between blocks and stage cadence fell slightly in both directions. The main Cinnamon process kept its original modules and the private session and probes were closed. Per-cycle measurements and visual comparison (`benchmarks/native/mint27-muffin-fused-tint-virgl-2026-12-03.json`)

## 2026-12-03 Overview wallpaper and tint with VirGL

The active Mint 27 Wayland session ran Cinnamon 6.8.4, Muffin 6.8.6+mint27, and VirGL on one 1920×1080 output at 60 Hz. Five GTK3 windows occupied a temporary workspace in normal Overview mode. The variants rendered the same vertical CSS gradient at 1 or 64 logical pixels wide and scaled it horizontally across the display. In background-only captures, all 1,996,800 pixels outside the bottom panel matched at tint opacities 0, 128, 204 and 255 for each variant.

Each width ran in two balanced sequences of four blocks, with six measured cycles and one warm-up per block. FPS is the cadence of guest DRM vblank deliveries during the first 400 ms after each show or hide. Intervals never cross actions. Stage paint timings use Clutter `before-paint` and `after-paint` without a GPU fence.

| Variant | Transition | DRM deliveries/s, reference → candidate | Median interval, reference → candidate | p95 interval, reference → candidate |
| --- | --- | ---: | ---: | ---: |
| 1 pixel | Open | 26.31 → 27.02 | 33.36 → 33.34 ms | 50.54 → 50.19 ms |
| 1 pixel | Close | 25.85 → 24.80 | 33.38 → 33.43 ms | 50.45 → 66.68 ms |
| 64 pixels | Open | 25.99 → 24.45 | 33.42 → 33.38 ms | 52.07 → 66.99 ms |
| 64 pixels | Close | 23.75 → 25.79 | 33.43 → 33.43 ms | 66.88 → 50.48 ms |

Both widths reduced the amount of gradient data. The 1-pixel variant increased the closing p95 in both run orders. The 64-pixel variant increased the opening p95, with variation between groups. The reference runtime was restored. Candidate patch (`benchmarks/candidates/overview-gradient-strip.patch`) · Per-cycle data and pixel comparisons (`benchmarks/native/mint27-overview-wallpaper-virgl-2026-12-03.json`)

### Wallpaper tint and live previews

A separate test used the 1-pixel variant as its reference and removed each component from paint in alternating order. The tint mask left the wallpaper and live previews visible. The preview mask hid only preview textures and preserved their geometry and native motion. Median stage paint time was 5.05 ms opening and 5.86 ms closing with the full scene. It fell to 4.00 and 4.25 ms with the tint hidden, and to 4.74 and 4.95 ms with preview textures hidden. Presentation cadence varied by direction and component. The tests restored the original workspace, windows, and open Overview state, and disconnected the probes.

## 2026-12-03 Muffin sync-delay trial in isolated Mint 27 Wayland

The Mint 27 beta VM ran Cinnamon 6.8.4 and Muffin 6.8.6+mint27 with two vCPUs and 2 GiB of RAM. The test used a private nested Cinnamon session on Xvfb with software rendering, a 1920×1080 mode configured at 60 Hz, five visible GTK3 windows, normal Overview mode and animations enabled. The native probe (`benchmarks/candidates/muffin-sync-delay/muffin-frame-probe.c`) changed `clutter_stage_set_sync_delay` from the shipped 2 ms to 0 ms, allowing an update to start up to 2 ms earlier for a given predicted presentation. The pending-swap gate remained in place. The probe verified the effective value for each block in 2/0/0/2 ms order, with four measured cycles after one warm-up per block.

| Transition | Paints/s, 2 → 0 ms | Median paint interval, 2 → 0 ms | p95 paint interval, 2 → 0 ms |
| --- | ---: | ---: | ---: |
| Open | 7.73 → 6.65 | 112 → 150 ms | 226 → 212 ms |
| Close | 6.94 → 6.19 | 137 → 168 ms | 202 → 249 ms |

Each row has 17 consecutive `after-paint` intervals per variant measured during live window motion. The nested backend returned zero for the presentation timestamp, so these figures describe compositor paint cadence. The first paint during opening arrived at a median of 217 → 195 ms from the command. During closing it took 120 → 129 ms. The 0 ms variant was discarded for this workload. The private session ended at 2 ms and the test probe was absent from the desktop compositor.

### Overview component cost

At the shipped delay, hiding only the wallpaper actor kept the tint, window motion and controls in place. Two runs reversed the order of the wallpaper and preview tests. Using the final unmodified scene in each run as the reference, the median `before-paint` to `after-paint` duration changed from 68 → 51 ms and 69 → 43 ms when opening, and 72 → 59 ms and 70 → 51 ms when closing. Hiding the five preview textures while retaining their geometry and motion gave inconsistent results. Two unmodified controls in the second run also showed substantial variation. This ranks wallpaper paint for the software-rendered workload. The corresponding component costs on Virtio GPU were outside the test.

In a separate synchronous profile with three warm cycles, opening took 33 ms at the median. Creating the window overlay controls used 6.4 ms and setting the preview positions used 3.1 ms of measured self time. Closing took 7.6 ms, including 2.9 ms assigning return positions. The search controls were deferred during window entry in this scenario. First-use search and typing were outside the profile. Per-cycle intervals, component results and method (`benchmarks/native/mint27-muffin-sync-delay-2026-12-03.json`)

## 2026-12-03 Workspace OSD and redraw scheduling on Mint 27 Wayland

Cinnamon's window manager displays the workspace OSD in its native switch handler, including switches while Overview holds a modal. Modern Overview also requested it during workspace slides, crossfades and swipe settlement. The extension now relies on the native notification. Six round trips with five GTK windows recorded exactly two OSD calls per switch before the revision and one per switch after it. Native pointer swipes also produced one notification per switch in both directions. The VM retained its OSD preference and returned to the original workspace. `npm run validate` passed.

| Overview switch | Median command time, reference → revised | Median time to first DRM delivery after paint, reference → revised |
| --- | ---: | ---: |
| To the empty workspace | 51 → 32 ms | 160 → 93 ms |
| Back to the five-window workspace | 47 → 34 ms | 183 → 90 ms |

The installed extension revisions ran consecutively in the same session. These timings capture the full command or the virtual output's first DRM delivery respectively. The run order and shared VM load can contribute to the timing difference. The OSD call counts document the duplicated work directly.

A separate ABBA test requested a stage redraw just before each action. On the native desktop the median first DRM delivery was 196 → 105 ms toward the empty workspace and 100 → 140 ms on return. With Overview, opening was 181 → 161 ms and closing was 78 → 103 ms. Both paths used the same 60 Hz virtual output and a 400 ms capture window. The redraw hint was discarded because the result varied by action. The current Cinnamon runtime exposes the public redraw request but does not expose the native stage sync-delay controls to CJS.

## 2026-12-02 Muffin frame scheduling and virtual display delivery

The Mint 27 Wayland VM ran Muffin 6.8.6 with two vCPUs, 2 GiB and one Virtio GPU output at 1920×1080 and 60 Hz. Independent tracefs instances used the monotonic clock for the kernel's DRM delivery events and the Cinnamon process's page-flip requests. Clutter supplied stage update and paint timestamps. The table uses the confirmed request-and-delivery capture. It aggregates the first 400 ms after each command and drops one warm-up per direction.

| Action | Cadence of DRM delivery | p95 between DRM deliveries |
| --- | ---: | ---: |
| Open with five windows | 25.4/s | 50 ms |
| Close with five windows | 23.6/s | 66 ms |
| Switch to the empty workspace | 20.3/s | 83 ms |
| Return to the workspace with five windows | 19.4/s | 84 ms |

The 526 matching ioctl requests were legacy `DRM_IOCTL_MODE_PAGE_FLIP`. Opening with five windows took 41 ms of synchronous preparation at the median. Once frames were flowing, the median from stage update to `after-paint` was 5.0 ms for opening and 5.7 ms for closing. From page-flip request to DRM delivery it was 25.4 and 26.2 ms respectively. Returning to an occupied workspace also had long gaps before the next stage update, with a p95 of 47 ms from the preceding DRM delivery. The equivalent DRM-only capture observed about 51 ms p95 for opening and 84 ms for both directions of workspace switching. These timestamps measure guest DRM event delivery. GPU fences and physical display scan-out were outside the capture.

The exact Muffin source confirms that Clutter withholds the next stage update while a swap is pending, and that this build uses the non-atomic KMS backend. Mutter 51 carries per-output frame clocks, a state for two dispatched frames, and timing estimates based on when KMS is ready. The differences affect when frames can be prepared and sent. The earlier experimental timeline-only helper was checked again and still jumped 121 ms under recurring missed refreshes. [Muffin 6.8.6 source archive](https://mint-packages.c3sl.ufpr.br/pool/backport/m/muffin/muffin_6.8.6+mint27.tar.xz) · [Mutter 51 frame clock](https://raw.githubusercontent.com/GNOME/mutter/51.0/clutter/clutter/clutter-frame-clock.c)

All capture cycles restored the original workspace and closed the GTK fixtures. The stage probes disconnected and the tracefs instances were removed. The Cinnamon session stayed active. Per-interval measurements (`benchmarks/native/mint27-muffin-frame-clock-2026-12-02.json`)

## 2026-12-02 GNOME Shell and Cinnamon on the same VM

The active Ubuntu session ran GNOME Shell and Mutter 50.1. The Cinnamon session ran Cinnamon 6.8.4 and Muffin 6.8.6 with the revised Overview in normal mode. Both sessions used Wayland, two vCPUs, 2 GiB of RAM, one 1920×1080 virtual display at 60 Hz and five temporary GTK windows. Each desktop placed its own test windows. The benchmark computed p95 intervals between paint events in the first 500 ms after each action, including settling paints. The GNOME trace used Mutter's Sysprof `after_paint` marks. Cinnamon used Clutter `after-paint` and the clean repeat is shown here.

| Action | GNOME 50.1 paint interval p95 | Cinnamon paint interval p95 |
| --- | ---: | ---: |
| Open Overview | 217 ms | 62 ms |
| Close Overview | 93 ms | 60 ms |
| Switch to empty workspace | 89 ms | 54 ms |
| Return to workspace with five windows | 112 ms | 171 ms |

Each opening and closing row includes eight cycles after one warm-up. Each workspace row includes five cycles after one warm-up. The first Cinnamon sample measured 93, 70, 136 and 262 ms respectively, showing substantial variation on the VM. Workspace switching used the existing keyboard shortcut on GNOME and workspace activation in Cinnamon. GNOME 51 was reviewed in source. It keeps the same overview easing families and moves frame scheduling improvements into Mutter. [Overview controls in GNOME 51.0](https://raw.githubusercontent.com/GNOME/gnome-shell/51.0/js/ui/overviewControls.js) · [GNOME 51 release notes](https://release.gnome.org/51/#display-and-performance)

The follow-up Cinnamon A/B removed the programmatic easing of `St.Adjustment.value` while leaving the workspace actor transitions responsible for motion. Six round trips per revision reduced median adjustment notifications from two to one in each direction. The p95 paint interval in the first 500 ms moved from 143 to 221 ms toward the empty workspace and from 245 to 107 ms on return. The A/B confirms the notification reduction. Frame timing varied by direction and between runs.

With the revision loaded in the VM, Wayland pointer input still switched in both directions, cancelled a short drag, and took over a workspace transition in progress. The smoke test ended with Overview closed and no pointer or modal grab.

After the first Cinnamon sample had been written, closing the fixture and immediately restoring the original workspace triggered a native SIGSEGV in Muffin's `window_is_desktop_component` path during `switch-workspace`. The trace crossed the CJS GI bridge without naming the JavaScript callback. After a fresh login, returning to the original workspace before closing the fixture completed normally. The clean repeat left workspace 1 active, Overview closed and zero test windows.

## 2026-12-02 Mint 27 beta Overview performance

Workspace swipes apply the most recent pointer position before the next redraw and flush pending movement on release. A controlled burst in the VM's Wayland session sent 112 motion events per swipe. The reference made 107 scroll adjustment writes per swipe. The revised handler made 12–14. The native drop surface now participates in picking without painting a full-size translucent rectangle.

The lightweight Wayland mode uses a flat, opaque backdrop during window handoffs with live previews enabled. Workspace monitors build the empty-state label when it is first needed. With five windows on one of six workspaces, the simulated opening created 92 actors, down from 110. `npm run validate` passed, including the burst/release and empty-state regressions.

The isolated Wayland comparison used Cinnamon 6.8.4, two vCPUs, 2 GiB of RAM, one 1920×1080 display and five visible GTK windows. Animations were enabled for both versions under the software renderer. The table aggregates five warm cycles per mode and counts Clutter `after-paint` intervals during clone motion. These measurements describe compositor paint cadence. Display presentation and input latency require separate instrumentation.

| Mode and transition | Paints/s reference → revised | p95 paint interval reference → revised |
| --- | ---: | ---: |
| Normal opening | 8.1 → 12.8 | 213 → 111 ms |
| Normal closing | 7.6 → 9.4 | 241 → 148 ms |
| Lightweight opening | 11.1 → 15.9 | 133 → 90 ms |
| Lightweight closing | 10.3 → 11.3 | 172 → 149 ms |

The median interval from the normal closing clone request to the first paint rose from 41 to 77 ms in this sample. Repeat runs on the accelerated desktop are needed to assess that delay and generalize the frame timings.

Virtual pointer input in the isolated Wayland session switched workspaces in both directions, cancelled a short swipe, and took over an interrupted workspace transition. Calculator launched twice on its drop workspace after input had already switched back to the previous workspace. A drag also moved one of those existing test windows to the next workspace. The revised extension loaded in the main Wayland session with Overview closed and no residual modal grab. The reload added only informational Overview messages to `.xsession-errors`.

## 2026-12-02 Mint 27 beta delayed app launch and mouse swipe

On Cinnamon 6.8.4 Wayland, the mouse switched between workspaces 3 and 4 in both directions after dragging roughly 24% of the screen width. A short, slow drag cancelled. A drag started during the previous workspace animation used the workspace that was already active. The extension's workspace view now receives the destination directly from its own Overview signal, while Cinnamon's public GObject signal receives the gesture result.

The Calculator was dragged from the grid to workspace 4 twice. The test switched back to workspace 3 before either window was created, once immediately after release and once 120 ms later. Both windows ended in workspace 4 while workspace 3 stayed active, including after closing Overview in the second run. Pre-existing Calculator windows kept their workspace. On Wayland the drop passes the workspace to the launch context and follows the matching new window without activating the destination workspace. The placement listener expires after 30 seconds or when the extension is disabled.

`npm run validate` covers a partial mouse swipe during a workspace animation and concurrent launches whose windows arrive in reverse order. The native checks used one virtual monitor and Calculator.

## 2026-12-01 Mint 27 beta keyboard, menus and dragging

Native input on Cinnamon 6.8.4 exercised the configured Super shortcut and a temporary Ctrl+F8 binding in the VM's Wayland session and a nested X11 session with a separate profile. A single Super opens Workspaces or closes a settled Workspaces view. A double tap from the desktop opens Apps, and the next Super returns to Workspaces. The test restored the original binding.

On both backends, pointer input reached the app menu above the Overview, and activating a menu item launched Calculator. Holding a grid icon or window preview at the screen edge changed workspaces. Dropping Calculator opened it in the destination workspace while that workspace remained active, Escape returned a cancelled app drag to the grid, and dropping a window moved it to the destination. The Wayland test also started the window drag during its hover transition.

`npm run validate` passed, including regressions for the native modal action and layer, the hover transition at drag start, and app-drop acceptance and cancellation. The VM checks used a single virtual monitor.

## 2026-12-01 Mint 27 beta compatibility

The VM used two vCPUs, 2 GiB of RAM, one 1920×1080 display, Cinnamon 6.8.4, Muffin 6.8.6 and CJS 140.3. The runtime package passed a clean install, an update, standard activation and deactivation, and the uninstall guard with the extension enabled. Preferences survived the install cycle. A new desktop login loaded the updated modules after disable and re-enable left the old modules cached.

The Wayland and X11 sessions passed opening and closing on an empty workspace and with three GTK windows focused or minimized. Both normal and lightweight modes showed real previews and captions. Pointer and keyboard events exercised the workspace swipe, window drag cancellation, dropping a window onto an adjacent workspace, grid navigation, the app context menu, app search, calculator results, launching Calculator from the grid, the optional panel launcher and the Cinnamon preferences window.

Cinnamon 6.8 declares the background press and swipe completion signals as GObject signals with zero and one parameters respectively. The old bridge passed two parameters to each and Cinnamon rejected both emissions. A real background swipe reached both native listeners after the fix. The panel launcher also uses Cinnamon 6.8's zone size without reading the deprecated height getter. The probe observed one read from launcher creation before the change and zero reads from the launcher after it. The tests collected new session log entries separately from the historical log. The updated diagnostic also finds extension UUIDs in stack frames and reads the rotated session log.

A quick context-menu dismissal could leave Cinnamon's popup rendering reference pointing at a destroyed actor. A controlled X11 reproduction confirmed the stale reference before the change and verified its release with the corrected app-menu controller. Cleanup clears the reference only when it belongs to the menu being destroyed. This also covers the integrated panel launcher's native menu.

The Wayland trace attributed all 44 remaining deprecated height reads to the panel bridge. In Cinnamon 6.8 the panel and its actor are the same object, so the inherited height getter also warned during placement and Overview layout. Using the actor's native `get_height()` preserved the 40 px panel and the 1920×1040 usable area. The package was updated and the two corrected methods were loaded into the running Wayland session to avoid another logout. All 12 checks passed on the final run. The new `.xsession-errors` window contained no warnings or errors and the test restored the settings it captured at the start. The last panel geometry adjustment was retested on Wayland.

`npm run validate` passed with regressions for the legacy Cinnamon path, the GObject signal payloads, the panel launcher and popup cleanup. The native loader and module tests also passed on the VM's CJS 140.3. This round checked compatibility and functional behavior on one virtual display.

## 2026-11-05 app Grid hover sharpness

Removed the 1.025 scale transform from app buttons during hover, keyboard focus and context-menu selection. Scaling the entire button also resampled its existing icon/text textures. Color feedback remains theme-derived; viewport edge clearance no longer reserves space for zoom.

The new hover/focus regression fails on the previous build (1.025 versus 1), then passes with animations both enabled and disabled. Popup selection remains visible at native scale; existing geometry tests cover the viewport edges at four display scales and taller-label keyboard scrolling. The full source/runtime/native validator passed. The corrected module was applied to the live session with backup and native lifecycle cleanup. Live checks found the new Grid prototype, a 64×64 icon and unit icon/button scale; closing released the modal and left one Overview root. All thirteen installed JS modules match the build and persisted preferences are unchanged. User visual confirmation remains pending.

Evidence and the previous appGrid module are under `benchmarks/audit/2026-11-05/grid-hover/`.

## 2026-10-23 performance and practical validation

Four reductions preserve the current search ranking, layout, native transitions, user durations and configuration:

- Application metadata reuses the four normalized fields when building word arrays: 600 entries require 2,400 normalizations instead of 4,800.
- Grid measurements select the first populated row through the mounted-row set. Four stationary viewport updates near the catalog end require four button reads instead of 2,164 for 600 apps or 4,564 for 1,200 apps. The visually first mounted row remains the sample even when Set insertion order differs.
- Recent-file scanning scores the name before reading modification metadata. Nonmatches skip that native call; matching files retain scoring, asynchronous validation, cancellation, backpressure and deadlines.
- A layout pass snapshots each overlay's heights once for fitting and row alignment. Twelve previews require 84 preferred-size calls instead of 120 in the same simulated workload, and 12 height measurements instead of 24. Targets are identical. The next pass reads the current metrics again, including after font/theme/scale changes.

These are deterministic work reductions, not FPS measurements. `tests/performance-benchmark.js` and `tests/fluidity-benchmark.js` accept an absolute runtime-root argument for identical baseline/candidate runs. Three Grid regressions, a layout snapshot/refresh regression and a recent-metadata regression cover the changed paths. Existing geometry, relevance, focus, DND and lifecycle gates continue to run.

Native measurement also needed corrections: CPU/I/O use enclosing snapshots and explicitly report boundary shoulders and lower/upper bounds; paint intervals require both endpoints inside the phase; clone capture preserves existing callbacks without injecting per-frame JavaScript; concurrent captures cannot overwrite the active owner. GVariant string parsing accepts either quote style. Collection waits for actual completion with a bounded timeout because synchronous scene preparation adds time beyond the sum of timers. Ten measurement regression cases cover these contracts.

The original compiled/source baseline, candidate work counters, validation log and practical comparison evidence are under `benchmarks/audit/2026-10-23/performance/`. The first visual attempt was safely cancelled during final idle because the old fixed-duration collector stopped early; its log, capture and restored-installation record remain in `attempt1/`.

The completed live sequence was A1/B1/B2/A2, with 20-second pauses, five normal windows and two 1920×1080 monitors in X11. Each round exercised six window openings/closings, Apps and three searches, with 60 captured transitions finishing normally (240 total) and no action errors. User preferences stayed at 130/120 ms for windows, 140/130 ms for an empty desktop, zero opening delay, animations enabled and privacy disabled. All persisted setting values were checked on each switch. The final candidate's thirteen installed JS modules match the compiled build; final health found one Overview root, no modal, no active benchmark hook/profiler and a closed Overview.

Whole-capture CPU brackets were 9.81/9.87 seconds for A and 9.85/9.16 seconds for B across approximately 22.7-second rounds. Whole-Cinnamon PSS peaks were 162.1/156.0 MiB for A and 165.1/154.2 MiB for B; physical reads ranged from 1.11 to 2.26 MiB, with zero charged physical writes during the captured workloads. These measurements do not establish a repeatable FPS or memory gain: cadence varied, only two rounds per variant were captured, cached importers/GTypes confound RAM, and process counters include other desktop work. Whole-capture counters avoid double-counting overlapping per-phase bracket shoulders. CPU/I/O bounds, raw samples, motion events and the summary are retained in JSON.

Window identities, monitors and minimized state stayed fixed across all four rounds. Meta.Rectangle serialized as an empty object, so frame geometry was not verified by the saved comparison; the reproducer now explicitly serializes x/y/width/height. This limitation is recorded in the session evidence. The run was after module reloads in an existing login, not a cold-login test; no session restart or application closure was performed. The user reported being away and unable to observe the sequence: visual validation must be repeated when they are available. A future equivalent fresh-login capture also remains pending. Retained diagnostic CJS namespaces last until logout. The full source/runtime/native validation passed again after the measurement fixes (`validation-final.log`).

## 2026-10-20 settings and distribution review

The review covers runtime preference validation, persistence and schema migration, ownership of panel placement, settings-window loading/import/editing, installation/update/uninstallation and package assembly. Confirmed corrections:

- Native settings controls now display the same boolean policy as the runtime and accept malformed icon values without aborting the preferences window. The five switches canonicalize their UI model without writing on load; the icon chooser displays its default for invalid types. The panel runtime also rejects nonstring icons and nonnumeric sizes instead of coercing booleans, null or numeric strings into different values. Seven numeric fields keep their inclusive bounds.
- Displaying loaded/imported numeric values no longer schedules an extra write. A pending edit cannot overwrite a later import even when the displayed number stays unchanged. Native Python equality between booleans and 0/1 is handled when the user makes a real edit. Valid preferences are preserved; an explicit import or later edit can persist canonical boolean values for previously invalid input.
- The panel appearance section follows the main shortcut switch, while its icon/size rows follow customization. Controls no longer remain visible after hiding the panel shortcut. Three pages and thirteen fields remain, with native vertical scrolling and resizing.
- Install and uninstall share the same destination lock. An uninstall waiting for an installation removes its published result instead of letting that installation recreate the extension afterward. Updates and uninstalls preserve modern/legacy preference files and unrelated extensions/catalogs.
- Runtime module rollback now includes the user gettext catalogs. Previous catalogs, including symlinks, are restored after failed publication or later failure; newly introduced catalogs are removed. The four source/runtime ZIP/tar archives exclude Python bytecode/cache files.
- The test settings adapter now follows the installed Cinnamon contract: `setValue()` saves silently, while explicit external changes emit old/new values and `settings-changed`. UI simulations use the external-change helper, and native settings methods are separately exercised with memory-only storage.

There are 25 new scenario tests: fifteen native-settings/migration/lifecycle cases, two runtime preference-value cases, three distribution cases and five installer-locale rollback cases. The existing widget suite now checks 166 combinations/guards plus schema dependencies. Source and packaged gates run the runtime/widget checks; the source gates additionally run distribution/packaging tests, whose fixtures need project scripts. The full validator also runs all prior Grid, Search, Overview, lifecycle, module, gettext, build-integrity and installer checks.

An isolated real GTK Broadway window verified all thirteen controls with malformed initial values: the file remained byte-for-byte unchanged, with zero saves or notifications on load. Then 106 legitimate imports and 40 actual edits produced exactly 146 saves and 146 notifications, including imports during pending numeric edits. Panel dependencies, page changes and 800×600/350/240 resizing/scrolling passed. Separate CJS checks execute the installed `settings.js` with real Gio/Cinnamon file I/O under temporary HOME/XDG directories: clean defaults, reopening persisted values, schema upgrades, inclusive endpoints, new-key defaults, legacy-only read/write and modern-file precedence passed without diagnostics. Shell-manager registration and GUI DBus notifications are isolated; the user's session/configuration is not used as the test destination.

Evidence, native reproducers, targeted/full validation logs and source/runtime hashes are under `benchmarks/audit/2026-10-20/settings-distribution/`. The GTK fixture can be rerun with `python3 preferences-native.py --runtime-root /absolute/path/to/assets-or-runtime`; `settings-files-native.py` runs the native persistence fixture with temporary directories. Settings defaults, approved motion and version are unchanged. The build is not installed in the current session. Physical interaction/appearance in the user's desktop and Wayland remain session checks; these results establish tested configuration/distribution behavior, not FPS or exhaustive recovery from every native filesystem failure.

## 2026-10-19 application Grid review

This review follows the native application menu tree, category visibility, catalog caching and installation notifications; Grid virtualization, keyboard navigation and scroll geometry; icon creation and fallback; popup actions, theme bindings and cleanup; and catalog refreshes shared with Search. Confirmed corrections:

- Skip native `CMenu.TreeDirectory.get_is_nodisplay()` categories before recursion. Cinnamon's shared tree uses `INCLUDE_NODISPLAY`, so filtering individual apps alone previously exposed apps belonging exclusively to hidden categories. Visible categories still deduplicate their shared entries. CMenu already handles `Hidden`, `OnlyShowIn` and `NotShowIn`; the existing app-level NoDisplay filter remains.
- Preserve the source app when rebuilding while its popup owns focus. A removed app transfers Grid focus to the surviving neighbor at its former index, bounded to the final app. An empty Grid returns its keyboard owner to Search. Rebuilds do not steal external Search focus.
- Dismiss a popup on a fresh button press on its source, including descendants and all mouse buttons, using Cinnamon's `menuEventFilter`. The dismissal is consumed before the source can launch an app or a new window. The release that initially opened the menu, sibling feedback, nested menus and subsequent normal activation retain their native behavior.
- Refresh cached Search app names, descriptions and icons when the catalog changes while keeping the result actor and keyboard selection. Native `Cinnamon.App` identity survives desktop edits, and an existing `St.Icon` keeps its old GIcon. The icon is replaced and released only when the catalog entry changes; ordinary query refinement reuses it. A retained, hidden description label supports descriptions being added or removed without losing theme bindings or focus.

Both source and packaged validators include 20 new regression scenarios: five in `grid-catalog-regressions.js`, six in `grid-navigation-regressions.js`, eight in `grid-search-refresh-regressions.js`, and one table-driven popup-source scenario in `theme-menu-regressions.js`. The existing Grid geometry suite covers first/last-row clipping, asymmetric padding, theme/font geometry, scaling, keyboard reveal and mounted-row work. Existing theme, icon-fallback, missing-icon cache invalidation, catalog loading, activation and virtualization suites also run in the full validator.

The isolated native `catalog-native.py` fixture uses private temporary XDG directories and the installed Cinnamon/CMenu GI libraries. It verifies category and desktop visibility, deduplication, installed-changed after desktop addition/edit/removal, preserved App identity and old/new native St.Icon GIcon snapshots. It changes no user application, menu or settings. The installed `PopupMenuManager` class is separately evaluated against the regression actors for the 26 theme/menu scenarios; this checks native JavaScript event logic, not graphical rendering.

Full validation, before/after failures and passing targeted results, the native reproducer, source/runtime hashes and limits are recorded under `benchmarks/audit/2026-10-19/grid/`. This stage does not change approved motion, durations, preferences or application relevance. The project runtime is rebuilt, not installed in the active session. Physical scrolling, visual icon rendering at different resolutions/themes and package-manager integration remain session checks; a viewport smaller than a full app cell still needs scrolling. No FPS improvement is inferred from these logic tests.

## 2026-10-19 search review

The search review follows application/file relevance, arithmetic, Web destinations, delayed rendering and file providers, activation, cancellation, menus, focus and keyboard navigation through the source and installed native contracts. Confirmed corrections:

- Calculator final formatting no longer changes exact JavaScript safe integers above twelve significant digits (`1234567890123+1` previously became `1234567890120`). Fractional formatting retains the existing twelve-significant-digit policy; this is not arbitrary-precision arithmetic.
- Bare domains with internal hyphens/digits and ports retain their HTTPS destination (`www.my-app.com`, `v2.api2.example.com`, `example.com:8080/path`). Whitespace and empty HTTP authorities route to the encoded Web search action. HTTP/HTTPS forwarding keeps its existing scope; routing is not a complete URI grammar validator, and non-HTTP schemes retain the prior search fallback.
- Cinnamon DocSystem caches deleted recent files. Matching recent paths are now checked with `Gio.File.query_info_async` before becoming candidates or counting toward the traversal shortcut. Nonmatching metadata causes no I/O. At most eight validations run simultaneously, under the existing query token and deadline; completion resumes scanning without idle polling when the I/O cap is full. Late callbacks finish their native result, then respect cancellation, destruction, query replacement and the current idle owner. Directory type is preserved.
- Explicit row activation cancels an earlier deferred Enter before launching. Closing cancels queued rendering, local work and pending activation while retaining the visible rows for the closing fade, including when temporary visibility keeps the scene mapped.
- Spaces alone no longer leave search entrance pending or window legends/input suppressed. Native input text is preserved, and focus follows the restored surface.

The normal source and packaged validators include 34 new scenarios: eight in `search-values-regressions.js`, fourteen in `search-async-regressions.js` and twelve in `search-interaction-regressions.js`. They cover exact/prefix/contains and metadata ranking, accents/initials/typos, filename terms, calculator precedence/extremes and safe-integer boundaries, URL routing, deleted/duplicate/nonmatching recent records, bounded validation, errors/stalls/late replies, activation replacement, closing, whitespace, keyboard focus and popup ownership. PageUp/PageDown remain fixed at five positions and Home/End retain their boundaries. The existing recent-file mocks now model asynchronous metadata checks; related fluidity assertions drain those completions and check the eight-request bound.

`bash scripts/validate.sh` passed, including all earlier suites, TypeScript/module contracts, native CJS/Gio checks, translations, security gates and installation rollback. Separate real GI checks seeded only an isolated temporary `recently-used.xbel`, confirmed DocSystem retained a deleted record, and exercised `query_info_async/query_info_finish` for regular files, directories, missing files, cancellation and paths with percent/hash/accent characters. These checks ran without graphical interaction or warnings. The native reproducer and results, preceding-runtime failures, passing targeted results, full validation log and source/runtime hashes are in `benchmarks/audit/2026-10-19/search/`.

No application/file relevance weights, search budgets, page-navigation policy, motion constants or preferences were changed. The runtime was rebuilt but not installed into the active session. Physical typing/menu behavior, actual slow or disconnected mounts, visual frame timing and Wayland remain separate checks. Tests demonstrate the corrected logic and native I/O contracts; they do not establish an FPS gain or a universal best relevance ranking.

## 2026-10-16 general Overview behavior

The second review follows the actual opening/closing, reversal, temporary visibility, window selection/geometry, DND, workspace topology, monitor and panel paths. Five corrections are covered by 29 new scenarios in both the source test runner and packaged validator:

- `overview-general-regressions.js` (13): temporary fullscreen input is released on disable during opening, stable visibility and closing, with animations ON/OFF. Other native modals retain their input ownership, an unopened Overview does not reset unrelated fullscreen input, and stale temporary-show callbacks cannot revive destroyed actors. Where installed source is available, the tests execute Cinnamon's actual modal functions with simulated actors; they never grab input in the desktop session.
- `window-behavior-regressions.js` (11): removing another preview keeps the selected window and monitor; removing the selected preview chooses a valid successor or empty state. Closing reads the current logical window frame so a position-only move is not animated back to stale coordinates. Negative desktop coordinates, buffer/shadow offsets, minimized windows and repeated removals during relayout are covered. The position update reuses the existing clone and native easing.
- `workspace-topology-regressions.js` (5): append/remove operations retire the Overview's stage capture and release watcher together with the workspace gesture, preventing further pointer motion from activating a workspace under a held button. New workspaces inherit the closing layout freeze. Cases cover active/inactive removal, workspace transition, closing, adjustment bounds and a subsequent usable gesture.

Existing tests also cover rapid opening/closing reversal, focus and popup ownership, active/cancelled DND, accepted monitor/workspace transfers, windowed/empty scenes, monitor/primary/workarea changes, panel reconstruction and placement, settings and cleanup. No additional panel patch was justified by this review. The complete `bash scripts/validate.sh` gate passed with all earlier and new tests, CJS/Gio checks, translations, installation rollback and module checks. Motion constants/curves, preferences and package version remain unchanged.

Execution was sequential with a 384 MiB Node old-space cap. The full validator's largest child RSS was about 211 MiB; this is not total desktop RAM or the extension's own memory use. New selection assertions compare identity as a boolean so a failed assertion does not try to format the complete cyclic actor/import graph. Evidence and source/runtime hashes are in `benchmarks/audit/2026-10-16/overview/`, including failures against the preceding compiled runtime and the passing validation log.

The project runtime was rebuilt, without installing into the active session. These checks validate code and modeled/native-method behavior; physical dragging, real monitor hotplug, live-session visual smoothness, Wayland and presented FPS still require separate checks. The current-frame correction addresses a stale destination; it does not establish the cause of every previously observed animation pause.

## 2026-10-16 Cinnamon integration and lifecycle

The project now lives at a new folder on the replacement computer. Active source, scripts, types and configuration have no dependency on the old one; historical records retain their original paths. Cinnamon 6.6.9, Muffin 6.6.3 and CJS 128 match the previous runtime. The 12 consumed typelibs and 30 native JavaScript/resources also match the previous hashes. Rechecking the October 14 consumed contract inventory against current GI metadata completed 3,160 checks without divergence. This reuses that inventory rather than claiming a new complete AST scan; the newly consumed private DND fields/methods were checked directly against installed `dnd.js`.

The three confirmed October 14 findings are corrected. Destroying a native drag source during cancelled return no longer strands DND ownership: the native handler retains input until physical button release, then clears the grab without touching the destroyed actor. Constructors roll back unpublished resources and subscriptions; an opening failure releases the Overview modal immediately, restores the desktop and permits retry on the same enabled instance. All 19 error reports now use Cinnamon's `(context, error)` order, preserving context, exception and stack. Additional checks found partial-root/grid/search construction leaks and a panel menu teardown bug: with keyboard focus on its launcher, the old order left four stage listeners and `PopupMenuManager.grabbed=true`. Cinnamon's source-actor destroy hook already released its actual modal; the menu correction closes it before destruction so its manager also cleans up normally.

New regressions run in both `scripts/test.sh` and the packaged runtime validator:

- `dnd-native-regressions.js`: 16 cases using the installed complete native Draggable and native ease completion gate with simulated actors/devices. Interruptions cover monitor movement, workspace removal, direct actor destruction and disable/re-enable, during active drag or return, with the button held or released. Assertions cover retained release capture, eventual modal/device release, signals, timers and drag monitors.
- `construction-regressions.js`: 12 cases covering clone/helper/native signal/DND setup, partial overlays, monitor geometry, later workspaces, topology subscription, panel entry, root/search theme binding and grid setup. They check cleanup before disable and successful retry; the transient-null case runs the installed WindowUtils helper over three enable cycles. That input state is supplied by the harness; its frequency in a real session remains unconfirmed.
- `panel-menu-native-regressions.js`: four focus/removal combinations using installed PopupMenuManager, close/destroy and Main modal methods with simulated actors. Keyboard/source focus and menu focus both release manager state and stage listeners when removing the setting or disabling.
- `extension-compatibility-native.js`: actual CJS/Gio asynchronous reads and cancellation, plus installed Cinnamon logger functions to assert context, exception and stack.

The complete validator passed, including existing search, layout, motion, settings, translations, installation rollback and module checks. Evidence is in `benchmarks/audit/2026-10-16/lifecycle/`; the October 14 defect reproductions remain historical and intentionally assert the previous failing behavior. The rebuilt project runtime has not been installed into the active session. Physical DND, live-session rendering, Wayland and FPS are separate checks; no FPS improvement is claimed by this stage.

## 2026-10-16 small-screen search layout

The isolated Cinnamon/Xephyr reproduction at 1280×720 allocated roughly 30px to result buttons whose natural height was 56px. Their reported minimum was only 22px; StViewport derives its scrolling range from those minima, so it compressed the rows instead of scrolling. Search now measures and fixes each row's intrinsic height during the existing content/layout update, then includes the card border when selecting the compact surface height. Geometry changes re-measure the rows; there is no per-frame measurement loop.

`adaptive-regressions.js` adds checks for row growth/shrinkage, compact card chrome, and an HD primary monitor alongside a larger display with top/bottom panels. The existing matrix covers narrow resolutions, scaling, translated labels, monitor changes, grid navigation and window workspace bounds.

Run `python3 benchmarks/audit/2026-10-16/responsive-native.py` from an X11 graphical session for actual St allocations in an independent Xephyr display and private D-Bus/settings profile. It checks search rows and scrolling at 1280×720, 1024×768, 800×600 and 640×480, and access to the final application in the native grid. Results and the controlled screenshot are stored beside the script. This is a geometry check, not an FPS benchmark or certification of Wayland, all third-party themes, or physical mixed-DPI monitors. The separate October 14 lifecycle/API findings are addressed in the lifecycle gate above.

## 2026-10-13 audit correction gate

The current audit suite contains 17 scenarios, including replacement of delayed opening by Expo, temporary visibility with local animations ON/OFF, keyboard ownership of panel menus/other modal surfaces, focus preservation when a native modal opens during the entrance animation, and printable input while a window menu is open. DND now has 16 scenarios, including retained sticky clones, removal of an accepted destination, failed native moves and disabling before the move. The 23 panel scenarios include asynchronous native applet startup, saved/default/imported positions, temporary panel fallback and stale waiters after disable/re-enable. Calculator regressions pin significant-digit rounding for small/subnormal/large results and spawn failures that return undefined rather than throwing. These tests use the simulated runtime and selected installed native methods; real-session rendering remains a separate check.

The complete validator passed. Native checks on Cinnamon 6.6.9 / Muffin 6.6.3 X11 confirmed temporary opening/closing with animations OFF, window-menu printable-input ownership, panel-menu keyboard and focus ownership through opening completion, delayed opening yielding to actual Expo, retained sticky-window clone recovery and small/large calculator results. The sticky test invoked the real accepted-drop and Meta.Window APIs; it did not simulate physical pointer movement. No new session warnings/errors appeared. All six normal windows and the configuration file were preserved; Overview/Expo ended closed with modal count zero, and the extension returned to its original disabled state. Results: `benchmarks/native/audit-corrections-native-2026-10-13.json`. Login-time applet ordering and destination removal remain covered by isolated regressions/native-method checks; neither was forced in the live session. FPS, GPU cost and Wayland were not measured by this gate.

## 2026-10-09 audit correction gate

`audit-corrections-regressions.js` adds 12 scenarios in the simulated runtime: minimum-duration hidden-window motion with factors 1 and 2, missing opening/closing callbacks, replacement of delayed opening, live catalog refresh and focus, native ComboMenu animation/input contracts, popup closing completion, imported panel position and repeated panel reconstruction. Native popup probes execute the installed methods within that simulation; they are skipped when Cinnamon's source is unavailable. `review-regressions.py` also verifies rendered search work, serialized simultaneous installations with rollback, and diagnostic errors with debug disabled. Real-session visual checks and GPU/frame-time measurements remain separate.

The complete validator passed. After installing and reloading the extension in the X11 session, native checks confirmed short-duration hidden-window motion completes before the shown signal, local animations OFF suppresses menu opacity transitions, an open window menu receives Tab, and replacing delayed opening preserves a subsequent search. All six normal windows and original preferences were restored; Overview ended hidden with no modal grab. The first run recorded an isolated `clutter_input_focus_set_cursor_location` assertion; the same sequence repeated with phase logging passed without new warnings. Its origin remains unconfirmed. Keep both records: `benchmarks/native/audit-corrections-native-2026-10-09.json` and `benchmarks/native/audit-corrections-native-phases-2026-10-09.json`. These checks do not measure FPS or certify Wayland and physical monitor reconstruction.

## 0.20.0-alpha.56 search-lifecycle/pre-RC gate

Alpha.56 adds one lifecycle regression to the alpha.55 baseline. The test forces the independent filesystem deadline to fire while a `FileInfo` scoring slice is parked in a low-priority idle. The active `FileEnumerator` must be closed asynchronously exactly once, the pending idle must be removed, and stale work invoked afterward must not trigger a second backend close. Filesystem deadlines remain adaptive by query length, with a maximum budget of 420 ms. The complete validator now covers **206 simulated interaction scenarios** plus activation/bridge smoke tests and six packaged gettext catalogs. Native Cinnamon testing remains required for real compositor frame timing, pointer/DND feel and backend-specific filesystem latency.

## Pré-RC — prazo da busca local e cobertura CJS

A busca de arquivos passou a ter um prazo independente alinhado ao orçamento adaptativo do provedor Gio: consultas curtas usam um limite menor e o maior orçamento é **420 ms**. Se um backend assíncrono não responder dentro do orçamento aplicável, a pesquisa publica os melhores resultados já coletados, cancela o trabalho pendente e libera um Enter aguardando a decisão entre arquivo local e Web. Um cenário simula o callback ausente e verifica que um callback tardio não abre o resultado duas vezes. O teste opcional de carregamento CJS também voltou a incluir os 13 módulos do runtime. Naquele gate o validador cobria **205 cenários simulados**, além dos smoke tests de ativação e bridge e dos seis catálogos gettext; alpha.56 acrescenta o fechamento explícito do enumerador entre slices.

## 0.20.0-alpha.55 DND transfer-continuity gate

Alpha.55 distinguishes a moved MetaWindow from a newly-created app window. Successful cross-workspace/monitor DND must stage the destination clone transparent before parenting, place it directly at final Overview x/y/scale without a synthetic birth transition, and restore its hover chrome immediately once its own geometry is stable even if neighbouring destination previews are still rearranging. Genuine moving previews continue to suppress chrome until their transition settles. The runtime diagnostic collector is packaged but must not be copied by the runtime installer. The complete validator now covers **204 simulated interaction scenarios** plus activation/bridge smoke tests and six packaged gettext catalogs. Native Cinnamon testing remains required for compositor painting and pointer feel.

## 0.20.0-alpha.54 motion/DND/search-budget gate

Alpha.54 adds two visual-stability regressions and one bounded-work regression while preserving the alpha.53 motion constants. Window overlay chrome must remain unpainted while a clone is repositioning and may appear only after settled geometry. A successful cross-workspace DND must restore the reusable source clone's original local x/y/scale/opacity and must parent the destination clone at opacity 0 before target relayout. Filesystem `FileInfo` scoring must obey both an eight-item cap and a ~1.5 ms monotonic slice, continue via low-priority idle, and cancel that idle when the query is cleared. The complete validator now covers **203 simulated interaction scenarios** plus activation/bridge smoke tests and six packaged gettext catalogs. These simulations do not prove native Muffin frame timing; real-session drag, hover and first-search behavior remain release gates.

## 0.20.0-alpha.53 cleanup/stability gate

Alpha.53 is intentionally behavior-preserving. Three architecture/lifecycle regressions pin the exact responsive motion profile inherited from alpha.52, require Apps/Search compatibility flags to remain derived from the authoritative `_viewMode`, and stress 50 complete close/reopen cycles while checking launcher reuse, modal ownership, bounded signal counts and zero pending timers after disable. Build-integrity validation also installs into a clean temporary HOME and verifies that only the runtime allowlist reaches the Cinnamon extension directory; tests, validators and package documentation remain outside the installed payload. The complete validator covers **201 simulated interaction scenarios** plus activation/bridge smoke tests and six packaged gettext catalogs. Simulated tests cannot prove native Muffin frame timing or subjective fluidity, so real-session opening/closing behavior remains a release gate.

## 0.20.0-alpha.52 native-handoff gate

Alpha.52 adds six focused runtime regressions on top of the alpha51 baseline. Motion tests require trustworthy compositor background coverage to hide the live `global.window_group`, verify that Cinnamon 6.6 Wayland keeps live windows visible when no safe background primitive exists, exercise the per-monitor Muffin primitive, and freeze clone layout only after exit targets are issued. Window-layout tests require the approved 4/5/8/11 topologies to retain at least 92% of their intended workarea envelope and sanitize transient non-finite monitor geometry. The complete validator covers **198 simulated interaction scenarios** plus activation/bridge smoke tests and six packaged gettext catalogs. These tests model actor/lifecycle contracts; real Cinnamon testing is still required for compositor frame timing, native FPS and multi-monitor wallpaper behavior.

## alpha51-escape-keycycle1 native press/release gate

Alpha51 adds the missing half of alpha50's input model: a complete Clutter key cycle. The test now routes a printable key through stage capture -> focused Workspaces actor -> stage bubble, enters Search, consumes Escape press back to Windows, then delivers the matching Escape release to the newly focused Workspaces actor. Alpha50 fails this exact regression because its legacy Workspaces `key-release-event` path closes the Overview; alpha51 removes that duplicate close path. A fresh subsequent Escape cycle from Windows must still close normally. Full validation now covers **192 simulated interaction scenarios** plus activation/bridge smoke tests and six GNU gettext catalogs.

## alpha50-escape-routing1 native capture gate

Alpha50 fixes the false confidence in alpha49's stage-only Escape regression. The keyboard harness now dispatches `captured-event` before `key-press-event`, matching the real modal path. Search must restore its exact origin without closing; direct Apps Escape must return to Workspaces; only a subsequent Escape from Workspaces may close the Overview. The first-search readiness-window case uses the same captured path so delayed callbacks cannot resurrect Search. Full validation now covers **191 simulated interaction scenarios** plus activation/bridge smoke tests and six GNU gettext catalogs.

## alpha49-search-escape1 hierarchical Escape gate

The alpha49 gate adds two keyboard regressions covering both base origins. Once Search is visible, Escape must clear the query and return to the exact originating surface without closing the Overview; a second Escape then closes normally. The same contract is tested during the 100 ms readiness window to prove queued search work is cancelled and cannot switch views later. Full validation now covers **190 simulated interaction scenarios** plus activation/bridge smoke tests and six GNU gettext catalogs.

## alpha48-input-routing1 native-action recursion gate

Alpha48 adds one integrated UI/lifecycle regression for the alpha47 native shortcut failure. A stably open Overview is forced through Cinnamon's native modal `hide()` route; the action must be classified exactly once, must begin close immediately, and must complete without recursive `ActivationController -> public hide() -> ActivationController` re-entry. The alpha47 implementation reproduces this as `RangeError: Maximum call stack size exceeded`; alpha48 uses the non-routing `_hideNow()` path after classification. The complete simulated interaction suite is now **188 scenarios** plus activation/bridge smoke tests and six gettext catalogs. Native validation should confirm that Overview buttons remain responsive before/after shortcut use and that stable shortcut close still has no 300 ms wait.

## alpha47-interaction-latency1 direct-input gate

Alpha47 keeps all alpha46 RC behavior and removes two fixed waits. Activation smoke tests require a stable Workspaces/Search Overview action to close synchronously with no pending timeout, while the from-desktop 500 ms double activation that opens Apps remains intact. Motion regressions require pointer entry to paint the new window border immediately, pointer leave to defer only to the next idle (not a millisecond timer), transfer into the overlapping close button to retain selection, and direct sibling traversal to hide the old focus border in the same selection change. The complete simulated interaction suite remains **187 scenarios** plus activation/bridge smoke tests and six gettext catalogs. Native validation should concentrate on repeated Overview-shortcut close and rapid pointer traversal across windows at 60 Hz and high-refresh displays.

## alpha46-responsive-rc1 RC responsiveness/stability gate

Alpha46 adds four new simulated contracts on top of alpha45: Gtk icon validation is cached and invalidates on icon-theme change; auto-hide/intellihide panel ownership remains with Overview until one real stage `after-paint`; a temporarily detached `MetaWindow` cannot crash context-menu workspace actions; and restack reconciliation ignores compositor actors whose `MetaWindow` disappeared. The existing first-search regression is strengthened to require Search and its first result rows to become visible in the same turn, with the card hidden and window overlays suppressed before readiness. Motion tests now enforce the responsive 300/250 ms ordinary and 360/300 ms windowed boundaries. Full runtime validation covers **187 simulated interaction scenarios** plus activation/bridge smoke tests and six GNU gettext catalogs. Native daily-use testing remains required for perceived input latency, compositor frame pacing and panel auto-hide behavior.

## alpha45-aligned-layout1 visual-layout gate

Alpha45 restores alpha42's deterministic square-ish slot topology and adds seven explicit regressions for that user-visible contract: 4 windows remain a full-workarea 2x2 even on ultrawide monitors; 5 remain 3+2; 8 remain 3+3+2 instead of a horizontal 4x2 strip; 11 remain 4+4+3; incomplete rows centre only themselves; mixed-aspect windows share a preview/caption baseline within one stage pixel; and minor workarea changes resize without reshuffling topology. The full runtime suite now covers **183 simulated interaction scenarios** plus activation/bridge smoke tests and six gettext catalogs.

## alpha42-window-caption1 dense-layout gate

Alpha42 strengthens the existing alpha41 identity/layout scenario rather than adding a new interaction path, so the full runtime suite remains **176 simulated interaction scenarios**. The window-identity regression now requires the title surface itself to remain inside the window slot and the layout to reserve icon + title + preview gap + row clearance before positioning previews. Theme regressions require the outer/icon container to stay transparent, only the title to receive the restored GTK-derived raised surface/border, and that title surface to maintain readable contrast in light and dark palettes. Alpha41/alpha42 simulated Grid/Search and fluidity counters are identical. Native testing should concentrate on 6–12 windows, especially vertically adjacent previews with long Firefox/Nemo/Terminal titles.

## alpha41-window-identity1 UX gate

Alpha41 adds one lifecycle/layout regression for the new window identity block and strengthens the existing hover/theme checks. The tests require a 32 px centered application icon, vertical icon/title hierarchy, one-line live-updating title bounded by the window slot, transparent caption surface, immediate thin focus outline and a small icon-only focus transform that resets after the existing 90 ms leave grace. The preview clone scale is intentionally left under Workspace/DND ownership. Full runtime validation now covers **176 simulated interaction scenarios** plus activation/bridge smoke tests and six gettext catalogs. Native testing should concentrate on dense 6-12 window layouts, repeated Firefox/Nemo/Terminal windows and long titles.

## alpha40-handoff-fade1 compositor handoff gate

The alpha40 gate follows the remaining real-session flash evidence. The root Overview actor must never own a visual fade. Apps/Search/empty Workspaces map with the complete background actor at opacity 0 and fade that wallpaper+tint layer in/out. Window Overview must instead map with opaque wallpaper coverage, clones still at desktop geometry and tint opacity 0; only the tint fades while clones move. A dedicated full-screen first-map regression verifies that the real full-screen window is occluded before its clone leaves desktop geometry. Full runtime validation now covers **175 simulated interaction scenarios** plus activation/bridge smoke tests and the six GNU gettext catalogs. The harness proves staging, opacity ownership and lifecycle contracts; only a real Cinnamon compositor session can confirm the perceived flash/ghost is gone.

## alpha38-panel-i18n1 localization gate

The alpha38 gate does not add a new interaction path. It strengthens publication validation around the existing alpha37 panel launcher. `Configure...` and the launcher tooltip now resolve through the Modern Overview gettext domain, and the packaged-locale test verifies every visible panel-launcher settings description plus `Applications` and `Configure...` in all six catalogs. The panel runtime test deliberately provides conflicting Cinnamon-global translations and requires the extension-domain strings to win. The TypeScript extractor also recognizes direct `.translate('...')` literals in addition to the standard `_('...')` form. Full runtime validation still covers **173 simulated interaction scenarios** plus activation/bridge smoke tests and the six GNU gettext catalogs.

## alpha37-panel-appearance1 panel appearance/settings gate

The alpha37 gate adds four simulated native-contract regressions on top of alpha36: default launcher appearance follows the panel zone icon size; custom theme/file icons and 16–96 px sizing update live and remain capped by panel height; invalid custom icons fall back to the grid symbol; and the native right-click menu exposes exactly one Configure action that opens `xlet-settings extension modern-overview@lhosty` through structured argv. Together with the 12 alpha36 launcher scenarios, the panel suite now covers 16 cases. Full runtime validation covers **173 simulated interaction scenarios** plus activation/bridge smoke tests and six gettext catalogs. Native Cinnamon testing must still verify the actual icon chooser, live panel sizing and right-click popup in a real panel.

## alpha36-integrated-panel1 single-Spice/native-panel gate

Alpha36 keeps the alpha34 Overview/rendering baseline but replaces alpha35's companion Spice with one extension-owned object that subclasses Cinnamon's native `Applet.IconApplet`. Enabling **Show Applications button on the panel** must create exactly one panel actor without adding any Modern Overview entry to `enabled-applets` or incrementing `next-applet-id`. Cinnamon panel edit mode must control its draggable state; native drop metadata must move it across zones/panels and the hidden extension position must restore that placement after disable/re-enable. Moves of neighbouring normal applets must update the saved ordinal without snapping the integrated launcher back. Legacy alpha35 definitions must migrate once and disappear. The complete simulated interaction suite now covers **169 scenarios**. Native validation must include enable/disable, same-zone reorder, cross-zone movement, session restart, and cross-panel movement when more than one panel is available.

## alpha34-adaptive-type1 native UI validation gate

Alpha34 keeps the alpha33 integer-pixel layout and replaces compact `bold` text with medium weight 500 for primary labels/titles. Search result geometry is now content-adaptive: a single explicit Web result must remain a compact card, more rendered rows must increase the card height, and the card must never exceed the available workspace (overflow remains inside the native ScrollView). Async file insertion must also re-evaluate height. The complete simulated interaction suite now covers **157 scenarios**. All alpha30 hardening, X11/Wayland, DND, motion, i18n and security gates remain mandatory.

## alpha33-crisp-ui1 pixel-alignment validation gate

The alpha33 pass fixes a native-reported text-softness regression without changing the compositor motion model. `Janelas | Aplicativos` is 13 px bold, the switcher uses even chrome spacing, and text-bearing header/search/grid/result actors must resolve to integer x/y/width/height at representative 1366x768, 1920x1080 and 2560x1440 layouts. This specifically prevents the 1920 px primary-monitor case from centering the segmented control at x + 0.5. The complete simulated interaction suite now covers **156 scenarios**. All alpha30 hardening, X11/Wayland, DND, motion, i18n and security gates remain mandatory.

## alpha32-typography-outline1 visual validation gate

The alpha32 pass adds one structural theme regression and strengthens the existing pointer-hover regression. The stylesheet must inherit the Cinnamon/system font, keep `Janelas | Aplicativos`, result titles and window titles visually primary, retain normal-weight descriptions, and keep the window focus ring at 1 px. Pointer entry must make the focus outline visible at opacity 255 in the same event rather than waiting for an opacity transition. The complete simulated interaction suite now covers **155 scenarios**. All alpha30 hardening, X11/Wayland, DND, motion, i18n and security gates remain mandatory.

## alpha31-ux-polish1 visual validation gate

The alpha31 pass adds a light/dark GTK regression that checks the new search-card/switcher/caption surface hierarchy, theme-derived outlines, 4.5:1 text contrast and search-hint readability. It must continue to pass every alpha30 hardening, lifecycle, DND, motion, i18n and theme test. Native compositor smoothness and subjective appearance still require real X11 and Wayland sessions.

## alpha30-prepublish1 publication validation gate

This revision is a hardening candidate rather than a visual feature release. The complete simulated suite now covers **153 interaction scenarios**. New pre-publish regressions verify: Wayland never toggles X11 unredirect; X11 still restores unredirect correctly; delayed DND workspace activation keeps a positive drag timestamp; workspace topology changes cancel an in-flight swipe; workspace removal cancels a pending DND edge timer before stale actor access; and internal `St.Adjustment` write paths sanitize NaN/infinity.

The candidate is **not** promoted to `VALIDATED` by the simulated suite alone. Final publication requires sustained normal daily use on real Cinnamon sessions, with narrow fixes only when a reproducible defect is found. At minimum the observation period should include normal work on X11 and Wayland where available; repeated Overview open/close with empty, windowed, maximized and fullscreen desktops; Search typing/navigation; Apps grid and menus; mouse workspace swipes; window DND across workspace edges; dynamic workspace creation/removal; monitor hotplug or geometry changes when practical; sleep/resume; theme changes; and extension disable/enable followed by logout/login.

During the observation period, inspect session logs for new `[CMO]` errors, `GLib-GObject-CRITICAL`, non-finite adjustment warnings, repeated `META_CURRENT_TIME` focus warnings temporally associated with CMO DND, or actor/lifecycle exceptions. Existing system warnings that occur before the extension is enabled should be separated from extension regressions. Wayland is currently an **experimental compatibility target**, not a claim of full Cinnamon Wayland support on all GPUs/hardware.

Publication status should advance only in this order: **PREPUBLISH -> real daily-use candidate -> VALIDATED -> public release**.

## alpha25-handoff-search2 validation scope

Native-reported follow-up coverage now checks three timing boundaries: the first mapped frame of a windowed opening remains transparent and enters through a short compositor crossfade; launcher chrome starts near the beginning of window motion while window overlays remain suppressed until final settle; and a simulated `google` typing burst never maps the Search surface between 90 ms key gaps, while focus remains in `Clutter.Text`. The complete interaction suite covers **146 simulated scenarios**. Native compositor frame pacing on the user's high-refresh monitor still requires confirmation.

## alpha24-handoff-input1 validation scope

Two new motion regressions exercise the compositor-clone handoff: windowed opening keeps the Overview root opaque while delaying launcher chrome/focus outlines until window motion settles, and windowed closing remains opaque while clones return to desktop geometry. Search regressions now require a 160 ms trailing-edge reconciliation window so a burst of text notifications paints before themed result rows are built; Enter and navigation still flush pending results immediately. The complete interaction suite covers **142 simulated scenarios**. Native 120/144/165 Hz frame pacing still requires confirmation in Cinnamon.

## alpha23-polish1 validation scope

Three new simulated regressions cover this polish pass: the view switcher must allocate equal integer-width halves with centered labels; Overview must still be in transition after the old fast timing and settle at the new 380/320 ms bounds; and entering a window preview must select it immediately while blank-space leave uses only a short ~90 ms grace. At that revision, the complete suite covered **140 simulated interaction scenarios**. Native compositor frame pacing and subjective pointer feel still require confirmation in Cinnamon 6.6.

## alpha22-preview-search1 validation scope

Three new simulated regressions cover the two reported issues: compositor clone allocation is forced to Meta buffer geometry and clipped to the frame; one Down moves from the already-selected first search result to the second without moving real key focus; and repeated Up/Down navigation keeps the Clutter.Text caret owner. The full existing suite remains mandatory. Native compositor rendering still requires confirmation in a live Cinnamon 6.6 session.

# Validation

## alpha21-motion1 validation scope

The simulated runtime now adds four motion-specific regressions: the first mapped Overview frame is transparent, closing Windows starts reverse window motion, Search contents survive until fade completion, and a close/reopen reversal clears the workspace leave state. These supplement the existing lifecycle, grid, search, DND, theme, keyboard and fluidity suites. Native compositor frame pacing still requires testing in a real Cinnamon session.

## alpha20-search-icon1 validation scope

This revision extends `tests/fluidity-regressions.js` to 32 simulated cases, bringing the complete UI/interaction suite to **130 scenarios**. Five alpha20 cases cover low-priority first-search rendering, one catalog refresh per search session, removal of live window-state reads from application scoring, fallback for unresolved themed app icons, and preservation of valid themed icons. See [SEARCH-ICON-FIX.md](SEARCH-ICON-FIX.md). The current checks use Node v22.16.0 and an explicitly selected offline TypeScript 5.8.3 compiler. No native Cinnamon/CJS compositor is available here.

The alpha19 coverage remains: search actor/section identity and native sibling ordering, current Web URI, provider priority, recent-document count/time slices and cancellation, malformed entries, asynchronous enumerator closing, complete warm reopen and disable cleanup, catalog/theme/monitor changes, fresh window scenes, rapid reversal, resize/DND ownership, batched clone and stacking updates, synchronous easing completion, and adjacent/distant workspace visibility. See [FLUIDITY-FIX.md](FLUIDITY-FIX.md).

## Automated checks

```bash
npm ci
npm run validate
npm run package
```

Validation runs:

1. All-source strict TypeScript checking, including native API declarations and module relationships.
2. Generated JavaScript syntax and module/metadata checks.
3. Activation timing and reversible overview/panel bridge suites.
4. Sixteen UI/lifecycle scenarios using generated modules in a Node VM: repeated enable/disable, interrupted transitions and focus, failed enable rollback, cleanup ordering/error isolation, compatibility rejection, catalog ownership, app matching, calculator, async search cancellation, finite adjustments, window positioning, deferred workspace operations, preview/dialog teardown and native-menu shape.
5. Four drag/drop regressions: crossing four workspaces and returning while held, native snap-back, pending positioning animations, and a deferred accepted drop. Three caret regressions exercise Unicode insertion, deletion, coalescing and teardown with native buffer-event ordering.
6. Six keyboard regressions with GI string-valued events: modifier-only presses and navigation recovery, empty/NUL/control input, shortcut masks, printable Unicode/Shift/AltGr, native entry editing, and empty Backspace/malformed input. The Alt test failed against alpha10 before the fix.
7. Thirteen Overview workflows: direct/rapid Tab focus, an empty catalog and delayed layout, closing all previews, app/math Enter, async file priority, explicit selection preservation, fallback web/URL activation, and cancellation when typing, navigating or disabling.
8. Fourteen performance scenarios: bounded Grid allocation, view reuse, viewport scrolling and menu ownership, Home/End before allocation, scaled theme dimensions, hidden Grid refresh/teardown, coalesced typing, immediate Enter/arrows, bounded search caching, file discovery after reverting a query, cancellation, redundant feedback, grouped resize/overlay updates, and disabled native animations.
9. Thirteen adaptive/i18n/theme scenarios: nine display sizes at two scales, themed scrollbar/spacing bounds, retained app/query focus, monitor hotplug, large labels/font changes, hotplug during a view transition, deferred DND relayout, disable cancellation, RTL navigation and protected styling/translation contracts, color-only changes, fallback colors and stale-module recovery.
10. Six compiled gettext catalogs, template coverage and format placeholders. Optional `npm run test:i18n` after a build exercises lookup in GJS; this needs GJS and the corresponding non-C system locales.
11. Guards against permissive source types, compiler suppressions and incompatible module output.
12. A build in a path with spaces followed by an intentional TypeScript error , a broken translation placeholder and a public binding outside the export policy; each must leave the last package byte-for-byte unchanged and remove staging.
13. Nineteen GTK/menu cases, including popup placement, one painted surface, Cairo separator styling, mounted Grid labels, real result-provider rows, composited text contrast, live theme changes, cached state styles and cleanup. Six alpha18 regressions route pointer events through the modal manager and cover retained source selection, sibling hover with an inline submenu, blocked outside actions, Escape/source switching, failed opening and search selection.

14. Ten Grid geometry regressions: first/last hover at four scales, a single row, an incomplete last row and Home/End, asymmetric CSS padding, row/font height changes, viewport resizing, independent pointer scrolling, rebuild/empty state, a 600-app last row, and coalesced cleanup.

The simulated runtime tracks actors, timers, modal grabs and shell signal subscriptions. It does not render the interface or implement the full native APIs.

## Session report and focused retest

### alpha18-grid-bottom1 - last app row clipping, 2026-09-14

The supplied focus2 source reserved a first-row margin but no last-row margin. It also added the outer CSS top padding to coordinates compared with StViewport's content-relative adjustment. This follow-up adds the symmetric bottom margin, corrects the coordinate origin and rechecks the focused button on adjustment upper/page-size changes. Value-only scrolling does not trigger keyboard reveal.

The new geometry suite failed eight cases against the supplied runtime and passes all ten after this change. Full validation passes all 98 simulated scenarios, six catalogs, source/module checks and failed-build preservation. The before/after 600-app benchmark has identical counters, including 410 actors on first Grid opening and no actors created on ten view round trips. These are simulated allocation counters, not FPS or native rendering measurements.

This workspace used Node.js 22.16.0 and TypeScript 5.8.3 via the existing CMO_TSC override. The supplied dependency policy and TypeScript 7.0.2 lock entries were preserved. No native Cinnamon/CJS session is available here. Confirm the last row at maximum wheel/scrollbar scroll, hover, keyboard End/Home and an open app context menu; repeat with a partly filled final row, changed fonts, display scale and resolution. The first row must remain intact after Home.


### alpha18-menu-focus2 — modal app-menu pointer feedback, 2026-09-14

The follow-up screenshots identified a clipped top border on the first app row. focus2 gives the first row an internal margin sized for the centered 1.025 highlight scale, plus two logical pixels for rounding. The measured top offset includes this margin for virtualization and keyboard scrolling. Confirm the full upper border of the first row on hover, keyboard selection and while its context menu is open; repeat after Home and at 1×/2× display scale. Native visual confirmation of this small follow-up remains pending.

The user reports successful window dragging between two monitors and workspace dragging on physical LMDE 7 / Cinnamon 6.6.9. The screenshot and report identify blocked app hover while a context menu is open and loss of the source highlight. The supplied validation passed all 82 alpha17 scenarios; its popup manager stub did not capture events or transfer focus. The log contains window-manager timestamp warnings but no JavaScript exception in the supplied excerpt. This change does not establish or fix the origin of those warnings.

The new manager subclass permits ENTER/LEAVE/MOTION only on this extension's app/result actors (including their icon/label descendants). All click, scroll and keyboard filtering stays with Cinnamon. Grid and app result buttons track context-menu selection independently of keyboard focus; close, failed open, source replacement and destruction release that state. No global Cinnamon prototypes are patched.

Validation covers 88 simulated scenarios. The local Cinnamon manager can also be evaluated unchanged against the test actors:

```bash
CMO_NATIVE_POPUP_MENU=/usr/share/cinnamon/js/ui/popupMenu.js node tests/theme-menu-regressions.js
CMO_NATIVE_POPUP_MENU=/usr/share/cinnamon/js/ui/popupMenu.js node tests/performance-regressions.js
```

Both suites pass with the installed manager. CJS module evaluation also passes for all 11 modules. These checks execute native manager JavaScript but do not render St actors or move the physical pointer.

After installing alpha18 and reloading Cinnamon's modules, right-click an app on each monitor. Move across other app icons and labels, back into the menu, and through the inline open-windows submenu. The source must remain highlighted and sibling hover must resume immediately. Test Escape and an outside click (dismiss only), reopen on another app, and repeat from search results. Confirm no stuck highlight or input after closing Overview or disabling the extension. Native visual confirmation remains pending.

### alpha17-menu-contrast1 — menu surface and direct label contrast, 2026-09-14

All **82** simulated scenarios pass. Three new cases cover a single menu surface and native separator drawing, mounted Grid labels over the translucent backdrop, and actual app/file/calculator/web rows during selection and GTK palette changes. Foreground bindings are checked on the labels themselves. Palette refresh keeps actor identity, query and selection; interaction-state styles perform no color calculations. These results do not validate native CSS painting. Test alpha17 in Cinnamon with the light and dark themes from the report, right-clicking apps on both monitors, opening window submenus and selecting search results with both keyboard and mouse.

### alpha15-themefix1 — native presentation pending

The user confirmed working alpha14 translations but reported broken theme-dependent transparency and retained drag opacity. Public export changes are completed in source, with a build guard. All 69 simulated scenarios pass, including drag-end opacity and theme isolation; GJS evaluation of all 11 modules and `extension.init` passes with stubbed shell APIs. GJS also confirms real gettext catalog lookup. This is not a native Cinnamon rendering test.

### alpha16-menu-theme1 — GTK palette and Grid context menu

The alpha16 correction uses Cinnamon 6.6's two-argument popup constructor with `St.Side.TOP`; the supplied source actor stays authoritative for placement. It removes an invalid third constructor argument that could leave the orientation undefined and send a Grid context menu to the upper-left corner. The nested window list is treated as Cinnamon's inline submenu, not as a top-level popup. Theme colors now come from GTK window, entry and selection contexts, with native Cinnamon probes only as fallback.

All **79** simulated scenarios pass: the earlier 69 plus 10 focused GTK/menu cases. These cover transformed and offset monitor positions at 1×/2× scale, edge clamping, native size-limit preservation across theme changes, submenu keyboard focus, source destruction, failed menu construction, GTK palette precedence, readable selected text, refresh coalescing and malformed-color fallback. This is a contract-level test suite; a real Cinnamon session remains necessary to inspect actual painting and pointer behavior.

The subsequent user screenshot shows the context menu near its Grid source but with a second rounded surface and a thick separator band. The supplied terminal output confirms alpha16 validation and successful enabling on Cinnamon **6.6.9**, with no extension JavaScript error in the excerpt. It also contains window-manager `META_CURRENT_TIME` focus warnings during DND and Nemo warnings about ZorinBlue-Light support; their origin is not established by this visual correction. The user requested better app/search label contrast in light and dark themes.

### alpha14-adapt1 — historical automated result and subsequent regressions

Strict validation, all 66 simulated scenarios, six compiled catalogs and local GJS gettext lookups passed. This environment does not provide a Cinnamon desktop session. The later user report confirmed i18n but found visual and loading regressions; this earlier automated pass did not cover native presentation or module caching. See MIGRATION.md and the current matrix in ADAPTABILITY.md.

### alpha13-perf1 — positive native smoke test, 2026-09-09

The user installed from the `0.20.0-alpha13-perf1-source` package on the Mint VM and reported good fluidity with no bugs encountered so far. The supplied validation output passes the strict build, all 56 simulated UI/DND/caret/keyboard/workflow/performance scenarios, activation/bridge suites and build-integrity guards. The native enable message identifies **Cinnamon 6.6.9**; `runtime=6.6.9` is the shell version, not the extension version. The empty `enabled-extensions` array was read before installation/enabling and is consistent with the later enable message.

The provided filtered session excerpt runs from **15:00:18.928 to 15:02:54.575**. It contains no `JS ERROR`, `CRITICAL`, `WARNING`, `ERROR` or Pango cursor warnings. It shows repeated opening/closing, double activation into Apps and return to Workspaces. Four drag starts have four matching ends: one accepted drop and three ends marked `success=false cancelled=true`, including a workspace 0 → 1 → 0 round trip while held. A cancelled/unaccepted drop is a drag outcome, not an exception or evidence of a stuck pointer by itself.

The `sequence expired without close`, `pending close 300ms` and `single activation timeout -> hide` messages match the deliberate single/double activation controller. Their timestamps are event/timeout logs, not compositor presentation measurements. The excerpt ends during an Apps action; it does not include that action's completion or extension teardown.

**Status: automated validation passed in the VM; native general-use/fluency smoke test reported positive; no logged errors in the supplied interval.** This establishes a useful alpha13 baseline for this environment. Specific Search/Tab/modifier cases, closing the last window, large catalogs/scaling, multiple monitors, long-session resource behavior and disable/re-enable were not individually documented in this report. The session type and display configuration were not restated. Native FPS/input-latency measurements and a complete scenario matrix remain open; the earlier X11 reference is not a new measurement.

### Earlier reports and detailed retest procedure

The user tested alpha9-ts4 on the Mint VM on 2026-09-08. General appearance and functionality were reported as working; the held-window jump during workspace dragging and repeated Pango cursor warnings remained. Their source validation passed after installing the local compiler. This is not a full native validation pass.

The subsequent alpha10 log contains paired drag begin/end events for accepted and cancelled drops, but Pango warnings persisted. The user identified a more specific trigger: pressing a modifier such as Alt before typing steals search focus and disrupts input until Overview is reopened. No full native sign-off is inferred from these logs.

The follow-up report identified Tab briefly focusing Search and interrupting the view switch, the last closed preview dismissing Overview, and Enter opening the web despite an app or calculator result. These are addressed in alpha12-flow1 and retained in alpha13-perf1. The positive alpha13 general-use report above does not individually document each of these scenarios.

For alpha18-menu-focus2, disable the extension, install the new generated runtime and log out/in so Cinnamon reloads its modules. Check the installed version (expected `0.20.0-alpha18-menu-focus2`) with:

```bash
python3 -c 'import json, pathlib; print(json.loads((pathlib.Path.home()/".local/share/cinnamon/extensions/modern-overview@lhosty/metadata.json").read_text())["version"])'
```

1. Press Tab and Shift+Tab immediately after opening, then repeatedly during the transition. Apps/Workspaces must follow the last request without briefly focusing Search. Typing after the switch must still start a query. Also navigate after arming a single-shortcut delayed close.
2. Close the last window using its preview close button, then repeat with keyboard close and with several windows. Overview must stay open with the empty-workspace placeholder. Switch to Apps or type a query and launch a new application without reopening Overview.
3. Type `firefox`: the first app should highlight while the caret remains in the entry. Enter must launch/focus Firefox. Type `2+2`: the first row must display `4`, and Enter must open the calculator using its supported existing integration (or keep the inline result/copy fallback when no compatible calculator is available).
4. Search for a known local filename and press Enter quickly. Local files must appear above Web and take default selection when no app/math result precedes them. Enter must not launch a web search before the local provider finishes. With no local match, Web remains the fallback; explicit URLs open their destination.
5. Navigate to a result while files are arriving: the selected item must stay selected. After an early Enter, changing the query, selecting another result or closing Overview must cancel the pending action, with no later unexpected launch.

Open Workspaces without typing. Press/release left and right Alt, Ctrl, Shift and Super independently, plus Caps Lock and F1. For keys that reach Overview, the empty search field must not steal focus or receive text. Use arrows and Tab/Shift+Tab afterward, then type a query without closing Overview. Repeat with an application selected in Apps. Desktop shortcuts may still perform their configured native actions.

Check uppercase text with Shift and layout-specific characters with AltGr. While already typing, confirm normal editing, selection and accents; with a result selected, plain Backspace must return to and edit the query. An empty query must not capture focus on Backspace. Confirm Ctrl/Alt/Super shortcuts are not inserted into search.

Hold a window and cross several workspace edges in both directions, especially returning to the workspace it came from. The preview must stay under the pointer until release. Also test Escape during a drag, a successful drop, and immediate dragging after opening Overview. The log should contain one `[CMO][DND] begin` and one `end` per completed drag, with workspace synchronization between them.

Type accented text and emoji, delete portions of a query, clear it, alternate Apps/Workspaces and then drag a window. Check that the Pango warnings do not recur. Report these native results separately from the automated tests.

## Cinnamon session checks — detailed coverage beyond the alpha13 smoke test

Use the generated runtime on stock Cinnamon 6.6.x; the earlier reference system was 6.6.9 on X11. Record the exact Cinnamon version, session type, display scaling and monitor arrangement with results.

- Open using the configured native Overview shortcut; verify single/double activation and return from Apps to Workspaces.
- Exercise arrows, Enter, Escape, Tab and Shift+Tab in Workspaces, Apps and Search. Verify focus and typing after repeated open/close cycles.
- With several application windows open, check previews, selection, minimize/maximize/close, and context menus via mouse and keyboard. Close a source window while its menu is open.
- Drag windows across workspace edges and monitors; perform workspace swipes and change workspace count. Check ordering, destination and stable adjustment values.
- Type rapidly into Search, change queries during file enumeration, clear the entry, close and reopen. Check accents, calculation, application actions and file launching.
- Disable/re-enable repeatedly, including during an opening animation, file search and context menu. Verify restored panels, stock Overview and desktop input, with no new errors in Cinnamon's Looking Glass log.
- Repeat under the supported monitor/scaling configurations. Native frame pacing, GPU behavior and memory growth require measurements in this session; automated results do not establish them.

Wayland compatibility is currently experimental: core behavior has been exercised successfully in a real Cinnamon 6.6.9 / LMDE 7 Wayland session, but wider GPU/hardware coverage and native touchpad gestures are not established. Cinnamon releases outside 6.6.x are not covered by this validation.

## Performance comparison

Run `npm run benchmark` for reproducible simulated allocation/work counters. The recorded alpha12/alpha13 comparison and the native frame-time protocol are in [PERFORMANCE.md](PERFORMANCE-UNTIL-1.0.0.md). In the Mint session, pay special attention to fast scrollbar jumps, Home/End, the last incomplete grid row, open context menus while scrolling, large fonts/scaling, immediate Enter during typing, animation reversal and desktop animations disabled. Compare the same window/app workload and monitor settings between revisions.


## alpha29-workspace-fade2

Pointer workspace swipes now stage hidden destination pages at zero opacity before mapping, preventing a full-opacity flash when moving from an empty workspace to one containing windows. The existing gesture-driven crossfade and approved Overview enter/exit motion are unchanged.
