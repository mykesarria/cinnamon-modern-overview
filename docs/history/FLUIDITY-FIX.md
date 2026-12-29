# Fluidity correction - alpha19-fluidity1

Date: 2026-09-14. Base: 0.20.0-alpha18-grid-bottom1.
Target remains Cinnamon 6.6.x. Source and generated runtime are included.

## Implemented changes

**Search reconciliation.** Matching application buttons, their section, and the Web action remain attached between queries. The Web label and activation URI are updated in place. Only obsolete matches and query-specific Calculator/Files rows are retired. The cache is bounded to six app results; it is not a cache of every past query. Clutter sibling reordering is used for already-parented actors, rather than inserting an actor that already has a parent. Keyboard selection, provider priority and pending Enter cancellation are preserved.

**Cooperative file discovery.** Recent-document scoring yields after at most 32 items or a nominal 2 ms of scoring work, whichever comes first. The time check is between items; it is not a hard latency bound for a native call. Nonmatching recent names do not create Gio.File objects or request icons. Directory batches are reduced from 48 to 24 entries, and enumerators use asynchronous closing. Search replacement, closing and disabling cancel pending slices. The existing 240 ms file-provider delay and total search budgets are retained; apps and Calculator do not wait for file discovery. DocSystem.get_all itself is a native synchronous call; this patch does not claim to make every native call asynchronous or implement a full filesystem index. Synthetic 10,000-item tests stress cancellation and yielding, not the actual size of Cinnamon's recent-documents catalog.

**Warm launcher across complete closes.** The virtualized app grid, empty search panel shell, entry and view switcher are retained once, hidden between activations. Search content is cleared and file work cancelled. Menus and transient focus work are closed/cancelled. Window previews, workspace scene and background are still disposed and built fresh, preventing stale window snapshots. The desktop is released before deferred scene cleanup. Full disable releases the cached launcher too. Catalog, monitor and theme changes remain supported. This trades some retained UI memory for fewer repeated allocations; native resident memory has not been measured.

**Windows and workspaces.** Bursts of native window-size notifications schedule one clone refresh per window rather than rebuilding the clone on every notification. A dragged clone is not rebuilt until native drag-end. Window placement refreshes selection once per completed layout group, including synchronous easing completion. Stacking notifications are coalesced and deferred during dragging. Workspace transitions paint only pages whose movement crosses the viewport; far jumps retain intermediate pages. Only these visible pages animate and control grouped completion, so an unmapped distant page cannot prematurely end their transition. Native DND ownership and easing remain in use. Multi-monitor behavior and animation policy are unchanged.

The last-row clipping fix, hover feedback, native application menus, search result order and keyboard navigation are retained. No artificial increase in animation duration was used to conceal stalls.

## Reproducible work comparison

Both versions were loaded with the same current Node VM harness. Node v22.16.0; the current TypeScript build used the explicitly selected offline compiler 5.8.3 (`CMO_TSC`). The desktop is simulated at 1366 x 768, with 600 mock apps and a 1328 x 620 app-grid viewport. Icons, layout, I/O and easing are mocks, not native compositor measurements.

| Workload / counted operation | grid-bottom1 | fluidity1 |
| --- | ---: | ---: |
| Separately rendered f/fi/fir/fire/firef/firefo/firefox: actors created | 154 | 28 |
| Same typing workload: actors destroyed | 126 | 0 |
| Ten complete warm close/reopens, no app windows: actors created | 4410 | 120 |
| Eight size notifications for each of 12 windows: clone rebuilds | 96 | 12 |
| One animated 12-window placement: focus refreshes | 12 | 1 |
| Thirty stacking notifications: window-list reads | 30 | 1 |
| Adjacent switch in eight workspaces: workspace roots visible during transition | 8 | 2 |
| Cold first Apps entry: actors created | 410 | 410 |

These counters demonstrate less repeated work in these workloads. They are NOT percentages of overall speed, FPS, input latency, memory savings or comparisons with GNOME Shell. Cold first construction and fresh window scenes still have a cost. Native CSS, text rendering, icon decoding, GPU work and frame scheduling are outside the harness.

Raw results, workload descriptions, compiler version and SHA-256 hashes of all compared runtime modules and harness files are in `benchmarks/grid-bottom1-to-fluidity1.json`. For complete reopen tests, the same viewport allocation is explicitly supplied after each ScrollView is recreated, because the VM has no native layout pass.

Reproduce from the source project:

```bash
npm ci
npm run validate
npm run benchmark
npm run benchmark:fluidity
# Compare an extracted prior installable runtime with the same current harness:
node tests/performance-benchmark.js /path/to/old/runtime
node tests/fluidity-benchmark.js /path/to/old/runtime
```

An existing compiler can be selected explicitly in offline environments with `CMO_TSC=/absolute/path/to/tsc`; no unrequested dependency update was made for this patch.

## Validation and remaining native checks

The standard validator includes 125 simulated UI/interaction scenarios: the 98 existing cases and 27 new fluidity regressions, plus activation/bridge smoke tests, strict TypeScript, syntax/module checks, six gettext catalogs and failed-build preservation tests. New tests cover retained native-order rows, recent-document batching/time budget/cancellation, stale web URIs, asynchronous closing, cache lifecycle/hotplug/theme/app changes, fresh windows, rapid reversal, drag ownership, grouped clone refreshes/restacking, synchronous easing and distant workspace jumps.

There is no Cinnamon/CJS compositor in this execution environment. No native frame capture, FPS, GPU or input-latency result is claimed. This revision is not certified as equal to GNOME or free of all stalls.

After installing, compare with the previous package under the same native session, display resolution/scaling, animation settings and open windows. Exercise first open, repeated complete close/reopen, rapid app/file/math queries, deleting/retyping, Enter and arrows while files load, window drag across workspaces and monitors, cancelled snap-back, workspace swipe in both directions, menus, theme changes, monitor changes, final-grid-row visibility, and disable/re-enable. Check the session log for new JavaScript, Clutter or Pango errors. A native profiler/frame trace is required to attribute any remaining pause and establish frame pacing.

## Native API contracts consulted

- Cinnamon CJS Mainloop source: `https://raw.githubusercontent.com/linuxmint/cjs/master/modules/script/mainloop.js` (priority argument for idle sources).
- GLib idle scheduling: `https://docs.gtk.org/glib/func.idle_add_full.html`.
- Gio asynchronous enumerator closing: `https://docs.gtk.org/gio/method.FileEnumerator.close_async.html`.
- Muffin actor ownership and sibling ordering: `https://raw.githubusercontent.com/linuxmint/muffin/master/clutter/clutter/clutter-actor.c` (`insert_child_below` requires no parent; `set_child_below_sibling` retains parent/state).
- Cinnamon 6.6.9 easing and cloning: `https://raw.githubusercontent.com/linuxmint/cinnamon/6.6.9/js/ui/environment.js` and `https://raw.githubusercontent.com/linuxmint/cinnamon/6.6.9/js/misc/windowUtils.js`.
