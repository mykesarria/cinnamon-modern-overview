#!/usr/bin/env python3
"""Measure the live Cinnamon process during a reproducible Overview workload.

Run from the desktop session. This reads /proc and drives the already installed
Overview through Cinnamon's own D-Bus Eval entry point. It does not install or
reload an extension. Results describe the whole Cinnamon process.
"""

import argparse
import ast
import json
import math
import os
from pathlib import Path
import re
import statistics
import subprocess
import time
from datetime import datetime, timezone


ROOT = Path(__file__).resolve().parent.parent
UUID = "modern-overview@mykesarria"
BUS = ["gdbus", "call", "--session", "--dest", "org.Cinnamon",
       "--object-path", "/org/Cinnamon", "--method", "org.Cinnamon.Eval"]
HZ = os.sysconf("SC_CLK_TCK")


def run_eval(script):
    result = subprocess.run(BUS + [script], capture_output=True, text=True,
                            timeout=20, check=True)
    match = re.fullmatch(r"""\((true|false), ('.*'|".*")\)""", result.stdout.strip(), re.S)
    if not match:
        raise RuntimeError("Unexpected Cinnamon Eval response: " + result.stdout[:300])
    value = ast.literal_eval(match.group(2))
    if match.group(1) != "true":
        raise RuntimeError("Cinnamon Eval failed: " + value[:300])
    return value


def eval_json(script):
    value = json.loads(run_eval(script))
    return json.loads(value) if isinstance(value, str) else value


def wait_for_benchmark(identifier, expected_ms, collect=None, interval=.05):
    # Timers start after synchronous scene preparation, so their sum is a lower bound.
    next_check = time.monotonic() + expected_ms / 1000
    deadline = next_check + 30
    while True:
        now = time.monotonic()
        if now >= next_check:
            state = eval_json("JSON.stringify((()=>{const b=global.__cmoNativeBenchmark;"
                              "return b&&{id:b.id,done:b.done,cancelled:b.cancelled}})())")
            if not state or state.get("id") != identifier or state.get("cancelled"):
                raise RuntimeError("Native benchmark lost ownership or was cancelled")
            if state.get("done"):
                if collect: collect()
                return eval_json("JSON.stringify(global.__cmoNativeBenchmark)")
            next_check = now + .25
        if now >= deadline:
            raise RuntimeError("Native benchmark did not complete within its bounded wait")
        time.sleep(interval if collect else max(.001, min(.25, next_check - now)))
        if collect: collect()


def start_work_profile(chrome=False):
    return eval_json("""JSON.stringify((()=>{
      if(global.__cmoWorkProfile)throw Error('Work profiler already active');
      const ext=(imports.ui?.extension?.getExtension?.('modern-overview@mykesarria')?.imports||imports.extensions['modern-overview@mykesarria']),GLib=imports.gi.GLib;
      const p={calls:[],wrappers:[],stack:[],skipped:[]};global.__cmoWorkProfile=p;
      const targets=[
        [ext.windowClone.WindowClone.prototype,['refreshClone','_init','_onRealWindowSizeChanged']],
        [ext.windowOverlay.WindowOverlay.prototype,['_init','_onStyleChanged','updatePositions','show','hide','_captionPreferredHeight','_closeButtonSize']],
        [ext.workspace.WorkspaceMonitor.prototype,['_init','positionWindows','_computeAllWindowSlots','_alignWindowRows','_showWindowOverlay','_updateEmptyPlaceholder','zoomToOverview','zoomFromOverview']],
        [ext.workspace.Workspace.prototype,['zoomToOverview','zoomFromOverview']],
        [ext.workspacesView.WorkspacesView.prototype,['_init','_updateVisibility','_onRestacked','destroy']],
        [ext.overview.Overview.prototype,['_animateVisible','_animateNotVisible','_showDone','_hideDone','_layoutContents','_createDesktopBackground','_destroyOverviewActors']],
        [ext.appGrid.AppGrid.prototype,['_rebuildGrid','_populateRow']],
        [ext.searchResults.SearchResults.prototype,['search','_clearContent','_buildAppsSection','_syncAdaptiveHeight']],
        [ext.theme,['bind']],
        [ext.appCatalog,['getAppCatalog']],
        [ext.appIcons,['createAppIcon']]
      ];
      const labels=['clone','overlay','monitor','workspace','workspaces-view','overview','grid','search','theme','app-catalog','app-icons'];
      if(PROFILE_CHROME){
        const layout=imports.ui.main.layoutManager;
        targets.push([layout,['updateChrome']],[layout._chrome,['updateRegions']],
          [imports.ui.panel.Panel.prototype,['_setClipRegion']]);
        labels.push('layout','chrome','panel');
      }
      for(let i=0;i<targets.length;i++)for(const name of targets[i][1]){
        const proto=targets[i][0],label=labels[i]+'.'+name,original=proto[name];
        if(typeof original!=='function'){p.skipped.push(label);continue;}
        const wrapped=function(...args){
          const start=GLib.get_monotonic_time(),entry={child:0,depth:p.stack.length};
          p.stack.push(entry);
          try{return original.apply(this,args)}finally{
            const elapsed=GLib.get_monotonic_time()-start;
            p.stack.pop();if(p.stack.length)p.stack[p.stack.length-1].child+=elapsed;
            p.calls.push({name:label,t_ms:start/1000,duration_ms:elapsed/1000,
              self_ms:Math.max(0,elapsed-entry.child)/1000,depth:entry.depth});
          }
        };
        p.wrappers.push({proto,name,original,wrapped});proto[name]=wrapped;
      }
      return {installed:p.wrappers.length,skipped:p.skipped};
    })())""".replace('PROFILE_CHROME', str(chrome).lower()))


def stop_work_profile():
    return eval_json("JSON.stringify((()=>{const p=global.__cmoWorkProfile;"
        "if(!p)return {calls:[],restored:0};"
        "let restored=0;for(const w of p.wrappers)if(w.proto[w.name]===w.wrapped){"
        "w.proto[w.name]=w.original;restored++;}"
        "const result={calls:p.calls,restored,skipped:p.skipped};"
        "delete global.__cmoWorkProfile;return result})())")


def start_clone_sine_trial():
    return eval_json("JSON.stringify((()=>{"
        "const Clutter=imports.gi.Clutter,proto=Clutter.Actor.prototype;"
        "if(global.__cmoCloneSineTrial)throw Error('Clone trial already active');"
        "const trial={original:proto.ease,applied:0};global.__cmoCloneSineTrial=trial;"
        "proto.ease=function(params){"
        "if(this._overviewWindowActor&&params&&"
        "Object.prototype.hasOwnProperty.call(params,'translation_x')&&"
        "Object.prototype.hasOwnProperty.call(params,'scale_x')&&"
        "(params.duration===320||params.duration===300)){"
        "trial.applied++;params=Object.assign({},params,{mode:Clutter.AnimationMode.EASE_IN_OUT_SINE})}"
        "return trial.original.call(this,params)};return {active:true}})())")


def stop_clone_sine_trial():
    return eval_json("JSON.stringify((()=>{const trial=global.__cmoCloneSineTrial;"
        "if(!trial)return {restored:false,applied:0};"
        "imports.gi.Clutter.Actor.prototype.ease=trial.original;"
        "const applied=trial.applied;delete global.__cmoCloneSineTrial;"
        "return {restored:true,applied}})())")


def find_cinnamon():
    result = subprocess.run(["pgrep", "-x", "cinnamon"], capture_output=True,
                            text=True, check=True)
    pids = [int(line) for line in result.stdout.splitlines() if line.strip()]
    if len(pids) != 1:
        raise RuntimeError(f"Expected one Cinnamon process, found {pids}")
    return pids[0]


def read_fields(path):
    fields = {}
    for line in path.read_text().splitlines():
        if ":" in line:
            key, value = line.split(":", 1)
            try:
                fields[key] = int(value.strip().split()[0])
            except (IndexError, ValueError):
                continue
    return fields


def sample(pid):
    started = time.monotonic_ns() / 1_000_000
    proc = Path("/proc") / str(pid)
    stat = (proc / "stat").read_text().rsplit(")", 1)[1].split()
    memory = read_fields(proc / "smaps_rollup")
    io = read_fields(proc / "io")
    status = read_fields(proc / "status")
    return {
        "t_start_ms": started,
        "t_ms": time.monotonic_ns() / 1_000_000,
        "cpu_user_s": int(stat[11]) / HZ,
        "cpu_system_s": int(stat[12]) / HZ,
        "minor_faults": int(stat[7]),
        "major_faults": int(stat[9]),
        "rss_kb": memory["Rss"],
        "pss_kb": memory["Pss"],
        "private_kb": memory["Private_Clean"] + memory["Private_Dirty"],
        "threads": status.get("Threads", 0),
        "read_bytes": io["read_bytes"],
        "write_bytes": io["write_bytes"],
        "rchar": io["rchar"],
        "wchar": io["wchar"],
        "syscr": io["syscr"],
        "syscw": io["syscw"],
    }


def percentile(values, fraction):
    if not values:
        return None
    ordered = sorted(values)
    point = (len(ordered) - 1) * fraction
    low = math.floor(point)
    high = math.ceil(point)
    return round(ordered[low] + (ordered[high] - ordered[low]) * (point - low), 3)


def summarize_frames_only(name, start, end, frames, refresh_hz):
    # Both paints must be inside the phase; retain long gaps within it.
    intervals = [item["dt_ms"] for item in frames
                 if start <= item["t_ms"] - item["dt_ms"]
                 and item["t_ms"] <= end and 0 < item["dt_ms"]]
    budget = 1000 / refresh_hz
    return {"name": name, "duration_ms": round(end - start, 1),
            "paint_intervals": len(intervals),
            "paint_interval_p50_ms": percentile(intervals, 0.5),
            "paint_interval_p95_ms": percentile(intervals, 0.95),
            "paint_interval_p99_ms": percentile(intervals, 0.99),
            "paint_interval_max_ms": round(max(intervals), 3) if intervals else None,
            "paint_intervals_over_budget": sum(value > budget * 1.2 for value in intervals),
            "paint_intervals_over_1_5x_budget": sum(value > budget * 1.5 for value in intervals),
            "paint_intervals_over_2x_budget": sum(value > budget * 2.2 for value in intervals)}


def summarize_clone_motion(motions, frames, refresh_hz, phase_starts=None):
    summaries = []
    for name in dict.fromkeys(item["phase"] for item in motions):
        clones = [item for item in motions if item["phase"] == name]
        completed = [item for item in clones if item.get("finished") is True
                     and item.get("paintEndMs") is not None]
        row = {"name": name, "clones": len(clones), "completed": len(completed),
               "cancelled": sum(item.get("finished") is False for item in clones)}
        if not completed or len(completed) != len(clones):
            row["error"] = "missing or interrupted clone completion"
            summaries.append(row)
            continue
        start = min(item["requestedMs"] for item in clones)
        end = max(item["paintEndMs"] for item in clones)
        # Both paints must belong to this motion: do not include the preceding idle gap.
        motion_frames = [frame for frame in frames
                         if start <= frame["t_ms"] - frame["dt_ms"]
                         and frame["t_ms"] <= end]
        row.update(summarize_frames_only(name, start, end, motion_frames, refresh_hz))
        intervals = [frame["dt_ms"] for frame in motion_frames if frame["dt_ms"] > 0]
        paints = [frame["t_ms"] for frame in frames if start < frame["t_ms"] <= end]
        row["first_paint_latency_ms"] = round(min(paints) - start, 3) if paints else None
        activation = phase_starts.get(name) if phase_starts is not None else None
        if activation is not None:
            first_paint = next((frame["t_ms"] for frame in frames
                                if activation <= frame["t_ms"] <= end), None)
            row["activation_to_first_paint_ms"] = (
                round(first_paint - activation, 3) if first_paint is not None else None)
            row["activation_to_animation_request_ms"] = round(start - activation, 3)
        observed = next((item for item in clones if item.get("firstMotionPaintMs") is not None), None)
        if observed is not None:
            first_motion = observed["firstMotionPaintMs"]
            row["motion_sample_window_id"] = observed["windowId"]
            row["activation_to_first_motion_paint_ms"] = (
                round(first_motion - activation, 3) if activation is not None else None)
            row["moving_paints"] = summarize_frames_only(name, first_motion, end, frames, refresh_hz)
        row["paint_cadence_hz"] = round(1000 * len(intervals) / sum(intervals), 2) if intervals else None
        row["clone_duration_p50_ms"] = percentile(
            [item["stoppedMs"] - item["requestedMs"] for item in clones], 0.5)
        row["clone_duration_max_ms"] = round(max(
            item["stoppedMs"] - item["requestedMs"] for item in clones), 3)
        updates = [item["firstUpdateMs"] for item in clones if "firstUpdateMs" in item]
        if updates:
            first_visible = next((frame["t_ms"] for frame in frames
                                  if min(updates) <= frame["t_ms"] <= end), None)
            row["first_update_to_final_paint_ms"] = round(end - min(updates), 3)
            row["visible_motion_duration_ms"] = round(end - first_visible, 3) if first_visible is not None else None
        row["nominal_durations_ms"] = sorted(set(item.get("nominalDurationMs", 0) for item in clones))
        summaries.append(row)
    return summaries


def summarize_phase(name, start, end, samples, frames, refresh_hz):
    rows = [row for row in samples
            if start <= row.get("t_start_ms", row["t_ms"]) and row["t_ms"] <= end]
    if len(rows) < 2:
        return {"name": name, "error": "too few process samples"}
    before = [row for row in samples if row["t_ms"] <= start]
    after = [row for row in samples if row.get("t_start_ms", row["t_ms"]) >= end]
    if not before or not after:
        return {"name": name, "error": "process samples do not bracket the phase"}
    outer_first = max(before, key=lambda row: row["t_ms"])
    outer_last = min(after, key=lambda row: row.get("t_start_ms", row["t_ms"]))
    first, last = rows[0], rows[-1]
    window_start = outer_first.get("t_start_ms", outer_first["t_ms"])
    window_end = outer_last["t_ms"]
    elapsed = max(0.001, (window_end - window_start) / 1000)
    def counters(row):
        return {"cpu_ms": (row["cpu_user_s"] + row["cpu_system_s"]) * 1000,
                "disk_read_bytes": row["read_bytes"], "disk_write_bytes": row["write_bytes"],
                "logical_read_bytes": row["rchar"], "logical_write_bytes": row["wchar"],
                "minor_faults": row["minor_faults"], "major_faults": row["major_faults"]}
    inner_start, inner_end = counters(first), counters(last)
    outer_start, outer_end = counters(outer_first), counters(outer_last)
    bounds = {key: {"lower": round(inner_end[key] - inner_start[key], 3),
                    "upper": round(outer_end[key] - outer_start[key], 3)}
              for key in outer_start}
    return {
        **summarize_frames_only(name, start, end, frames, refresh_hz),
        "sample_count": len(rows),
        "counter_window": {"start_ms": window_start, "end_ms": window_end,
                           "duration_ms": round(window_end - window_start, 3),
                           "before_phase_ms": round(start - window_start, 3),
                           "after_phase_ms": round(window_end - end, 3)},
        "counter_scope": "whole-process bracket includes shoulders and sampling skew; bounds are sampled-counter deltas, not exact phase attribution",
        "counter_bounds": bounds,
        **{key: value["upper"] for key, value in bounds.items()},
        "cpu_percent_one_core": round(bounds["cpu_ms"]["upper"] / 1000 / elapsed * 100, 2),
        "rss_start_kb": first["rss_kb"],
        "rss_end_kb": last["rss_kb"],
        "rss_peak_kb": max(row["rss_kb"] for row in rows),
        "pss_start_kb": first["pss_kb"],
        "pss_end_kb": last["pss_kb"],
        "pss_peak_kb": max(row["pss_kb"] for row in rows),
        "private_peak_kb": max(row["private_kb"] for row in rows),
    }


def benchmark_script(identifier, clone_motion=False, motion_cycles=None):
    # The phase clock and Python's time.monotonic_ns() use CLOCK_MONOTONIC.
    return """(()=>{
      const GLib=imports.gi.GLib, ML=imports.mainloop, Main=imports.ui.main;
      if(global.__cmoNativeBenchmark && !global.__cmoNativeBenchmark.done && !global.__cmoNativeBenchmark.cancelled)
        throw Error('Native benchmark already active');
      const b={id:ID,marks:[],frames:[],motions:[],errors:[],done:false};
      global.__cmoNativeBenchmark=b;
      const now=()=>GLib.get_monotonic_time()/1000;
      let previousFrame=0;
      const stoppedSincePaint=[];
      const transformKeys=['translation_x','translation_y','scale_x','scale_y'];
      let motionProbe=null, choseMotionProbe=false;
      if(CAPTURE_MOTION){
        const proto=imports.gi.Clutter.Actor.prototype;
        b.originalEase=proto.ease;
        b.instrumentedEase=function(params){
          if(!this._delegate?.metaWindow || !(params.duration>0) ||
             params.scale_x===undefined || !/^(first|warm)_(open|close)(_|$)/.test(b.phase||''))
            return b.originalEase.call(this,params);
          const record={phase:b.phase,windowId:this._delegate.metaWindow.get_stable_sequence(),
            requestedMs:now(),nominalDurationMs:params.duration};
          b.motions.push(record);
          if(!choseMotionProbe && this.mapped!==false){
            const initial=[];
            for(const key of transformKeys){
              if(!Number.isFinite(params[key])) continue;
              const value=this[key];
              if(Number.isFinite(value) && Math.abs(value-params[key])>1e-6)
                initial.push([key,value]);
            }
            if(initial.length){
              choseMotionProbe=true;
              motionProbe={actor:this,record,initial};
            }
          }
          const stopped=params.onStopped;
          return b.originalEase.call(this,{...params,
            onStopped:finished=>{
              record.stoppedMs=now();record.finished=finished;
              stoppedSincePaint.push(record);
              stopped?.(finished);
            }});
        };
        proto.ease=b.instrumentedEase;
      }
      b.cancel=()=>{
        if(b.timerId){ML.source_remove(b.timerId);b.timerId=0;}
        if(b.paintId){global.stage.disconnect(b.paintId);delete b.paintId;}
        const proto=imports.gi.Clutter.Actor.prototype;
        if(b.originalEase && proto.ease===b.instrumentedEase)proto.ease=b.originalEase;
        if(!b.done)b.cancelled=true;
        delete b.originalEase;delete b.instrumentedEase;delete b.cancel;
      };
      b.paintId=global.stage.connect('after-paint',()=>{
        const t=now();
        if(previousFrame) b.frames.push({t_ms:t,dt_ms:t-previousFrame});
        previousFrame=t;
        if(motionProbe){
          const {actor,record,initial}=motionProbe;
          if(record.finished===false || actor.is_finalized?.()) motionProbe=null;
          else if(actor.mapped!==false && (!actor.get_paint_opacity || actor.get_paint_opacity()>0)){
            for(const [key,value] of initial){
              const current=actor[key];
              if(!Number.isFinite(current) || Math.abs(current-value)<=1e-6) continue;
              record.firstMotionPaintMs=t;
              motionProbe=null;
              break;
            }
          }
        }
        for(const record of stoppedSincePaint)
          if(record.paintEndMs===undefined) record.paintEndMs=t;
        stoppedSincePaint.length=0;
      });
      const modern=()=>(imports.ui.main.switcherGroup ?? global.overlay_group).get_children()
        .find(a=>a.name==='cmo-overview')?._delegate;
      const sequence=[
        ['idle_before',2500,()=>{}],
        ['first_open',800,()=>Main.overview.show()],
        ['first_close',800,()=>Main.overview.hide()],
        ['idle_between',1800,()=>{}]
      ];
      const motionCycles=MOTION_CYCLES;
      for(let i=1;i<=(motionCycles ?? 5);i++){
        sequence.push(['warm_open_'+i,700,()=>Main.overview.show()],
                      ['warm_close_'+i,700,()=>Main.overview.hide()]);
      }
      if(motionCycles===null) sequence.push(
        ['apps_open',850,()=>Main.overview.showAppGrid()],
        ['search_one_char',1100,()=>{const o=modern();if(!o)throw Error('Modern Overview unavailable');o.searchEntry.set_text('f')}],
        ['search_apps',1100,()=>{const o=modern();if(!o)throw Error('Modern Overview unavailable');o.searchEntry.set_text('firefox')}],
        ['search_files',1500,()=>{const o=modern();if(!o)throw Error('Modern Overview unavailable');o.searchEntry.set_text('cmo-benchmark-no-match')}],
        ['search_clear',750,()=>{const o=modern();if(!o)throw Error('Modern Overview unavailable');o.searchEntry.set_text('')}],
        ['final_close',850,()=>Main.overview.hide()]
      );
      sequence.push(['idle_after',2200,()=>{}]);
      b.expectedMs=sequence.reduce((sum,item)=>sum+item[1],0);
      let index=0;
      const step=()=>{
        if(index>0)b.marks.push({name:sequence[index-1][0],kind:'end',t_ms:now()});
        if(index>=sequence.length){
          b.done=true;
          b.cancel();
          b.finishedMs=now();return false;
        }
        const item=sequence[index++];
        b.phase=item[0];
        motionProbe=null;choseMotionProbe=false;
        b.marks.push({name:item[0],kind:'start',t_ms:now()});
        try{item[2]()}catch(error){b.errors.push(item[0]+': '+String(error))}
        b.timerId=ML.timeout_add(item[1],()=>{b.timerId=0;return step()});
        return false;
      };
      step();
      return JSON.stringify({id:b.id,expectedMs:b.expectedMs});
    })()""".replace("ID", json.dumps(identifier), 1).replace(
        "CAPTURE_MOTION", str(clone_motion).lower()).replace("MOTION_CYCLES", json.dumps(motion_cycles))


def memory_script(identifier, cycles, query_mode):
    return """(()=>{
      const GLib=imports.gi.GLib, ML=imports.mainloop, Main=imports.ui.main;
      if(global.__cmoNativeBenchmark && !global.__cmoNativeBenchmark.done && !global.__cmoNativeBenchmark.cancelled)
        throw Error('Native benchmark already active');
      const b={id:ID,marks:[],errors:[],done:false};
      global.__cmoNativeBenchmark=b;
      const now=()=>GLib.get_monotonic_time()/1000;
      const modern=()=>(imports.ui.main.switcherGroup ?? global.overlay_group).get_children()
        .find(a=>a.name==='cmo-overview')?._delegate;
      let saved=null;
      const installIsolation=()=>{
        const o=modern(), p=o&&o.searchResultsPanel;
        if(!p)return;
        saved={panel:p,recent:p._scanRecentFiles,roots:p._getPriorityFileSearchRoots};
        if(MODE==='files_no_recent')p._scanRecentFiles=function(_q,_g,_c,_b,_candidate,done){done()};
        if(MODE==='files_no_enum')p._getPriorityFileSearchRoots=function(){return []};
      };
      const restore=()=>{
        if(!saved)return;
        saved.panel._scanRecentFiles=saved.recent;
        saved.panel._getPriorityFileSearchRoots=saved.roots;
        saved=null;
      };
      const mark=(kind,cycle)=>{
        const o=modern(), p=o&&o.searchResultsPanel;
        b.marks.push({kind,cycle,t_ms:now(),query:o&&o.searchEntry.get_text(),
          appRows:p&&p._appRows.size,sections:p&&p._sections.size,
          buttons:p&&p._resultButtons.length,
          pending:p&&p._fileSearchPending});
      };
      Main.overview.showAppGrid();
      let cycle=0;
      const run=()=>{
        if(cycle>=CYCLES){
          restore();
          Main.overview.hide();
          ML.timeout_add(1500,()=>{mark('final_idle',cycle);b.done=true;return false});
          return false;
        }
        const o=modern();
        if(!o){restore();b.errors.push('Modern Overview unavailable');b.done=true;return false}
        const term=MODE==='apps'?'f':(MODE.startsWith('files')?'cmo-benchmark-no-match':
          (cycle%2===0?'firefox':'cmo-benchmark-no-match'));
        o.searchEntry.set_text(term);
        mark('query_start',cycle);
        ML.timeout_add(850,()=>{
          mark('query_end',cycle);
          o.searchEntry.set_text('');
          ML.timeout_add(550,()=>{mark('clear_end',cycle);cycle++;run();return false});
          return false;
        });
        return false;
      };
      ML.timeout_add(1300,()=>{mark('initial_idle',-1);installIsolation();run();return false});
      return JSON.stringify({id:b.id,expectedMs:1300+CYCLES*1400+1500});
    })()""".replace("ID", json.dumps(identifier), 1).replace("CYCLES", str(cycles), 2).replace("MODE", json.dumps(query_mode))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--interval-ms", type=int, default=50)
    parser.add_argument("--refresh-hz", type=float, default=60.0)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--frames-only", action="store_true",
                        help="capture Cinnamon after-paint intervals without /proc process access")
    parser.add_argument("--clone-motion", action="store_true",
                        help="measure actual clone easing completion and its final paint; requires --frames-only")
    parser.add_argument("--motion-cycles", type=int,
                        help="run only open/close with this many warm cycles; requires --frames-only --clone-motion")
    parser.add_argument("--trial-close-tint", action="store_true",
                        help="temporarily test the no-delay quintic closing tint; restore live values afterward")
    parser.add_argument("--profile-clone-work", action="store_true",
                        help="temporarily time clone refresh, workspace/overlay layout and zoom calls")
    parser.add_argument("--trial-clone-sine", action="store_true",
                        help="temporarily use sine easing only for window clone open/close")
    parser.add_argument("--manual-dnd-seconds", type=int,
                        help="capture real user drag interactions for this many seconds")
    parser.add_argument("--idle-open-seconds", type=int,
                        help="capture Overview open without intentional interaction")
    parser.add_argument("--search-memory-cycles", type=int,
                        help="repeat search/clear and record settled memory after every cycle")
    parser.add_argument("--search-memory-query", choices=("apps", "files", "mixed", "files_no_recent", "files_no_enum"),
                        default="mixed", help="query family for memory cycles")
    args = parser.parse_args()
    if not 20 <= args.interval_ms <= 1000:
        parser.error("--interval-ms must be between 20 and 1000")
    if not 30 <= args.refresh_hz <= 240:
        parser.error("--refresh-hz must be between 30 and 240")
    if args.motion_cycles is not None and (
            not args.frames_only or not args.clone_motion or not 1 <= args.motion_cycles <= 200):
        parser.error("--motion-cycles requires --frames-only --clone-motion and a value between 1 and 200")

    installed = Path.home() / ".local/share/cinnamon/extensions" / UUID / "metadata.json"
    source = ROOT / "assets/metadata.json"
    installed_version = json.loads(installed.read_text())["version"]
    source_version = json.loads(source.read_text())["version"]
    identifier = f"cmo-{os.getpid()}-{int(time.time())}"
    if args.frames_only:
        if args.search_memory_cycles or args.manual_dnd_seconds or args.idle_open_seconds:
            parser.error("--frames-only supports the automated open/close workload only")
        original_tint = None
        work_profile_started = False
        work_profile = None
        clone_sine_started = False
        clone_sine_trial = None
        if args.trial_close_tint:
            original_tint = eval_json("JSON.stringify((()=>{"
                "const m=(imports.ui?.extension?.getExtension?.('modern-overview@mykesarria')?.imports||imports.extensions['modern-overview@mykesarria']).constants.MOTION;"
                "const before={delay:m.overviewWindowBackdropExitDelay,"
                "mode:m.overviewWindowExitBackdropMode};"
                "m.overviewWindowBackdropExitDelay=0;"
                "m.overviewWindowExitBackdropMode=imports.gi.Clutter.AnimationMode.EASE_IN_QUINT;"
                "return before})())")
        try:
            if args.profile_clone_work:
                start_work_profile()
                work_profile_started = True
            if args.trial_clone_sine:
                start_clone_sine_trial()
                clone_sine_started = True
            started = eval_json(benchmark_script(identifier, args.clone_motion, args.motion_cycles))
            result = wait_for_benchmark(identifier, started["expectedMs"])
        finally:
            eval_json("JSON.stringify((()=>{const b=global.__cmoNativeBenchmark;"
                      f"if(b&&b.id==={json.dumps(identifier)}&&b.cancel)b.cancel();"
                      "return {cleaned:true}})())")
            try:
                if clone_sine_started:
                    clone_sine_trial = stop_clone_sine_trial()
            finally:
                try:
                    if work_profile_started:
                        work_profile = stop_work_profile()
                finally:
                    if original_tint is not None:
                        eval_json("JSON.stringify((()=>{"
                            "const m=(imports.ui?.extension?.getExtension?.('modern-overview@mykesarria')?.imports||imports.extensions['modern-overview@mykesarria']).constants.MOTION;"
                            f"m.overviewWindowBackdropExitDelay={json.dumps(original_tint['delay'])};"
                            f"m.overviewWindowExitBackdropMode={json.dumps(original_tint['mode'])};"
                            "return {restored:true}})())")
        if result.get("id") != identifier or not result.get("done"):
            raise RuntimeError("Cinnamon did not finish the frame benchmark")
        boundaries = {}
        for mark in result["marks"]:
            boundaries.setdefault(mark["name"], {})[mark["kind"]] = mark["t_ms"]
        phases = [summarize_frames_only(name, pair["start"], pair["end"],
                                        result["frames"], args.refresh_hz)
                  for name, pair in boundaries.items() if "start" in pair and "end" in pair]
        report = {"timestamp_utc": datetime.now(timezone.utc).isoformat(),
                  "installed_version": installed_version, "source_version": source_version,
                  "refresh_hz": args.refresh_hz,
                  "method": "Clutter after-paint interval proxy; no /proc access",
                  "clone_motion": summarize_clone_motion(
                      result.get("motions", []), result["frames"], args.refresh_hz,
                      {name: pair["start"] for name, pair in boundaries.items() if "start" in pair}),
                  "clone_events": result.get("motions", []),
                  "trial_close_tint": args.trial_close_tint,
                  "trial_clone_sine": clone_sine_trial,
                  "work_profile": work_profile,
                  "limitations": ["after-paint intervals are not presentation timestamps or GPU time",
                                  "motion onset samples one changing clone transform, not screen pixels",
                                  "the full desktop workload and refresh policy affect intervals"],
                  "errors": result["errors"], "phases": phases,
                  "frames": result["frames"], "marks": result["marks"]}
        output = args.output or ROOT / "local" / "benchmarks" / "native" / (identifier + "-frames.json")
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(report, indent=2) + "\n")
        print(f"Report: {output}")
        print("Phase                    p50 ms  p95 ms  p99 ms  max ms  >1.2x  >2.2x")
        for phase in phases:
            print(f"{phase['name']:<24} {str(phase['paint_interval_p50_ms']):>6} "
                  f"{str(phase['paint_interval_p95_ms']):>7} "
                  f"{str(phase['paint_interval_p99_ms']):>7} "
                  f"{str(phase['paint_interval_max_ms']):>7} "
                  f"{phase['paint_intervals_over_budget']:>6} "
                  f"{phase['paint_intervals_over_2x_budget']:>6}")
        for motion in report['clone_motion']:
            print('CLONE', json.dumps(motion))
        if args.clone_motion and not report['clone_motion']:
            raise RuntimeError("No window clone motion captured; open a workspace with windows")
        if args.clone_motion and any('error' in motion for motion in report['clone_motion']):
            raise RuntimeError("Incomplete clone motion capture; inspect clone_events")
        if result["errors"]:
            raise RuntimeError("Benchmark actions failed: " + "; ".join(result["errors"]))
        return
    if args.clone_motion or args.trial_close_tint or args.profile_clone_work or args.trial_clone_sine:
        parser.error("motion trials and work profiling require --frames-only")
    pid = find_cinnamon()
    if args.search_memory_cycles:
        if not 4 <= args.search_memory_cycles <= 100:
            parser.error("--search-memory-cycles must be between 4 and 100")
        samples = [sample(pid)]
        started = eval_json(memory_script(identifier, args.search_memory_cycles,
                                          args.search_memory_query))
        interval = args.interval_ms / 1000
        result = wait_for_benchmark(identifier, started["expectedMs"],
                                    lambda: samples.append(sample(pid)), interval)
        if result.get("id") != identifier or not result.get("done"):
            raise RuntimeError("Cinnamon did not finish the memory benchmark")
        settled = []
        for mark in result["marks"]:
            if mark["kind"] not in ("initial_idle", "clear_end", "final_idle"):
                continue
            nearest = min(samples, key=lambda row: abs(row["t_ms"] - mark["t_ms"]))
            settled.append({**mark, "rss_kb": nearest["rss_kb"],
                            "pss_kb": nearest["pss_kb"],
                            "private_kb": nearest["private_kb"]})
        report = {"timestamp_utc": datetime.now(timezone.utc).isoformat(),
                  "pid": pid, "installed_version": installed_version,
                  "source_version": source_version, "cycles": args.search_memory_cycles,
                  "query_mode": args.search_memory_query,
                  "sample_interval_ms": args.interval_ms,
                  "method": "repeated search/clear; whole Cinnamon process /proc memory",
                  "limitations": ["PSS includes all Cinnamon work and can change with other processes",
                                  "retained allocator pages are not necessarily live JS objects"],
                  "errors": result["errors"], "settled": settled,
                  "marks": result["marks"], "samples": samples}
        output = args.output or ROOT / "local" / "benchmarks" / "native" / (identifier + "-memory.json")
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(report, indent=2) + "\n")
        print(f"Report: {output}")
        for item in settled:
            print(item["kind"], item["cycle"], "PSS", item["pss_kb"],
                  "private", item["private_kb"], "app rows", item["appRows"],
                  "sections", item["sections"], "buttons", item["buttons"])
        if result["errors"]:
            raise RuntimeError("Memory benchmark actions failed: " + "; ".join(result["errors"]))
        return
    if args.manual_dnd_seconds and args.idle_open_seconds:
        parser.error("choose only one manual capture mode")
    capture_seconds = args.manual_dnd_seconds or args.idle_open_seconds
    if capture_seconds:
        if not 5 <= capture_seconds <= 120:
            parser.error("capture duration must be between 5 and 120 seconds")
        if args.manual_dnd_seconds and not eval_json(
                "JSON.stringify((imports.ui?.extension?.getExtension?.('modern-overview@mykesarria')?.imports||imports.extensions['modern-overview@mykesarria']).constants.isDebugEnabled() === true)"):
            parser.error("Para medir arrastes, ative Enable debug logging nas configurações da extensão.")
        log_path = Path.home() / ".xsession-errors"
        log_file = log_path.open(errors="replace") if log_path.exists() else None
        if log_file:
            log_file.seek(0, 2)
        eval_json("JSON.stringify((()=>{imports.ui.main.overview.show();return {shown:true}})())")
        action = "Comece os arrastos" if args.manual_dnd_seconds else "Deixe-o sem interação"
        print(f"Overview aberto. {action} após 5 segundos; captura por "
              f"{capture_seconds} segundos.", flush=True)
        samples = []
        events = []
        start = time.monotonic_ns() / 1_000_000
        deadline = time.monotonic() + capture_seconds + 5
        interval = args.interval_ms / 1000
        next_sample = time.monotonic()
        while time.monotonic() < deadline:
            time.sleep(max(0, next_sample - time.monotonic()))
            samples.append(sample(pid))
            if log_file:
                for line in log_file.readlines():
                    kind = "begin" if "[CMO][DND] begin" in line else (
                        "end" if "[CMO][DND] end" in line else None)
                    if kind:
                        events.append({"kind": kind, "t_ms": samples[-1]["t_ms"]})
            next_sample += interval
        if log_file:
            log_file.close()
        end = samples[-1]["t_ms"]
        samples.append(sample(pid))
        window_name = "manual_drag_window" if args.manual_dnd_seconds else "idle_open_window"
        phases = [summarize_phase(window_name, start + 5000, end,
                                  samples, [], args.refresh_hz)]
        for index, event in enumerate(events):
            if event["kind"] != "begin":
                continue
            following = next((item for item in events[index + 1:]
                              if item["kind"] == "end"), None)
            if following:
                phases.append(summarize_phase(f"drag_{len(phases)}",
                                              event["t_ms"], following["t_ms"],
                                              samples, [], args.refresh_hz))
        report = {
            "timestamp_utc": datetime.now(timezone.utc).isoformat(),
            "pid": pid, "installed_version": installed_version,
            "source_version": source_version,
            "sample_interval_ms": args.interval_ms,
            "method": ("manual pointer drag" if args.manual_dnd_seconds else
                       "Overview open idle") + "; whole Cinnamon process /proc counters",
            "limitations": ["DND event times are log-observation times, not exact input times",
                            "CPU and memory include all Cinnamon work",
                            "No presentation/frame timing in manual drag mode"],
            "events": events, "phases": phases, "samples": samples,
        }
        suffix = "-drag.json" if args.manual_dnd_seconds else "-idle.json"
        output = args.output or ROOT / "local" / "benchmarks" / "native" / (identifier + suffix)
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(json.dumps(report, indent=2) + "\n")
        print(f"Captura concluída: {output}")
        for phase in phases:
            print(phase["name"], "CPU bracket", phase.get("cpu_ms"), "ms; PSS pico",
                  phase.get("pss_peak_kb"), "KiB; disco lido",
                  phase.get("disk_read_bytes"), "bytes")
        return
    samples = [sample(pid)]
    started = eval_json(benchmark_script(identifier))
    interval = args.interval_ms / 1000
    try:
        result = wait_for_benchmark(identifier, started["expectedMs"],
                                    lambda: samples.append(sample(pid)), interval)
    finally:
        eval_json("JSON.stringify((()=>{const b=global.__cmoNativeBenchmark;"
                  f"if(b&&b.id==={json.dumps(identifier)}&&b.cancel)b.cancel();"
                  "return {cleaned:true}})())")
    if result.get("id") != identifier or not result.get("done"):
        raise RuntimeError("Cinnamon did not finish the scheduled benchmark")
    marks = result["marks"]
    boundaries = {}
    for mark in marks:
        boundaries.setdefault(mark["name"], {})[mark["kind"]] = mark["t_ms"]
    phases = [summarize_phase(name, pair["start"], pair["end"],
                              samples, result["frames"], args.refresh_hz)
              for name, pair in boundaries.items() if "start" in pair and "end" in pair]
    report = {
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "pid": pid,
        "installed_version": installed_version,
        "source_version": source_version,
        "sample_interval_ms": args.interval_ms,
        "refresh_hz": args.refresh_hz,
        "method": "whole Cinnamon process /proc counters; Clutter after-paint interval proxy",
        "limitations": ["CPU and memory include Cinnamon and all enabled applets/extensions",
                        "after-paint intervals are not presentation timestamps or GPU time",
                        "disk read_bytes/write_bytes omit page-cache reads/writes",
                        "automated workload does not synthesize pointer drag"],
        "errors": result["errors"],
        "phases": phases,
        "samples": samples,
        "frames": result["frames"],
        "marks": marks,
    }
    output = args.output or ROOT / "local" / "benchmarks" / "native" / (identifier + ".json")
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=2) + "\n")
    print(f"Report: {output}")
    print(f"Cinnamon PID {pid}; installed {installed_version}; source {source_version}")
    print("CPU/I/O are whole-process bracket totals, including reported boundary shoulders; see counter_bounds.")
    print("Phase                    CPU ms  bracket %  PSS delta KiB  PSS peak KiB  disk R/W KiB  paint p95 ms")
    for phase in phases:
        if "error" in phase:
            print(f"{phase['name']:<24} {phase['error']}")
            continue
        print(f"{phase['name']:<24} {phase['cpu_ms']:>6.0f} {phase['cpu_percent_one_core']:>9.1f} "
              f"{phase['pss_end_kb']-phase['pss_start_kb']:>14} {phase['pss_peak_kb']:>13} "
              f"{phase['disk_read_bytes']/1024:>5.0f}/{phase['disk_write_bytes']/1024:<5.0f} "
              f"{str(phase['paint_interval_p95_ms']):>12}")
    if result["errors"]:
        raise RuntimeError("Benchmark actions failed: " + "; ".join(result["errors"]))


if __name__ == "__main__":
    main()
