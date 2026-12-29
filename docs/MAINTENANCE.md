# Maintenance and native-feel guardrails

Modern Overview should behave like a lightweight Cinnamon feature rather than an application layered on top of the shell. Cleanup and optimization work must preserve that constraint before adding visual novelty.

## Motion contract

`MOTION` in `src/constants.ts` holds every duration, and `tests/motion-regressions.js` and `tests/overview-preferences-regressions.js` check the behavior that depends on them. Defaults, in milliseconds:

| Motion | Duration | Follows a setting |
| --- | ---: | --- |
| Windows move to and from their places | 260 / 240 | opening / closing time |
| Overview background with windows, in / out | 280 / 260 | opening / closing time + 20 |
| Background waits before it leaves | 148 | closing time × 160 / 260 |
| Controls appear: delay, fade | 176, 100 | delay: opening time × 190 / 280 |
| Empty workspace, in / out | 260 / 210 | empty desktop times |
| View (Applications, Search), in / out | 110 / 75 | |
| Rearranging the previews | 230 | |
| Workspace change, and its crossfade during a drag | 160 | |
| End of a workspace swipe | 120 | |
| Pointer and focus feedback, in / out | 75 / 85 | |

Do not change these values to make a measurement look better. A timing change needs a problem that can be reproduced in a real session, and a comparison there. Speed comes from doing less work, not from shorter animations.

## Performance rules

- No periodic polling for state that Cinnamon can provide through signals.
- No JavaScript per-frame interpolation; use native Clutter/St easing and compositor primitives.
- Keep work on typing, pointer movement, resize and restack paths bounded and coalesced.
- Do not perform synchronous filesystem traversal in the interactive search path.
- Expensive or unbounded provider work must be cancellable and yield to the main loop.
- Preserve App Grid virtualization and avoid creating hidden rows/icons merely for layout measurement.
- Treat simulated benchmarks as work/allocation counters only. They do not substitute for native Muffin frame-time, FPS or high-refresh testing.

## State ownership

- `_viewMode` is the authoritative base/search view state. Public compatibility flags must be synchronized from it rather than independently mutated.
- Search origin remains explicit so Escape can restore the correct parent view.
- A transition should have one opacity/motion owner. Avoid nested fades that blend the live desktop, background and clones simultaneously.
- Window handoff and panel release must remain deterministic across rapid reversal, disable and monitor/workarea changes.

## Lifecycle rules

- Every signal, timeout, idle, cancellable, actor and native grab must have one clear owner and teardown path.
- Use the shared `lifecycle` helper for repetitive defensive cleanup where the owning module has access to the extension runtime.
- Keep `overviewBridge` and `panelBridge` standalone: rollback/smoke paths intentionally load them without the complete extension module graph.
- A cleanup refactor must leave zero pending timers after disable and keep signal counts bounded across repeated complete open/close cycles.
- Do not hide unexpected logic failures behind new blanket `catch {}` blocks. Defensive catches are for optional/native teardown boundaries, not normal control flow.

## Changing the code

A cleanup must not change behavior. Before a release:

1. `npm run validate` passes (types, build, every simulated and native-contract test, packaging).
2. A changed flow is tried in a real Cinnamon session: opening, closing, Search, Escape, dragging, panels and several monitors. Record it in [TEST-MATRIX.md](TEST-MATRIX.md).
3. A change meant for speed is compared with the previous build in the same session, with the two variants interleaved. Separate runs differ more than the variants do.
4. `CHANGELOG.md` says what a person will notice.

If a cleanup changes layout, timing or interaction without a reason, treat it as a regression.

`ReloadXlet` on Cinnamon 6.6 keeps the old submodules in memory. Restart Cinnamon (X11) or log in again before judging a new build.

## New Cinnamon versions

The extension replaces private parts of Cinnamon, so a new series needs a check before `cinnamon-version` in `assets/metadata.json` grows:

- `tests/private-api-contract-native.js` compares what is used with the installed Cinnamon.
- Read the changes of `overview.js`, `workspace.js` and `workspacesView.js`: seven modules are adapted from them. The last comparison, up to 6.8.7, is in [NATIVE-OVERVIEW-BASES.md](history/NATIVE-OVERVIEW-BASES.md).
- Gestures: [CINNAMON-68-GESTURES.md](CINNAMON-68-GESTURES.md).
