#!/usr/bin/env python3
"""Check native measurement accounting without starting Cinnamon or accessing D-Bus."""
import importlib.util
import json
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('native_benchmark', ROOT / 'scripts/benchmark-native.py')
b = importlib.util.module_from_spec(spec)
spec.loader.exec_module(b)


def sample(t, cpu=0, io=0, started=None):
    return dict(t_ms=t, t_start_ms=t if started is None else started,
                cpu_user_s=cpu, cpu_system_s=0, read_bytes=io, write_bytes=io,
                rchar=io, wchar=io, minor_faults=io, major_faults=io,
                rss_kb=100, pss_kb=80, private_kb=60)


class MeasurementTests(unittest.TestCase):
    def test_wait_uses_actual_completion_and_keeps_sampling(self):
        clock = [0]
        samples = []
        checks = iter([{'id': 'wait', 'done': False}, {'id': 'wait', 'done': True}, {'capture': 'complete'}])
        with patch.object(b.time, 'monotonic', side_effect=lambda: clock[0]), \
             patch.object(b.time, 'sleep', side_effect=lambda delay: clock.__setitem__(0, clock[0] + delay)), \
             patch.object(b, 'eval_json', side_effect=lambda _: next(checks)):
            result = b.wait_for_benchmark('wait', 1000, lambda: samples.append(clock[0]), .1)
        self.assertEqual(result, {'capture': 'complete'})
        self.assertGreater(clock[0], 1.25)
        self.assertGreaterEqual(len(samples), 13)

    def test_wait_rejects_lost_ownership_and_is_bounded(self):
        for state in (None, {'id': 'other'}, {'id': 'wait', 'cancelled': True},
                      {'id': 'wait', 'done': False}):
            clock = [0]
            with self.subTest(state=state), \
                 patch.object(b.time, 'monotonic', side_effect=lambda: clock[0]), \
                 patch.object(b.time, 'sleep', side_effect=lambda delay: clock.__setitem__(0, clock[0] + delay)), \
                 patch.object(b, 'eval_json', return_value=state):
                with self.assertRaises(RuntimeError):
                    b.wait_for_benchmark('wait', 1000)
                self.assertLessEqual(clock[0], 31.25)

    def test_variant_string_quoting_accepts_both_gdbus_forms(self):
        for value in ('plain "double" quotes', "many 'single' quotes", 'line\nbreak'):
            for quote in ("'", '"'):
                escaped = value.replace('\\', '\\\\').replace(quote, '\\' + quote).replace('\n', '\\n')
                result = subprocess.CompletedProcess([], 0, '(true, ' + quote + escaped + quote + ')\n')
                with self.subTest(value=value, quote=quote), patch.object(b.subprocess, 'run', return_value=result):
                    self.assertEqual(b.run_eval('test'), value)
        with patch.object(b.subprocess, 'run', return_value=subprocess.CompletedProcess([], 0, '(false, "failure")\n')):
            with self.assertRaisesRegex(RuntimeError, 'Cinnamon Eval failed: failure'):
                b.run_eval('test')

    def summarize(self, samples, frames=()):
        return b.summarize_phase('open', 0, 100, samples, frames, 60)

    def test_preparation_before_first_internal_sample_is_not_lost(self):
        row = self.summarize([sample(-1), sample(10, .02, 20000),
                              sample(60, .02, 20000), sample(110, .02, 20000)])
        self.assertEqual(row['cpu_ms'], 20)
        self.assertEqual(row['disk_read_bytes'], 20000)
        self.assertEqual(row['counter_bounds']['cpu_ms'], {'lower': 0, 'upper': 20})
        self.assertEqual(row['counter_bounds']['disk_read_bytes'], {'lower': 0, 'upper': 20000})
        self.assertEqual(row['counter_window']['before_phase_ms'], 1)
        self.assertEqual(row['counter_window']['after_phase_ms'], 10)
        self.assertAlmostEqual(row['cpu_percent_one_core'], 20 / 111 * 100, places=2)
        self.assertIn('not exact phase attribution', row['counter_scope'])

    def test_counter_bounds_include_shoulders_without_assigning_them_to_phase(self):
        row = self.summarize([sample(-10), sample(10, .03, 30),
                              sample(90, .05, 50), sample(110, .09, 90)])
        self.assertEqual(row['counter_bounds']['cpu_ms'], {'lower': 20, 'upper': 90})
        for key in ('disk_read_bytes', 'disk_write_bytes', 'logical_read_bytes',
                    'logical_write_bytes', 'minor_faults', 'major_faults'):
            self.assertEqual(row['counter_bounds'][key], {'lower': 20, 'upper': 90})
        self.assertEqual(row['counter_window']['duration_ms'], 120)

    def test_proc_read_spanning_boundary_is_neither_inner_nor_outer_snapshot(self):
        row = self.summarize([sample(-1, started=-3), sample(4, .01, 10, started=-1),
                              sample(20, .03, 30, started=18), sample(80, .05, 50, started=78),
                              sample(104, .07, 70, started=99), sample(120, .09, 90, started=118)])
        self.assertEqual(row['sample_count'], 2)
        self.assertEqual(row['counter_bounds']['cpu_ms'], {'lower': 20, 'upper': 90})
        self.assertEqual(row['counter_window']['start_ms'], -3)
        self.assertEqual(row['counter_window']['end_ms'], 120)

    def test_missing_outer_sample_rejects_partial_resource_capture(self):
        for samples in ([sample(10), sample(60), sample(110)],
                        [sample(-1), sample(10), sample(60)]):
            with self.subTest(samples=samples):
                self.assertIn('bracket', self.summarize(samples)['error'])

    def test_exact_boundary_snapshots_need_no_shoulders(self):
        row = self.summarize([sample(0), sample(100, .02, 20)])
        self.assertEqual(row['counter_bounds']['cpu_ms'], {'lower': 20, 'upper': 20})
        self.assertEqual(row['counter_window']['before_phase_ms'], 0)
        self.assertEqual(row['counter_window']['after_phase_ms'], 0)

    def test_preceding_idle_is_excluded_and_in_phase_stall_retained(self):
        frames = [dict(t_ms=15, dt_ms=1015), dict(t_ms=31, dt_ms=16),
                  dict(t_ms=95, dt_ms=64), dict(t_ms=101, dt_ms=6)]
        frame_row = b.summarize_frames_only('open', 0, 100, frames, 60)
        process_row = self.summarize([sample(0), sample(100)], frames)
        for row in (frame_row, process_row):
            self.assertEqual(row['paint_intervals'], 2)
            self.assertEqual(row['paint_interval_max_ms'], 64)
            self.assertEqual(row['paint_intervals_over_2x_budget'], 1)

    def test_clone_callbacks_and_benchmark_ownership(self):
        check = r'''
const assert=require('assert/strict'),vm=require('vm');
let next=0;const handlers=new Map(),timers=new Map(),seen=[];
class Actor {ease(params){seen.push(params);}}
const originalEase=Actor.prototype.ease;
const global={stage:{connect:(name,cb)=>{handlers.set(++next,cb);return next},
  disconnect:id=>handlers.delete(id)}};
const imports={gi:{GLib:{get_monotonic_time:()=>1000},Clutter:{Actor}},
  mainloop:{timeout_add:(ms,cb)=>{timers.set(++next,cb);return next},
    source_remove:id=>timers.delete(id)},ui:{main:{}}};
const context=vm.createContext({global,imports});
vm.runInContext(SCRIPT,context);
const owner=global.__cmoNativeBenchmark;owner.phase='first_open';
const actor=new Actor();actor._delegate={metaWindow:{get_stable_sequence:()=>1}};
actor.ease({scale_x:.5,duration:300});
assert.equal(Object.hasOwn(seen[0],'onUpdate'),false);
let updates=0,stops=0;const onUpdate=()=>updates++,onStopped=()=>stops++;
actor.ease({scale_x:.5,duration:300,onUpdate,onStopped});
assert.equal(seen[1].onUpdate,onUpdate);seen[1].onUpdate();seen[1].onStopped(true);
assert.equal(updates,1);assert.equal(stops,1);
assert.throws(()=>vm.runInContext(SCRIPT,context),/already active/);
assert.throws(()=>vm.runInContext(MEMORY,context),/already active/);
assert.equal(global.__cmoNativeBenchmark,owner);
assert.equal(handlers.size,1);assert.equal(timers.size,1);
owner.cancel();assert.equal(handlers.size,0);assert.equal(timers.size,0);
assert.equal(Actor.prototype.ease,originalEase);
vm.runInContext(SCRIPT,context);global.__cmoNativeBenchmark.cancel();
assert.equal(handlers.size,0);assert.equal(timers.size,0);
global.__cmoNativeBenchmark={done:false};
assert.throws(()=>vm.runInContext(SCRIPT,context),/already active/);
assert.throws(()=>vm.runInContext(MEMORY,context),/already active/);
'''.replace('SCRIPT', json.dumps(b.benchmark_script('measurement-test', True))).replace(
            'MEMORY', json.dumps(b.memory_script('memory-test', 4, 'files')))
        subprocess.run(['node', '--max-old-space-size=256'], input=check, text=True, check=True)


if __name__ == '__main__':
    unittest.main()
