#!/usr/bin/env python3
"""Per-frame phase medians from frame-phases.js dumps: update (timelines+layout), paint, total, interval."""
import json, sys, statistics as st
from collections import defaultdict
g = defaultdict(list)
for r in json.load(open(sys.argv[1])): g[(r['label'], r['kind'])].append(r)
print(f"{'scenario':<20}{'frames':>7}{'update ms':>10}{'paint ms':>9}{'frame work':>11}{'p90 work':>9}{'interval':>9}")
for (label, kind), rs in g.items():
    upd=[];pnt=[];tot=[];itv=[];nf=[]
    for r in rs:
        f=[x for x in r['frames'] if x['bu']<=320]
        nf.append(len(f))
        for a,b in zip(f,f[1:]): itv.append(b['bu']-a['bu'])
        for x in f: upd.append(x['upd']); pnt.append(x['paint']); tot.append(x['total'])
    q=lambda a,p: sorted(a)[int(p*(len(a)-1))] if a else 0
    print(f"{label+' '+kind:<20}{st.median(nf):7.0f}{st.median(upd):10.2f}{st.median(pnt):9.2f}{st.median(tot):11.2f}{q(tot,.9):9.2f}{st.median(itv) if itv else 0:9.1f}")
