#!/usr/bin/env node
'use strict';
// Pre-built Windows scene ("spare"): built hidden while closed, adopted by the
// next opening only while it still matches the desktop, never alive while open.
const assert = require('assert/strict');
const A = require('./access');
const { configureWindows } = require('./fluidity-fixture');
const { createRuntime } = require('./runtime-harness');
let passed = 0, failed = 0;
function test(name, callback) {
    try { callback(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}
const STARTUP = 4000, REBUILD = 1500;
const pose = clone => [clone.actor.x, clone.actor.y, clone.actor.translation_x || 0,
    clone.actor.translation_y || 0, clone.actor.scale_x ?? 1, clone.actor.scale_y ?? 1];
function start(count = 4, workspaces = 1) {
    const r = createRuntime();
    configureWindows(r, count, workspaces);
    r.modules.extension.enable();
    const o = A.overview(r);
    return { r, o };
}
function finish(r) {
    r.modules.extension.disable();
    r.advance(1000);
    assert.equal(r.timers.size, 0, 'pending callbacks after disable');
    assert.equal(r.modalCount, 0);
    assert.equal(r.shell.display._handlers.size, 0);
    assert.deepEqual(r.errors, []);
}

test('the spare is built hidden after startup and adopted without rebuilding clones', () => {
    const { r, o } = start(4);
    assert.equal(A.scene(o).view, null, 'nothing is built during enable');
    r.advance(STARTUP + 50);
    const spare = A.scene(o).view;
    assert.ok(spare, 'spare built at idle');
    assert.equal(spare.actor.visible, false);
    assert.equal(o._group.visible, false, 'closed Overview paints nothing');
    const builds = r.cloneBuilds;
    assert.equal(builds, 4);

    o.show();
    assert.equal(o.workspacesView, spare, 'opening adopts the spare');
    assert.equal(A.scene(o).view, null);
    assert.equal(r.cloneBuilds, builds, 'no clone rebuilt on the opening path');
    r.advance(600);
    assert.equal(o.workspacesView.getActiveWorkspace()._monitors[0]._windows.length, 4);
    o.hide(); r.advance(600);
    finish(r);
});

test('the spare measures one window caption per idle, and an opening halfway through still completes', () => {
    for (const interrupt of [false, true]) {
        const { r, o } = start(4);
        const proto = A.owner(r, 'WindowOverlay').WindowOverlay.prototype;
        const native = proto.chromeHeights;
        const seen = [];
        let stepSeen = 0, widest = 0;
        const view = A.owner(r, 'WorkspacesView').WorkspacesView.prototype, step = view.warmStep;
        proto.chromeHeights = function () { seen.push(this); stepSeen++; return native.call(this); };
        view.warmStep = function () {
            if (interrupt && seen.length === 2) { view.warmStep = step; o.show(); return true; }
            stepSeen = 0; const more = step.call(this); widest = Math.max(widest, stepSeen); return more;
        };
        r.advance(STARTUP + 50);
        if (interrupt) {
            assert.equal(o.visible, true);
            r.advance(600);
            assert.equal(o.workspacesView.getActiveWorkspace()._monitors[0]._windows.length, 4);
            o.hide(); r.advance(600);
        } else {
            assert.equal(new Set(seen).size, 4, 'every window was prepared');
            assert.equal(widest, 1, 'one window per idle step');
            assert.ok(o.appGrid, 'the launcher is prepared afterwards');
        }
        proto.chromeHeights = native; view.warmStep = step;
        finish(r);
    }
});

test('a window-manager event that changed nothing does not cost the opening its spare', () => {
    const { r, o } = start(3);
    r.advance(STARTUP + 50);
    const spare = A.scene(o).view;
    assert.ok(spare);
    // The rebuild it schedules is still pending when the user opens.
    r.shell.window_manager.emit('size-change');
    const builds = r.cloneBuilds;
    o.show();
    assert.equal(o.workspacesView, spare, 'a matching spare is adopted even with a rebuild pending');
    assert.equal(r.cloneBuilds, builds);
    o.hide(); r.advance(600);
    finish(r);
});

test('a window-manager event that changed the scene builds a fresh one', () => {
    const { r, o } = start(3);
    r.advance(STARTUP + 50);
    const spare = A.scene(o).view;
    assert.ok(spare);
    r.windowActors[1].meta_window.get_frame_rect = () => ({ x: 0, y: 0, width: 900, height: 700 });
    r.shell.window_manager.emit('size-change');
    const builds = r.cloneBuilds;
    o.show();
    assert.notEqual(o.workspacesView, spare, 'a stale spare is not adopted');
    assert.equal(r.cloneBuilds, builds + 3);
    assert.equal(A.scene(o).view, null);
    o.hide(); r.advance(600);
    finish(r);
});

test('a workspace switch while closed builds no clone in the stale spare', () => {
    const { r, o } = start(4, 2);
    r.advance(STARTUP + 50);
    const spare = A.scene(o).view;
    assert.ok(spare);
    const deferred = spare._workspaces.map(workspace => workspace.isDeferred());
    const builds = r.cloneBuilds;
    r.shell.workspace_manager.get_workspace_by_index(1).activate(0);
    assert.equal(r.cloneBuilds, builds, 'the switch itself builds nothing');
    assert.deepEqual(spare._workspaces.map(workspace => workspace.isDeferred()), deferred);
    r.advance(REBUILD + 50);
    assert.notEqual(A.scene(o).view, spare, 'the stale spare is rebuilt at idle');
    o.show(); r.advance(600);
    assert.equal(o.workspacesView.getActiveWorkspace(), o.workspacesView._workspaces[1]);
    assert.ok(o.workspacesView.getActiveWorkspace()._monitors[0]._windows.length > 0, 'the opening shows the new workspace');
    o.hide(); r.advance(600);
    finish(r);
});

test('focusing another window keeps the spare and lays it out in the current stacking order', () => {
    const order = view => Array.from(view.getActiveWorkspace()._monitors[0]._windows, clone => clone.metaWindow.get_stable_sequence());
    const { r, o } = start(3);
    r.advance(STARTUP + 50);
    const spare = A.scene(o).view;
    r.windowActors.reverse(); // window 0 raised to the top
    const builds = r.cloneBuilds;
    o.show();
    assert.equal(o.workspacesView, spare, 'a restack alone keeps the spare');
    assert.equal(r.cloneBuilds, builds);
    assert.deepEqual(order(o.workspacesView), [0, 1, 2], 'slot order matches what a fresh view would build');
    o.hide(); r.advance(600);

    // The same order a fresh build produces.
    const fresh = start(3);
    fresh.r.windowActors.reverse();
    fresh.o.show();
    assert.deepEqual(order(fresh.o.workspacesView), [0, 1, 2]);
    fresh.o.hide(); fresh.r.advance(600);
    finish(fresh.r);
    finish(r);
});

test('a transient event that leaves the scene unchanged keeps the spare without rebuilding', () => {
    const { r, o } = start(3);
    r.advance(STARTUP + 50);
    const spare = A.scene(o).view;
    assert.ok(spare);
    const builds = r.cloneBuilds;
    // Tooltips and menus emit map/destroy without changing the scene.
    r.shell.window_manager.emit('map');
    r.shell.window_manager.emit('destroy');
    r.advance(REBUILD + 50);
    assert.equal(A.scene(o).view, spare, 'unchanged spare is kept');
    assert.equal(r.cloneBuilds, builds, 'no background rebuild for an unchanged scene');
    o.show();
    assert.equal(o.workspacesView, spare, 'the revalidated spare is adopted');
    o.hide(); r.advance(600);
    finish(r);
});

test('a quiet rebuild still replaces a spare whose scene changed', () => {
    const { r, o } = start(2);
    r.advance(STARTUP + 50);
    const spare = A.scene(o).view;
    r.windowActors[0].meta_window.get_frame_rect = () => ({ x: 40, y: 30, width: 600, height: 400 });
    r.shell.window_manager.emit('size-change');
    r.advance(REBUILD + 50);
    assert.ok(A.scene(o).view);
    assert.notEqual(A.scene(o).view, spare, 'changed scene is rebuilt');
    finish(r);
});

test('a geometry change without any signal is caught by the scene signature', () => {
    const { r, o } = start(2);
    r.advance(STARTUP + 50);
    const spare = A.scene(o).view;
    assert.ok(spare);
    r.windowActors[0].meta_window.get_frame_rect = () => ({ x: 40, y: 30, width: 600, height: 400 });
    o.show();
    assert.notEqual(o.workspacesView, spare);
    o.hide(); r.advance(600);
    finish(r);
});

test('closing retires the used scene, then a new spare is rebuilt after the debounce', () => {
    const { r, o } = start(3);
    r.advance(STARTUP + 50);
    o.show(); r.advance(600);
    o.hide(); r.advance(600);
    assert.equal(o.workspacesView, null, 'idle teardown retired the used scene');
    assert.equal(A.scene(o).view, null);
    r.advance(REBUILD + 50);
    assert.ok(A.scene(o).view, 'spare rebuilt while closed');
    finish(r);
});

test('an Apps opening leaves the spare waiting, and the first switch to Windows adopts it', () => {
    const { r, o } = start(4);
    r.advance(STARTUP + 50);
    const spare = A.scene(o).view, builds = r.cloneBuilds;
    const desktop = [...spare.getActiveWorkspace()._monitors[0]._windows].map(pose);
    o.showAppGrid(); r.advance(600);
    assert.equal(A.scene(o).view, spare, 'opening Applications does not throw the prepared scene away');
    assert.deepEqual([...spare.getActiveWorkspace()._monitors[0]._windows].map(pose), desktop, 'hidden previews never zoom');
    assert.equal(o.workspacesView, null);
    o.showWorkspaces();
    assert.equal(o.workspacesView, spare);
    assert.equal(r.cloneBuilds, builds, 'the switch builds no preview');
    assert.equal(spare.dormant, false);
    r.advance(600);
    assert.ok([...spare.getActiveWorkspace()._monitors[0]._windows].every(clone => clone.actor.scale_x === clone._slotScale),
        'previews are in their slots');
    o.hide(); r.advance(600);
    // Only Applications was used: nothing to build again afterwards.
    r.advance(REBUILD + 1000);
    const kept = A.scene(o).view, after = r.cloneBuilds;
    o.showAppGrid(); r.advance(600); o.hide(); r.advance(600 + REBUILD + 1000);
    assert.equal(A.scene(o).view, kept);
    assert.equal(r.cloneBuilds, after);
    finish(r);
});

test('many windows are captured a few per idle, and an opening halfway through completes the scene', () => {
    for (const interrupt of [false, true]) {
        const { r, o } = start(40);
        const { GLib } = r.imports.gi, clock = GLib.get_monotonic_time;
        let extra = 0, current = 0, widest = 0, seen = 0;
        GLib.get_monotonic_time = () => clock() + extra;
        const make = r.imports.misc.windowUtils.createWindowClone;
        r.imports.misc.windowUtils.createWindowClone = (...args) => { extra += 2400; current++; seen++; return make(...args); };
        const idle = r.imports.mainloop.idle_add;
        r.imports.mainloop.idle_add = (callback, priority) => idle(() => {
            current = 0; const more = callback(); widest = Math.max(widest, current); return more;
        }, priority);
        if (interrupt) {
            const owner = A.owner(r, 'WorkspacesView').WorkspacesView.prototype, step = owner.buildStep;
            owner.buildStep = function (...args) {
                const more = step.apply(this, args);
                if (seen >= 10 && !o.visible) { owner.buildStep = step; o.show(); return false; }
                return more;
            };
        }
        r.advance(STARTUP + 3000);
        if (interrupt) {
            r.advance(1500);
            const windows = o.workspacesView.getActiveWorkspace()._monitors[0]._windows;
            assert.equal(windows.length, 40);
            assert.equal(new Set([...windows].map(clone => clone.metaWindow)).size, 40, 'every window once');
            assert.equal(seen, 40, 'and captured once');
            o.hide(); r.advance(600);
        } else {
            assert.equal(seen, 40);
            assert.ok(widest <= 3, `one idle captured ${widest} windows of 2.4 ms`);
            const builds = r.cloneBuilds;
            o.show();
            assert.equal(r.cloneBuilds, builds, 'the finished scene is adopted');
            r.advance(1500); o.hide(); r.advance(600);
        }
        GLib.get_monotonic_time = clock;
        finish(r);
    }
});

test('a window closed while the scene is being prepared leaves nothing behind', () => {
    const { r, o } = start(12);
    const owner = A.owner(r, 'WorkspacesView').WorkspacesView.prototype, step = owner.buildStep;
    let closed = null;
    owner.buildStep = function (...args) {
        const more = step.apply(this, args);
        const monitor = this.getActiveWorkspace()._monitors[0];
        if (!closed && monitor._windows.length) {
            closed = monitor._windows[0].metaWindow;
            r.windowActors.splice(r.windowActors.findIndex(actor => actor.meta_window === closed), 1);
            closed.get_compositor_private = () => null;
            r.workspace.emit('window-removed', closed);
            assert.ok(![...monitor._windows].some(clone => clone.metaWindow === closed));
        }
        return more;
    };
    r.advance(STARTUP + REBUILD + 1500);
    owner.buildStep = step;
    o.show(); r.advance(900);
    const shown = [...o.workspacesView.getActiveWorkspace()._monitors[0]._windows].map(clone => clone.metaWindow);
    assert.equal(shown.length, 11);
    assert.ok(!shown.includes(closed));
    o.hide(); r.advance(600);
    finish(r);
});

test('a window destroyed while it waits to be captured is dropped without being touched', () => {
    // Without a closing animation Muffin destroys the actor before the
    // workspace reports the removal; Cinnamon logs every use of it as an error.
    const { r, o } = start(12);
    // Each capture costs 2.4 ms, so the scene takes several idles.
    const { GLib } = r.imports.gi, clock = GLib.get_monotonic_time, make = r.imports.misc.windowUtils.createWindowClone;
    let extra = 0;
    GLib.get_monotonic_time = () => clock() + extra;
    r.imports.misc.windowUtils.createWindowClone = (...args) => { extra += 2400; return make(...args); };
    const owner = A.owner(r, 'WorkspacesView').WorkspacesView.prototype, step = owner.buildStep;
    let closed = null, touched = 0;
    owner.buildStep = function (...args) {
        const more = step.apply(this, args);
        const monitor = this.getActiveWorkspace()._monitors[0];
        if (!closed && more && monitor._windows.length) {
            const captured = new Set([...monitor._windows].map(clone => clone.metaWindow));
            const actor = r.windowActors.find(candidate => !captured.has(candidate.meta_window));
            closed = actor.meta_window;
            r.windowActors.splice(r.windowActors.indexOf(actor), 1);
            actor.destroyed = true;
            actor.get_meta_window = () => { touched++; };
            closed.get_compositor_private = () => null;
            r.workspace.emit('window-removed', closed);
            // The rest of a closing application follows.
            const next = r.windowActors.find(candidate => !captured.has(candidate.meta_window));
            r.windowActors.splice(r.windowActors.indexOf(next), 1);
            next.meta_window.get_compositor_private = () => null;
            r.workspace.emit('window-removed', next.meta_window);
        }
        return more;
    };
    r.advance(STARTUP + REBUILD + 1500);
    owner.buildStep = step;
    assert.ok(closed, 'a window was closed while others waited');
    assert.equal(touched, 0, 'the destroyed actor was used');
    o.show(); r.advance(900);
    assert.equal(o.workspacesView.getActiveWorkspace()._monitors[0]._windows.length, 10);
    o.hide(); r.advance(600);
    GLib.get_monotonic_time = clock;
    finish(r);
});

test('events while open do not schedule builds, and rapid reopen cancels a pending build', () => {
    const { r, o } = start(2);
    r.advance(STARTUP + 50);
    o.show(); r.advance(600);
    r.shell.window_manager.emit('map');
    r.advance(REBUILD + 50);
    assert.equal(A.scene(o).view, null, 'no spare while Overview is open');
    o.hide(); r.advance(600);
    o.show();
    r.advance(REBUILD + 50);
    assert.equal(A.scene(o).view, null, 'reopen cancelled the pending rebuild');
    o.hide(); r.advance(600);
    finish(r);
});

// A spare zooms out from the live desktop frames. A dialog, a size change or
// a raised window while Overview is closed used to lay the hidden previews out
// in their slots; once the desktop looked the same again that spare was kept,
// and the next opening showed the windows already in place.

test('a dialog that opens and closes while Overview is closed leaves the spare on the desktop frames', () => {
    const { r, o } = start(3);
    r.advance(STARTUP + 50);
    const spare = A.scene(o).view;
    const clones = [...spare.getActiveWorkspace()._monitors[0]._windows];
    const before = clones.map(pose), builds = r.cloneBuilds;
    const actor = r.addWindow(0);
    r.workspace.emit('window-added', actor.meta_window);
    r.advance(50);
    r.windowActors.pop();
    actor.meta_window.get_workspace = () => ({ index: () => -1 });
    r.workspace.emit('window-removed', actor.meta_window);
    r.shell.window_manager.emit('destroy');
    r.advance(REBUILD + 50);
    assert.equal(A.scene(o).view, spare, 'the desktop is the same again, so the spare is kept');
    assert.equal(r.cloneBuilds, builds, 'a closed Overview previews no new window');
    assert.deepEqual(clones.map(pose), before, 'previews still start on their desktop frames');
    o.show();
    assert.equal(o.workspacesView, spare);
    o.hide(); r.advance(600);
    finish(r);
});

test('a closed window leaves the spare at once, without laying out the others', () => {
    const { r, o } = start(3);
    r.advance(STARTUP + 50);
    const monitor = A.scene(o).view.getActiveWorkspace()._monitors[0];
    const closing = r.windowActors[1].meta_window;
    const kept = [...monitor._windows].filter(clone => clone.metaWindow !== closing);
    const before = kept.map(pose);
    r.windowActors.splice(1, 1);
    closing.get_compositor_private = () => null;
    r.workspace.emit('window-removed', closing);
    assert.deepEqual([...monitor._windows], kept, 'no preview of a closed window stays alive');
    assert.deepEqual(kept.map(pose), before);
    finish(r);
});

test('resizing and raising windows while Overview is closed does no preview work', () => {
    const { r, o } = start(3);
    r.advance(STARTUP + 50);
    const spare = A.scene(o).view;
    const clones = [...spare.getActiveWorkspace()._monitors[0]._windows];
    const before = clones.map(pose), builds = r.cloneBuilds;
    let restacks = 0;
    const native = spare._onRestacked;
    spare._onRestacked = function (...args) { restacks++; return native.apply(this, args); };
    for (let step = 0; step < 20; step++) {
        r.windowActors[0].emit('notify::size');
        r.shell.display.emit('restacked');
        r.advance(16);
    }
    assert.equal(r.cloneBuilds, builds, 'an interactive resize rebuilds no hidden preview');
    assert.equal(restacks, 0, 'raising a window sorts no hidden preview');
    assert.deepEqual(clones.map(pose), before);
    // The window ended with the frame it had: the spare still matches, and the
    // opening refreshes only the preview whose size notification was held.
    o.show();
    assert.equal(o.workspacesView, spare);
    assert.equal(r.cloneBuilds, builds + 1, 'only the resized window is captured again');
    r.advance(600);
    o.hide(); r.advance(600);
    finish(r);
});

test('the caption shows which windows ask for attention when the Overview opens', () => {
    const { r, o } = start(4);
    const marked = () => [...o.workspacesView.getActiveWorkspace()._monitors[0]._windows]
        .filter(clone => clone.overlay.caption.has_style_class_name('cmo-window-demands-attention'))
        .map(clone => clone.metaWindow.get_stable_sequence()).sort();
    const windows = r.windowActors.map(actor => actor.meta_window);
    const ask = window => { window.demands_attention = true; r.shell.display.emit('window-demands-attention', window); };
    windows[0].demands_attention = true; // before the spare exists, still unanswered
    windows[1].urgent = true;            // before the spare exists, answered meanwhile
    r.advance(STARTUP + 50);
    const spare = A.scene(o).view;
    windows[1].urgent = false;
    ask(windows[2]);
    ask(windows[3]);
    windows[3].demands_attention = false; // asked and answered while closed
    o.show(); r.advance(600);
    assert.equal(o.workspacesView, spare);
    assert.deepEqual(marked(), [0, 2]);
    const style = clone => clone.overlay.titleLabel.get_style();
    const clones = [...o.workspacesView.getActiveWorkspace()._monitors[0]._windows];
    const of = sequence => clones.find(clone => clone.metaWindow.get_stable_sequence() === sequence);
    assert.notEqual(style(of(0)), style(of(1)), 'and the cue is visible, not only a style class');
    assert.equal(style(of(1)), style(of(3)));
    ask(windows[1]);
    assert.deepEqual(marked(), [0, 1, 2], 'a request while open shows at once');
    o.hide(); r.advance(600);
    finish(r);
});

test('a scene whose workspaces were replaced is rebuilt even when the count is the same', () => {
    const { r, o } = start(2, 2);
    r.advance(STARTUP + 50);
    const spare = A.scene(o).view;
    r.shell.workspace_manager.n_workspaces = 1;
    r.shell.workspace_manager.emit('notify::n-workspaces');
    r.shell.workspace_manager.n_workspaces = 2;
    r.shell.workspace_manager.emit('notify::n-workspaces');
    o.show();
    assert.notEqual(o.workspacesView, spare);
    r.advance(600); o.hide(); r.advance(600);
    finish(r);
});

test('disable destroys the spare and every invalidation listener', () => {
    const { r, o } = start(2);
    r.advance(STARTUP + 50);
    assert.ok(A.scene(o).view);
    finish(r);
    assert.equal(A.scene(o).view, null);
    assert.equal(A.scene(o).signals.length, 0);
});

function startWithApps(count) {
    const r = createRuntime();
    configureWindows(r, 2, 1);
    const entries = Array.from({ length: count }, (_, i) => {
        const name = 'Application ' + i;
        return { ...A.symbol(r, '_buildAppSearchMetadata')(name, '', '', i + '.desktop'),
            app: { get_name: () => name, get_windows: () => [], activate() {} } };
    });
    A.owner(r, 'getAppCatalog').getAppCatalog = () => entries;
    const proto = A.symbol(r, 'AppGrid').prototype;
    const stats = { buttons: 0, steps: [] };
    const make = proto._makeButton, warm = proto.warmStep;
    proto._makeButton = function (entry) { stats.buttons++; return make.call(this, entry); };
    proto.warmStep = function () {
        const before = stats.buttons;
        try { return warm.call(this); } finally { stats.steps.push(stats.buttons - before); }
    };
    r.modules.extension.enable();
    const o = A.overview(r);
    return { r, o, stats };
}

test('the launcher and the first grid page are prepared hidden after the spare, one row per idle', () => {
    const { r, o, stats } = startWithApps(60);
    r.advance(STARTUP + 50);
    assert.ok(A.scene(o).view, 'the Windows scene comes first');
    r.advance(1000);
    assert.ok(o.searchEntry && o._viewSwitcher && o.searchResultsPanel, 'search field and switcher prepared');
    assert.ok(o.appGrid, 'grid prepared');
    assert.equal(o.appGrid.actor.visible, false);
    assert.equal(o._group.visible, false, 'closed Overview paints nothing');
    assert.equal(o._viewLayout, null, 'closed Overview keeps no layout');
    const columns = o.appGrid._ncols;
    // As many rows as the opening itself would build before its first paint.
    assert.ok(columns > 0 && stats.buttons >= columns, 'the first page is prepared: ' + stats.buttons);
    assert.ok(stats.steps.length >= 1 && stats.steps.every(made => made <= columns),
        'each idle builds at most one row: ' + stats.steps.join(','));
    const prepared = stats.buttons;
    // Their icons resolve their style (and so request their textures) while hidden.
    for (const button of o.appGrid._buttons.filter(Boolean)) {
        const icon = button.get_first_child().get_children()[0];
        assert.ok(icon.styleEnsured >= 1, 'a prepared icon waits for the opening to load its texture');
    }
    o.showAppGrid();
    assert.equal(stats.buttons, prepared, 'the first Applications opening builds no button');
    r.advance(600);
    assert.equal(o.appGrid.actor.visible, true);
    assert.ok(o.appGrid._buttons.some(Boolean));
    o.hide(); r.advance(600);
    finish(r);
});

test('installing applications while closed walks the menu once and prepares the grid again', () => {
    const { r, o, stats } = startWithApps(60);
    r.advance(STARTUP + 1500);
    const prepared = stats.buttons;
    assert.ok(prepared > 0);
    let walks = 0;
    const owner = A.owner(r, 'getAppCatalog'), catalog = owner.getAppCatalog;
    owner.getAppCatalog = (...args) => { if (args[0] === false) walks++; return catalog(...args); };
    for (let i = 0; i < 5; i++) r.appSystem.emit('installed-changed');
    assert.equal(walks, 0, 'a closed Overview reads nothing inside the signal');
    r.advance(1500);
    assert.equal(walks, 1, 'five announcements, one walk');
    const rebuilt = stats.buttons;
    assert.ok(rebuilt > prepared, 'the first page is prepared again at idle');
    o.showAppGrid();
    assert.equal(stats.buttons, rebuilt, 'the opening builds no button');
    r.advance(600); o.hide(); r.advance(600);
    finish(r);
});

test('changing a setting while closed rebuilds the prepared scene before the next opening', () => {
    const { r, o } = start(2);
    r.advance(STARTUP + 50);
    const spare = A.scene(o).view;
    r.extensionSettingsInstances.at(-1).changeValue('overview-lightweight', true);
    r.advance(REBUILD + 50);
    const rebuilt = A.scene(o).view;
    assert.ok(rebuilt && rebuilt !== spare);
    const builds = r.cloneBuilds;
    o.show();
    assert.equal(o.workspacesView, rebuilt);
    assert.equal(r.cloneBuilds, builds);
    r.advance(600); o.hide(); r.advance(600);
    finish(r);
});

test('opening while the launcher is being prepared finishes the work itself', () => {
    const { r, o, stats } = startWithApps(60);
    const step = o._warmLauncherStep.bind(o);
    let opened = false;
    o._warmLauncherStep = () => {
        const more = step();
        if (!opened) {
            opened = true;
            assert.ok(o.searchEntry && !o.appGrid, 'only the search field is prepared');
            o.showAppGrid();
        }
        return more;
    };
    r.advance(STARTUP + 50);
    assert.ok(opened);
    assert.ok(stats.buttons > 0, 'the opening builds the visible rows itself');
    r.advance(600);
    assert.equal(o.appGrid.actor.visible, true);
    assert.equal(o._launcherWarmed, false, 'nothing is prepared while open');
    o.hide(); r.advance(600);
    r.advance(REBUILD + 1000);
    assert.equal(o._launcherWarmed, true, 'preparation completes after the next spare');
    assert.equal(o._viewLayout, null);
    finish(r);
});

console.log(`Spare scene regressions: ${failed ? 'FAIL' : 'PASS'} (${passed} passed, ${failed} failed; simulated runtime)`);
process.exitCode = failed ? 1 : 0;
