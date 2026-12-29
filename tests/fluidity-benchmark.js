#!/usr/bin/env node
'use strict';
// Deterministic work counters. These are not native latency, memory or FPS.
const assert = require('assert/strict');
const { openCatalog } = require('./performance-fixture');
const { openWindows } = require('./fluidity-fixture');
const root = process.argv[2];
function finish(r) {
    r.finish();
    assert.equal(r.timers.size, 0);
    assert.equal(r.modalCount, 0);
    assert.deepEqual(r.errors, []);
}
function measure(r, run) {
    const before = { ...r.stats }; run();
    return Object.fromEntries(Object.keys(before).map(key => [key, r.stats[key] - before[key]]));
}
const result = { runtime: root || 'current dist', node: process.version,
    kind: 'simulated work counters; no native frame-time, FPS or memory measurement' };
{
    const r = openCatalog(600, root);
    r.overview.showAppGrid(); r.advance(300);
    result.completeCloseReopen10 = measure(r, () => {
        for (let i = 0; i < 10; i++) {
            r.overview.hide(); r.advance(400);
            r.overview.showAppGrid();
            // Supply the same allocated viewport after each new ScrollView.
            // Native St does this during allocation; the VM has no layout pass.
            const grid = r.overview.appGrid;
            const adj = grid._scrollView.get_vscroll_bar().get_adjustment();
            adj.page_size = grid.actor.height; adj.emit('changed');
            r.advance(400);
        }
    });
    finish(r);
}
{
    const r = openWindows(12, 1, root);
    const ws = r.overview.workspacesView._workspaces[0], monitor = ws._monitors[0];
    let refreshes = 0, layouts = 0;
    ws.connect('focus-refresh-required', () => refreshes++);
    const layout = monitor.positionWindows.bind(monitor);
    monitor.positionWindows = flags => { layouts++; layout(flags); };
    const before = r.cloneBuilds;
    const work = measure(r, () => {
        for (const actor of r.windowActors)
            for (let i = 0; i < 8; i++) actor.emit('notify::size');
        r.advance(300);
    });
    result.resize12Windows8Notifications = { cloneBuilds: r.cloneBuilds - before, layouts, focusRefreshes: refreshes, ...work };
    refreshes = 0;
    monitor.positionWindows(2); r.advance(300);
    result.singleAnimatedLayout12Windows = { focusRefreshes: refreshes };
    const preferredMethods = ['get_preferred_width', 'get_preferred_height'];
    const originals = preferredMethods.map(name => r.Actor.prototype[name]);
    let preferredReads = 0, heightReads = 0;
    preferredMethods.forEach((name, index) => {
        r.Actor.prototype[name] = function(...args) {
            preferredReads++; return originals[index].apply(this, args);
        };
    });
    const heightOriginals = monitor._windows.map(clone => clone.overlay.chromeHeights);
    monitor._windows.forEach((clone, index) => {
        clone.overlay.chromeHeights = function(...args) {
            heightReads++; return heightOriginals[index].apply(this, args);
        };
    });
    try { monitor.positionWindows(3); } finally {
        preferredMethods.forEach((name, index) => { r.Actor.prototype[name] = originals[index]; });
        monitor._windows.forEach((clone, index) => { clone.overlay.chromeHeights = heightOriginals[index]; });
    }
    r.advance(300);
    result.layoutMeasurements12Windows = { preferredReads, heightReads,
        targets: monitor._windows.map(clone => [clone.actor.x, clone.actor.y, clone.actor.scale_x]) };
    let calls = 0; const get = r.shell.get_window_actors;
    r.shell.get_window_actors = () => { calls++; return get(); };
    for (let i = 0; i < 30; i++) r.shell.display.emit('restacked');
    r.advance(0);
    result.restack30Notifications = { windowListReads: calls };
    finish(r);
}
{
    const r = openWindows(16, 8, root), view = r.overview.workspacesView;
    r.workspaceSet[1].activate();
    result.adjacentWorkspaceSwitch8Pages = {
        workspaceActorsVisibleDuringTransition: view._workspaces.filter(ws => ws.actor.visible).length
    };
    r.advance(300); finish(r);
}
{
    const r = openWindows(12, 4, root), overview = r.overview;
    let layouts = 0;
    for (const workspace of overview.workspacesView._workspaces) {
        for (const monitor of workspace._monitors) {
            const original = monitor.positionWindows.bind(monitor);
            monitor.positionWindows = flags => { layouts++; return original(flags); };
        }
    }
    overview._queueLayout(); r.advance(0);
    result.unchangedOverviewGeometry = { layouts };
    const overlay = overview.workspacesView.getActiveWorkspace()._monitors[0]._windows[0].overlay;
    overlay._onStyleChanged(); r.advance(0);
    let requests = 0;
    const parent = overlay._parentActor, original = parent.queue_relayout.bind(parent);
    parent.queue_relayout = () => { requests++; original(); };
    overlay._onStyleChanged(); overlay._onStyleChanged();
    result.unchangedCaptionGeometry = { relayoutRequests: requests };
    finish(r);
}
console.log(JSON.stringify(result, null, 2));
