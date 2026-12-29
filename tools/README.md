# Native measurement tools

These run against the live Cinnamon session through `org.Cinnamon.Eval` (the user's own session, X11 or Wayland).
They measure real frame timing, unlike the simulated work counters in `tests/`.

```bash
# 1. install the probe into the running shell (once per shell restart)
python3 -c "import subprocess;subprocess.run(['gdbus','call','--session','--dest','org.Cinnamon','--object-path','/org/Cinnamon','--method','org.Cinnamon.Eval',open('tools/frame-probe.js').read()])"
# 2. open/close N times and record paints
tools/run-baseline.sh idle 15 /tmp/fp.json
# 3. summarize
python3 tools/analyze.py /tmp/fp.json.idle
```

Columns: `sync-JS ms` is the time `show()`/`hide()` blocks the main thread; `1st paint` is the first stage paint after
the call; `Δ` is the gap between consecutive paints inside the 450 ms animation window (budget 16.7 ms at 60 Hz);
`dropped~` counts missed vsyncs. Take medians over 10+ runs and compare A/B within one session.

## Per-frame phases

`frame-phases.js` records, per frame, `before-update → before-paint` (timelines + layout) and
`before-paint → after-paint` (CPU paint/submit). Summarize with `python3 tools/analyze-phases.py <dump>`.
If the per-frame work is far below the interval between paints, the limit is not the main thread
(GPU fill/bandwidth or presentation/flip timing). The layer-by-layer method used to find the redraw budget of two
monitors on X11 is in [PERFORMANCE-UNTIL-1.0.0.md](../docs/history/PERFORMANCE-UNTIL-1.0.0.md), under 2026-12-11.

`layout` and the gaps between paints say nothing once the motion has ended: on a still screen they count idle time.

## Long mixed use

`python3 tools/soak.py --rounds 120 --checkpoint 10` opens, scrolls, searches, switches views and workspaces, and records
errors, memory, actors and modal grabs at each checkpoint. 120 rounds take about 30 minutes; `--stop` ends it.

## Whole process

`python3 scripts/benchmark-native.py --help` measures frames, processor and memory of Cinnamon during a fixed workload.
Without `--output` it writes to `local/benchmarks/native/`, which is not published.
