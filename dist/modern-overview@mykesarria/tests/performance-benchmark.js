#!/usr/bin/env node
'use strict';
// Allocation/work counters in the Node VM are reproducible proxies, NOT FPS
// or compositor frame times. Both revisions use the same instrumented harness.
const { openCatalog } = require('./performance-fixture');
const A = require('./access');
const assert = require('assert/strict');
const root = process.argv[2];
const r = openCatalog(600, root);
const snapshot = () => ({ ...r.stats });
const measure = action => {
    const before = snapshot();
    action();
    return Object.fromEntries(Object.keys(before).map(key => [key, r.stats[key] - before[key]]));
};
const gridFirstFrame = measure(() => { r.overview.showAppGrid(); });
const gridFirstSettle = measure(() => { r.advance(300); });
const gridFirstOpen = Object.fromEntries(Object.keys(gridFirstFrame)
    .map(key => [key, gridFirstFrame[key] + gridFirstSettle[key]]));
const gridRepeatedSwitch = measure(() => {
    for (let i = 0; i < 10; i++) {
        r.overview.showWorkspaces(); r.advance(300);
        r.overview.showAppGrid(); r.advance(300);
    }
});
const typing = measure(() => {
    for (const query of ['f', 'fi', 'fir', 'fire', 'firef', 'firefo', 'firefox']) {
        r.overview.searchEntry.set_text(query); r.advance(110);
        assert.equal(r.overview.searchResultsPanel._lastQuery, query);
    }
});
r.overview.searchEntry.set_text(''); r.advance(0);
const burst = measure(() => {
    for (const query of ['f', 'fi', 'fir', 'fire', 'firef', 'firefo', 'firefox'])
        r.overview.searchEntry.set_text(query);
    r.advance(110);
    assert.equal(r.overview.searchResultsPanel._lastQuery, 'firefox');
    assert.ok(r.overview.searchResultsPanel._appRows.size > 0);
});
const viewport = { width: r.overview.appGrid.actor.width, height: r.overview.appGrid.actor.height };
const normalize = A.symbol(r, '_normalizeSearchPhrase');
let metadataNormalizations600 = 0;
A.owner(r, '_normalizeSearchPhrase')._normalizeSearchPhrase = value => { metadataNormalizations600++; return normalize(value); };
try {
    for (let i = 0; i < 600; i++)
        A.symbol(r, '_buildAppSearchMetadata')('Application ' + i, 'Search tools', 'edit;code', i + '.desktop');
} finally { A.owner(r, '_normalizeSearchPhrase')._normalizeSearchPhrase = normalize; }
r.finish();
if (r.errors.length || r.timers.size) throw Error('Benchmark leaked work: ' + r.errors);

function stationaryButtonReads(count) {
    const fixture = openCatalog(count, root);
    let reads = 0;
    try {
        fixture.overview.showAppGrid(); fixture.advance(300);
        const grid = fixture.overview.appGrid;
        fixture.stage.set_key_focus(null);
        grid._viewportAdjustment.value = (grid._gridRows.length - 4) * (grid._rowHeight + grid._rowGap);
        grid._updateVisibleRows(); fixture.advance(0);
        assert.ok(Math.min(...grid._populatedRowIndexes) > 0, 'stationary measurements must exclude the first row');
        grid._buttons = new Proxy(grid._buttons, {get(target, key, receiver) {
            if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
            return Reflect.get(target, key, receiver);
        }});
        for (let i = 0; i < 4; i++) grid._updateVisibleRows();
    } finally { fixture.finish(); }
    if (fixture.errors.length || fixture.timers.size) throw Error('Grid benchmark leaked work: ' + fixture.errors);
    return reads;
}

const gridStationaryButtonReads600 = stationaryButtonReads(600);
const gridStationaryButtonReads1200 = stationaryButtonReads(1200);
const recent = require('./runtime-harness').createRuntime({root});
let recentNonmatchModifiedReads1000 = 0, recentDone = false;
recent.imports.gi.Cinnamon.DocSystem.get_default = () => ({get_all: () =>
    Array.from({length: 1000}, (_, index) => ({
        get_uri: () => 'file:///test-home/unrelated-' + index,
        get_display_name: () => 'unrelated-' + index,
        get_modified() { recentNonmatchModifiedReads1000++; return 1; }
    }))});
const panel = new (A.symbol(recent, 'SearchResults'))([]);
const token = panel._fileSearchCancellable = new recent.imports.gi.Gio.Cancellable();
panel._scanRecentFiles(A.symbol(recent, 'prepareFileSearchQuery')('needle'),
    panel._fileSearchGeneration, token, () => false,
    () => { throw Error('Unmatched file became a candidate'); }, () => { recentDone = true; });
recent.advance(2000);
assert.ok(recentDone);
panel.destroy(); recent.advance(1000);
assert.equal(recent.timers.size, 0); assert.deepEqual(recent.errors, []);
console.log(JSON.stringify({ runtime: root || 'current dist', applications: 600,
    node: process.version,
    viewport,
    kind: 'simulated allocation/work counters; not frame-rate measurements',
    gridFirstFrame, gridFirstSettle, gridFirstOpen,
    gridRepeatedSwitch, typing, burst,
    metadataNormalizations600, gridStationaryButtonReads600, gridStationaryButtonReads1200,
    recentNonmatchModifiedReads1000 }, null, 2));
