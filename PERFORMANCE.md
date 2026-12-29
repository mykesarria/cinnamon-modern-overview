# Performance

The state of 1.0.0, measured in real Cinnamon sessions in December 2026. Every measurement with its method, the older ones and the experiments that did not help are in [docs/history/PERFORMANCE-UNTIL-1.0.0.md](docs/history/PERFORMANCE-UNTIL-1.0.0.md). The build of 2026-12-29 was measured against the one before it, alternated, on two of these machines: frames, processor time and memory did not differ beyond the variation between runs.

## Frames

Median time between painted frames. At 60 Hz a perfect result is 16.7 ms.

| Machine and session | Open / close Windows | Windows to Applications |
| --- | ---: | ---: |
| Intel i3-7100U, HD 620, Cinnamon 6.8 Wayland, two 1366×768 monitors | 16.7 / 16.7 ms | 16.7 ms |
| Same, X11, one monitor | 17 / 17 ms | 18 ms |
| Same, X11, two monitors | 17 / 17–20 ms, about every third opening at 30 FPS | 31–38 ms |
| AMD A10-9700, Radeon R7, Cinnamon 6.6 X11, 1366×768 | 17–18 / 17–18 ms | 31–33 ms |
| AMD A10-9700, GeForce 210 (nouveau), Cinnamon 6.6 X11, 1366×768 | 17 / 17 ms | 31–34 ms |
| Intel RPL-U laptop, Cinnamon 6.6 X11, two 1920×1080 monitors | 30–35 / 30–42 ms | not measured |

With 36 to 39 windows open, openings take 27–60 ms per frame depending on the machine.

Search and menus: the longest paint of each step is 5 to 12 ms on the Intel and AMD machines.

## Memory and idle cost

- 120 mixed rounds in 30 minutes on Cinnamon 6.8 (about 720 openings): 241.3 to 244.1 MiB for the whole of Cinnamon, without steady growth, with the same number of actors.
- 543 mixed rounds in 12 minutes on the AMD machine: 308 MiB after the first minute, 311 to 313.5 MiB from then on.
- Switching the extension off and on 20 times: 267 to 266 MiB.
- Closed, on a still screen, the extension paints nothing and keeps no timer.

## Limits that are not the extension's

- **Two monitors on X11.** A redraw that covers most of both screens waits for both of them and drops to about 30 FPS, in Cinnamon's own Overview and in Expo too. Main-thread work is about 5 ms per frame there. The extension does not ask for Xorg options such as `AsyncFlipSecondaries`, and must not depend on them.
- **Processor power saving on the AMD machine.** The fades of Applications last 110 to 250 ms and end before the processor speeds up. With the processor kept busy, the same build runs them at 16.7 ms.
- **The GeForce 210** cannot fill the layers of the Applications fade in time. Lightweight mode brings it to 17 ms.
- **Changing workspace with 36 windows** holds AMD machines for 140 to 260 ms: it is `Meta.Workspace.activate()`, with Overview closed too.

## What keeps it fast

Each of these came from a measurement. Keep them when changing the code.

- **No CSS `box-shadow`.** St blurs it on the processor on the first paint after every map and every new size: 133 ms when results appeared, against 10–12 ms with images in nine parts.
- **The Windows scene is built beforehand**, while Overview is closed: synchronous work at opening fell from 37.5 to 24.9 ms.
- **Titles appear after the motion**, a few per frame, instead of all in its last frame.
- **The grid mounts only the visible rows**, and prepares others in steps of 5 ms.
- **Few full-screen layers.** The wallpaper is dimmed by a shader (6.6) or by its opacity (6.8) instead of a layer on top. On 6.8 with X11 Muffin stacks two copies of the wallpaper; the lower one is hidden.
- **Typing** costs 5.7 ms per key (median). A longer word filters the previous matches.
- **Files** are scanned asynchronously, with a time limit, and stop when the query changes.
- **Native easing only**, no JavaScript per frame.

## Measuring

The tools and their use: [tools/README.md](tools/README.md). To be able to trust a comparison:

- Interleave the variants in one session (A, B, A, B). Runs apart differ more than the variants.
- Restart Cinnamon after installing a build on 6.6; `ReloadXlet` keeps the old modules.
- Close what plays video or scrolls on any monitor.
- Say which numbers are simulated counters and which are frames.
