#!/usr/bin/env python3
"""Summarize frame-probe.json: per label/kind -> sync JS ms, latency to 1st paint, frame stats."""
import json, sys, statistics as st
from collections import defaultdict
data = json.load(open(sys.argv[1])); VS = 16.667
g = defaultdict(list)
for r in data: g[(r['label'], r['kind'])].append(r)
def pct(a, q): a = sorted(a); return a[min(len(a)-1, int(q*len(a)))] if a else float('nan')
print(f"{'scenario':<18}{'n':>3} {'sync-JS ms':>11} {'1st paint':>10} {'frames':>7} {'worst Δ':>8} {'p95 Δ':>7} {'late>1.5v':>10} {'dropped~':>9}")
for (label, kind), rs in g.items():
    sync = [r['callMs'] for r in rs]; first = []; worst = []; p95 = []; late = []; drop = []; nf = []
    for r in rs:
        p = [t for t in r['paintsMs'] if t <= r['callMs'] + 450]   # animation window
        if len(p) < 2: continue
        d = [b - a for a, b in zip(p, p[1:])]
        first.append(p[0]); nf.append(len(p)); worst.append(max(d)); p95.append(pct(d, .95))
        late.append(sum(1 for x in d if x > 1.5*VS)); drop.append(sum(max(0, round(x/VS)-1) for x in d))
    f = lambda a: f"{st.median(a):.1f}" if a else "-"
    print(f"{label+' '+kind:<18}{len(rs):>3} {f(sync):>11} {f(first):>10} {f(nf):>7} {f(worst):>8} {f(p95):>7} {f(late):>10} {f(drop):>9}")
print("\n(median across runs; Δ = gap between consecutive paints; budget 16.7 ms @60 Hz; dropped~ = missed vsyncs)")
