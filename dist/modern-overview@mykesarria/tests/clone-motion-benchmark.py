#!/usr/bin/env python3
"""Check motion boundaries, callback preservation and temporary instrumentation cleanup."""
import importlib.util
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('native_benchmark', ROOT / 'scripts/benchmark-native.py')
b = importlib.util.module_from_spec(spec)
spec.loader.exec_module(b)
frames = [dict(t_ms=110, dt_ms=100), dict(t_ms=130, dt_ms=20),
          dict(t_ms=150, dt_ms=20), dict(t_ms=350, dt_ms=200),
          dict(t_ms=370, dt_ms=20)]
motion = dict(phase='first_open', requestedMs=100, stoppedMs=340, paintEndMs=350, finished=True)
s = b.summarize_clone_motion([motion], frames, 60)[0]
assert s['paint_intervals'] == 3 and s['paint_interval_max_ms'] == 200
assert s['first_paint_latency_ms'] == 10 and s['clone_duration_max_ms'] == 240
assert s['paint_cadence_hz'] == 12.5
assert 'error' in b.summarize_clone_motion([{**motion, 'finished': False}], frames, 60)[0]
observed = {**motion, 'windowId': 7, 'firstMotionPaintMs': 130}
s = b.summarize_clone_motion([observed], frames, 60, {'first_open': 80})[0]
assert s['activation_to_first_paint_ms'] == 30
assert s['activation_to_animation_request_ms'] == 20
assert s['activation_to_first_motion_paint_ms'] == 50
assert s['motion_sample_window_id'] == 7
assert s['moving_paints']['paint_intervals'] == 2
assert s['moving_paints']['paint_intervals_over_1_5x_budget'] == 1
assert 'moving_paints' not in b.summarize_clone_motion([motion], frames, 60)[0]

check = r'''
const assert=require('assert/strict'),vm=require('vm');
let now=0,nextId=1,completed=0,stopped=0;
const timers=new Map(),handlers=new Map();
const schedule=(ms,callback)=>{const id=nextId++;timers.set(id,{at:now+ms,callback});return id};
class Actor { ease(params){schedule(16,()=>{this.scale_x=params.scale_x;params.onUpdate?.()});schedule(params.duration,()=>{
  params.onStopped?.(true);params.onComplete?.();});} }
const original=Actor.prototype.ease;
const actor=new Actor();actor._delegate={metaWindow:{get_stable_sequence:()=>1}};
const animation=duration=>{
  actor.scale_x=1;
  actor.ease({scale_x:0.5,duration,onComplete:()=>completed++,onStopped:()=>stopped++});
};
const main={overview:{show:()=>animation(300),hide:()=>animation(260),showAppGrid:()=>{}}};
const global={stage:{connect(_name,callback){const id=nextId++;handlers.set(id,callback);return id},
  disconnect:id=>handlers.delete(id)},overlay_group:{get_children:()=>[
    {_delegate:{searchEntry:{set_text(){}},workspacesView:{}}} ]}};
const imports={gi:{GLib:{get_monotonic_time:()=>now*1000},Clutter:{Actor}},
  mainloop:{timeout_add:schedule,source_remove:id=>timers.delete(id)},ui:{main}};
const context=vm.createContext({imports,global});
vm.runInContext(SCRIPT,context);
const advance=end=>{while(timers.size){const [id,event]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
  if(event.at>end)break;timers.delete(id);now=event.at;event.callback();}now=end;};
for(let t=16;t<=25000;t+=16){advance(t);for(const callback of handlers.values())callback();}
const result=global.__cmoNativeBenchmark;
assert.equal(result.done,true);assert.equal(Actor.prototype.ease,original);
assert.equal(handlers.size,0);assert.equal(timers.size,0);
assert.equal(result.motions.length,12);assert.equal(completed,13);assert.equal(stopped,13);
for(const motion of result.motions){assert.equal(motion.finished,true);
  assert.equal(motion.firstUpdateMs,undefined);
  assert.ok(motion.firstMotionPaintMs>=motion.requestedMs+16);
  assert.ok(motion.firstMotionPaintMs<motion.stoppedMs);
  assert.ok(motion.paintEndMs>=motion.stoppedMs);}
vm.runInContext(SCRIPT,context);global.__cmoNativeBenchmark.cancel();
assert.equal(Actor.prototype.ease,original);assert.equal(handlers.size,0);
completed=stopped=0;
vm.runInContext(CYCLES,context);
const end=now+global.__cmoNativeBenchmark.expectedMs+32;
for(let t=now+16;t<=end;t+=16){advance(t);for(const callback of handlers.values())callback();}
const cycles=global.__cmoNativeBenchmark;
assert.equal(cycles.done,true);assert.equal(cycles.motions.length,82);
assert.equal(completed,82);assert.equal(stopped,82);
assert.equal(cycles.marks.some(mark=>mark.name==='apps_open'),false);
assert.equal(handlers.size,0);assert.equal(timers.size,0);
assert.equal(Actor.prototype.ease,original);
console.log('PASS clone motion instrumentation and cancellation');
'''.replace('SCRIPT', json.dumps(b.benchmark_script('motion-test', True))).replace(
    'CYCLES', json.dumps(b.benchmark_script('motion-cycles-test', True, 40)))
subprocess.run(['node', '--max-old-space-size=256'], input=check, text=True, check=True)
print('PASS clone frame boundaries retain stalls and exclude preceding idle')

# Inclusive parent times must not count instrumented children twice. The
# profiler also records thrown calls and preserves a later owner's wrapper.
scripts = []
original_eval_json = b.eval_json
b.eval_json = lambda script: scripts.append(script)
b.start_work_profile()
b.stop_work_profile()
b.eval_json = original_eval_json
profile_check = r'''
const assert=require('assert/strict'),vm=require('vm');
let now=0;
const constructor=()=>function(){};
const workspace={WindowClone:constructor(),WindowOverlay:constructor(),
  WorkspaceMonitor:constructor(),Workspace:constructor()};
const overview={Overview:constructor()};
const monitor=workspace.WorkspaceMonitor.prototype,parent=overview.Overview.prototype;
const child=function(fail){now+=3000;if(fail)throw Error('expected');};
const outer=function(fail){now+=2000;monitor.positionWindows(fail);now+=5000;return 42;};
monitor.positionWindows=child;parent._animateVisible=outer;
const ext={workspace,windowClone:{WindowClone:workspace.WindowClone},windowOverlay:{WindowOverlay:workspace.WindowOverlay},overview,workspacesView:{WorkspacesView:constructor()},
  appGrid:{AppGrid:constructor()},appCatalog:{},appIcons:{},searchResults:{SearchResults:constructor()},theme:{}};
const global={},context=vm.createContext({global,imports:{
  extensions:{'modern-overview@mykesarria':ext},gi:{GLib:{get_monotonic_time:()=>now}}}});
const started=JSON.parse(vm.runInContext(START,context));assert.equal(started.installed,2);
assert.equal(parent._animateVisible(),42);
assert.throws(()=>parent._animateVisible(true),/expected/);
assert.equal(global.__cmoWorkProfile.stack.length,0);
const replacement=()=>{};monitor.positionWindows=replacement;
const result=JSON.parse(vm.runInContext(STOP,context));
assert.equal(result.restored,1);assert.equal(parent._animateVisible,outer);
assert.equal(monitor.positionWindows,replacement);assert.equal(global.__cmoWorkProfile,undefined);
const parents=result.calls.filter(c=>c.name==='overview._animateVisible');
assert.equal(parents[0].duration_ms,10);assert.equal(parents[0].self_ms,7);
assert.equal(parents[1].duration_ms,5);assert.equal(parents[1].self_ms,2);
assert.equal(result.calls.length,4);
console.log('PASS nested work timing, exceptions and profiler ownership cleanup');
'''.replace('START', json.dumps(scripts[0])).replace('STOP', json.dumps(scripts[1]))
subprocess.run(['node', '--max-old-space-size=256'], input=profile_check, text=True, check=True)
