#!/usr/bin/env node
'use strict';
// Deterministic main-thread work proxy for the first filesystem-backed search.
// The synthetic clock is deliberately advanced by FileInfo metadata reads so
// revisions can be compared reproducibly. This is NOT native wall time/FPS.
const assert = require('assert/strict');
const { openCatalog } = require('./performance-fixture');

const root = process.argv[2];
const r = openCatalog(600, root);
const panel = r.overview.searchResultsPanel;
r.overview._focusSearchEntry();
r.overview.searchEntry.set_text('report');
r.advance(170);
panel._cancelFileSearch();

let cpuUs = 0;
let nameReads = 0;
const baseClock = r.imports.gi.GLib.get_monotonic_time;
r.imports.gi.GLib.get_monotonic_time = () => baseClock() + cpuUs;

const infos = Array.from({ length: 24 }, (_, index) => ({
    get_name() {
        nameReads++;
        cpuUs += 800;
        return `report-${index}.txt`;
    },
    get_is_hidden: () => false,
    get_file_type: () => 0,
    get_display_name: () => `report-${index}.txt`,
    get_attribute_uint64: () => 1,
    get_icon: () => null
}));

class BenchmarkEnumerator {
    constructor() { this.batch = 0; }
    has_pending() { return false; }
    next_files_async(_count, _priority, _cancellable, callback) {
        r.io.push(() => callback(this, {}));
    }
    next_files_finish() { return this.batch++ === 0 ? infos : []; }
    close_async(_priority, _cancellable, callback) {
        r.io.push(() => callback?.(this, {}));
    }
    close_finish() { return true; }
}
class BenchmarkFile {
    constructor(filePath) { this.path = filePath; }
    get_path() { return this.path; }
    get_uri() { return 'file://' + this.path; }
    get_child(name) { return new BenchmarkFile(this.path + '/' + name); }
    enumerate_children_async(_attributes, _flags, _priority, _cancellable, callback) {
        r.io.push(() => callback(this, {}));
    }
    enumerate_children_finish() { return new BenchmarkEnumerator(); }
}
r.imports.gi.Gio.File.new_for_path = value => new BenchmarkFile(value);

panel._fileSearchPending = true;
panel._startFileSearch('report', panel._fileSearchGeneration);
assert.equal(r.io.length, 1);
r.io.shift()(); // enumerate_children_async completion
assert.equal(r.io.length, 1);
r.io.shift()(); // first next_files_async completion + synchronous scoring slice

const result = {
    runtime: root || 'current dist',
    node: process.version,
    kind: 'synthetic first-filesystem-search main-thread work proxy; not wall time or FPS',
    batchReturned: infos.length,
    syntheticCostPerInfoUs: 800,
    initialCallbackInfosProcessed: nameReads,
    initialCallbackSyntheticCpuUs: cpuUs,
    yieldedToLowPriorityIdle: !!panel._fileProcessIdleId
};

panel.clear();
r.advance(0);
r.finish();
assert.equal(r.timers.size, 0);
assert.deepEqual(r.errors, []);
console.log(JSON.stringify(result, null, 2));
