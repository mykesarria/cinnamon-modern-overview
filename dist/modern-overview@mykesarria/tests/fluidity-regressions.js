#!/usr/bin/env node
'use strict';
const assert = require('assert/strict');
const A = require('./access');
const { openCatalog } = require('./performance-fixture');
const { openWindows, configureWindows } = require('./fluidity-fixture');
const { createRuntime } = require('./runtime-harness');
let passed = 0, failed = 0;
function test(name, callback) {
    try { callback(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}
function finish(r) {
    r.finish();
    assert.equal(r.timers.size, 0, 'pending callbacks after disable');
    assert.equal(r.modalCount, 0);
    assert.equal(r.stage._handlers.size, 0);
    assert.equal(r.appSystem._handlers.size, 0);
    assert.equal(r.shell.display._handlers.size, 0);
    assert.deepEqual(r.errors, []);
}
function query(r, value) {
    r.overview._focusSearchEntry();
    r.overview.searchEntry.set_text(value); r.advance(170);
    return r.overview.searchResultsPanel;
}
function recentFixture(r, count, matching = false) {
    let reads = 0;
    const infos = Array.from({ length: count }, (_, index) => ({
        get_uri: () => 'file:///test-home/' + index + '.txt',
        get_display_name() { reads++; return (matching ? 'report' : 'unrelated') + index + '.txt'; },
        get_modified: () => 1
    }));
    r.imports.gi.Cinnamon.DocSystem.get_default = () => ({ get_all: () => infos });
    return { infos, get reads() { return reads; } };
}

test('opening Apps directly defers the window scene and uses live monitors on the first Windows switch', () => {
    const r = createRuntime();
    configureWindows(r, 4, 2);
    r.modules.extension.enable();
    try {
        r.main.overview.showAppGrid(); r.advance(600);
        const o = A.overview(r);
        assert.ok(o.appGrid.actor.visible);
        assert.equal(o.workspacesView, null);
        assert.equal(r.cloneBuilds, 0);
        const monitors = [...r.main.layoutManager.monitors, { x: 1366, y: 0, width: 1024, height: 768 }];
        r.main.layoutManager.monitors = monitors;
        r.shell.screen_width = 2390;
        r.main.layoutManager.emit('monitors-changed');
        assert.equal(r.cloneBuilds, 0);
        o.showWorkspaces();
        assert.equal(r.cloneBuilds, 2);
        const workspace = o.workspacesView.getActiveWorkspace();
        assert.equal(workspace._monitors.length, 2);
        assert.equal(o._viewTransitionPending, true);
        assert.equal(o.workspacesView.actor.get_transition('opacity')?.get_duration(), A.symbol(r, 'MOTION').viewEnter,
            'first switch uses the normal tab crossfade');
        for (const clone of workspace._monitors[0]._windows)
            assert.equal(clone.actor.transitions.length, 0, 'previews enter the crossfade already at their slots');
        r.advance(300);
        assert.ok(o.workspacesView.actor.visible);
        assert.equal(o.workspacesView.actor.opacity, 255);
        assert.equal(o.appGrid.actor.visible, false);
    } finally {
        r.modules.extension.disable(); r.advance(1000);
    }
    assert.equal(r.timers.size, 0);
    assert.equal(r.modalCount, 0);
    assert.deepEqual(r.errors, []);
});

test('first search defers result construction beyond the inter-key gap', () => {
    const r = openCatalog();
    const panel = r.overview.searchResultsPanel;
    r.overview._focusSearchEntry();
    r.overview.searchEntry.set_text('a');
    assert.equal(panel._lastQuery, '');
    r.advance(99);
    assert.equal(panel._lastQuery, '', 'result rows must not build between keystrokes');
    r.advance(2);
    assert.equal(panel._lastQuery, 'a');
    assert.equal(r.stage.get_key_focus(), r.overview.searchEntry.clutter_text);
    finish(r);
});

test('the shared app catalog is read while idle after opening, not by the first keystroke, without building the Apps tab', () => {
    let reads = 0;
    const r = openCatalog(600, undefined, runtime => {
        const catalog = A.symbol(runtime, 'getAppCatalog');
        A.owner(runtime, 'getAppCatalog').getAppCatalog = () => { reads++; return catalog(); };
    });
    r.advance(1000);
    assert.equal(r.overview.appGrid, null);
    assert.equal(reads, 1, 'search warmup reads the catalog once while idle');
    r.overview.searchEntry.set_text('a');
    r.advance(101);
    assert.equal(r.overview.searchResultsPanel._lastQuery, 'a');
    assert.equal(reads, 1, 'the first keystroke reuses it');
    for (const text of ['ap', 'app', 'appl', '', 'f']) query(r, text);
    assert.equal(reads, 1);
    r.appSystem.emit('installed-changed'); r.advance(110);
    assert.equal(reads, 2);
    assert.equal(r.overview.appGrid, null);
    finish(r);
});

test('clearing search unmaps results before destroying their actor tree', () => {
    const r = openCatalog();
    const panel = query(r, 'application');
    const destroy = panel._content.destroy_all_children.bind(panel._content);
    let visibleDuringDestroy = null;
    panel._content.destroy_all_children = () => {
        visibleDuringDestroy = panel.actor.visible;
        destroy();
    };
    panel.search('');
    assert.equal(visibleDuringDestroy, false,
        'clear must not make mapped result destruction part of the paint frame');
    finish(r);
});

test('bounded application search never queries live window state', () => {
    const r = openCatalog();
    let windowStateReads = 0;
    for (const entry of r.entries)
        entry.app.get_n_windows = () => { windowStateReads++; return 1; };
    const results = A.symbol(r, 'findAppMatches')(r.entries, 'application', 6);
    assert.equal(results.length, 6);
    assert.equal(windowStateReads, 0);
    finish(r);
});

test('missing themed app icon is replaced by a visible generic icon', () => {
    const r = createRuntime({ availableIcons: ['present-app-icon'] });
    const missing = new r.imports.gi.St.Icon({
        gicon: { get_names: () => ['not-installed-app-icon'] },
        icon_size: 64
    });
    const icon = A.symbol(r, 'createAppIcon')({
        create_icon_texture: () => missing
    }, 64);
    assert.equal(missing.destroyed, true);
    assert.equal(icon.icon_name, 'application-x-executable');
    assert.equal(icon.icon_type, r.imports.gi.St.IconType.FULLCOLOR);
    icon.destroy();
    A.symbol(r, 'releaseAppCatalog')();
    assert.deepEqual(r.errors, []);
});

test('valid themed app icon is preserved instead of replaced', () => {
    const r = createRuntime({ availableIcons: ['present-app-icon'] });
    const original = new r.imports.gi.St.Icon({
        gicon: { get_names: () => ['present-app-icon'] },
        icon_size: 64
    });
    const icon = A.symbol(r, 'createAppIcon')({
        create_icon_texture: () => original
    }, 64);
    assert.equal(icon, original);
    assert.equal(original.destroyed, false);
    icon.destroy();
    A.symbol(r, 'releaseAppCatalog')();
    assert.deepEqual(r.errors, []);
});

test('themed icon validation is cached and invalidated when the GTK icon theme changes', () => {
    const r = createRuntime({ availableIcons: ['present-app-icon'] });
    const makeApp = () => ({
        create_icon_texture: () => new r.imports.gi.St.Icon({
            gicon: { get_names: () => ['present-app-icon'] },
            icon_size: 64
        })
    });
    const first = A.symbol(r, 'createAppIcon')(makeApp(), 64);
    const second = A.symbol(r, 'createAppIcon')(makeApp(), 64);
    assert.equal(r.gtkStats.iconLookups, 1,
        'the same themed icon should not synchronously hit lookup_icon twice');
    first.destroy(); second.destroy();
    r.iconTheme.emit('changed');
    const third = A.symbol(r, 'createAppIcon')(makeApp(), 64);
    assert.equal(r.gtkStats.iconLookups, 2,
        'changing the GTK icon theme must invalidate the existence cache');
    third.destroy();
    A.symbol(r, 'releaseAppCatalog')();
    assert.equal(r.iconTheme._handlers.size, 0);
    assert.deepEqual(r.errors, []);
});

test('stable app prefixes reuse both section containers and every row without reparenting', () => {
    const r = openCatalog(); const p = query(r, 'f');
    const sections = p._content.get_children().slice(), row = p._resultButtons[0], parent = row.get_parent();
    const before = { ...r.stats };
    for (const text of ['fi', 'fir', 'fire', 'firef', 'firefo', 'firefox']) query(r, text);
    assert.deepEqual(p._content.get_children(), sections);
    assert.equal(p._resultButtons[0], row); assert.equal(row.get_parent(), parent);
    assert.equal(r.stats.created, before.created); assert.equal(r.stats.destroyed, before.destroyed);
    assert.equal(r.stage.get_key_focus(), r.overview.searchEntry.clutter_text);
    finish(r);
});

test('reused web action launches the latest query, never the first captured URI', () => {
    const r = openCatalog(), opened = [];
    r.imports.gi.Gio.app_info_launch_default_for_uri = uri => opened.push(uri);
    const p = query(r, 'example.org'), row = p._webResult;
    query(r, 'example.net'); assert.equal(p._webResult, row);
    row._overviewActivate(); assert.deepEqual(opened, ['https://example.net']);
    finish(r);
});

test('app result reordering preserves the first-match semantics and bounds retained rows', () => {
    const r = openCatalog();
    for (const text of ['application', 'firefox', 'nothingmatches', 'application 0050', 'firefox', '']) {
        const p = query(r, text);
        assert.ok(p._appRows.size <= 6);
        assert.ok(p._rowStateUpdates.size <= 7);
        for (const section of p._sections.values())
            assert.ok(p._content.contains(section.actor));
        if (text === 'firefox') assert.equal(p._selectedResult, p._appRows.get(r.entries[0].app));
    }
    finish(r);
});

test('calculator, apps and web retain semantic order after repeated provider changes', () => {
    const r = openCatalog();
    for (const text of ['firefox', '2+2', 'firefox', 'no-app', '3*3']) {
        const p = query(r, text);
        const order = Array.from(p._sections.keys()).filter(key => p._usedSections.has(key));
        const actual = p._content.get_children().map(actor => [...p._sections].find(([, s]) => s.actor === actor)?.[0]);
        const expected = text.includes('+') || text.includes('*') ? ['Calculator', 'Web'] : text === 'firefox' ? ['Applications', 'Web'] : ['Web'];
        assert.deepEqual(Array.from(actual), expected);
        assert.equal(p._content.get_first_child().get_first_child().visible, false);
        assert.ok(order.length <= 2);
    }
    finish(r);
});

test('late file sections are retired while a stable app and web section stay attached', () => {
    const r = openCatalog(), recent = recentFixture(r, 6, true);
    query(r, 'report'); r.advance(240); while (r.io.length) r.io.shift()();
    const p = r.overview.searchResultsPanel, web = p._webResult;
    assert.ok(p._sections.has('Files'));
    query(r, 'firefox'); assert.equal(p._sections.has('Files'), false); assert.equal(web, p._webResult);
    assert.equal(p._resultButtons.length, 2); assert.equal(p._rowStateUpdates.size, 2);
    assert.ok(recent.reads > 0); finish(r);
});

test('10,000 recent documents are not processed in a single compositor callback', () => {
    const r = openCatalog(), recent = recentFixture(r, 10000);
    const p = query(r, 'report');
    p._startFileSearch('report', p._fileSearchGeneration);
    assert.equal(recent.reads, 32); assert.ok(p._recentScanIdleId);
    p.clear(); r.advance(0); assert.equal(recent.reads, 32);
    finish(r);
});

test('recent document slice yields at its elapsed-time budget before the item limit', () => {
    const r = openCatalog(), recent = recentFixture(r, 1000);
    let cpuUs = 0;
    const clock = r.imports.gi.GLib.get_monotonic_time;
    r.imports.gi.GLib.get_monotonic_time = () => clock() + cpuUs;
    for (const info of recent.infos) {
        const get = info.get_display_name;
        info.get_display_name = () => { cpuUs += 1100; return get(); };
    }
    const p = query(r, 'report'); p._startFileSearch('report', p._fileSearchGeneration);
    assert.equal(recent.reads, 2); assert.ok(p._recentScanIdleId);
    p.clear(); r.advance(0); assert.equal(recent.reads, 2); finish(r);
});

test('filesystem FileInfo scoring yields within a low-priority CPU slice and cancels pending work', () => {
    const r = openCatalog();
    const panel = query(r, 'report');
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

    class BudgetEnumerator {
        constructor() { this.batch = 0; this.closed = false; }
        has_pending() { return false; }
        next_files_async(_count, _priority, _cancellable, callback) {
            r.io.push(() => callback(this, {}));
        }
        next_files_finish() {
            return this.batch++ === 0 ? infos : [];
        }
        close_async(_priority, _cancellable, callback) {
            r.io.push(() => { this.closed = true; callback?.(this, {}); });
        }
        close_finish() { return true; }
    }
    class BudgetFile {
        constructor(filePath) { this.path = filePath; }
        get_path() { return this.path; }
        get_uri() { return 'file://' + this.path; }
        get_child(name) { return new BudgetFile(this.path + '/' + name); }
        enumerate_children_async(_attributes, _flags, _priority, _cancellable, callback) {
            r.io.push(() => callback(this, {}));
        }
        enumerate_children_finish() { return new BudgetEnumerator(); }
    }
    r.imports.gi.Gio.File.new_for_path = value => new BudgetFile(value);

    panel._fileSearchPending = true;
    panel._startFileSearch('report', panel._fileSearchGeneration);
    assert.equal(r.io.length, 1, 'directory enumeration should remain asynchronous');
    r.io.shift()();
    assert.equal(r.io.length, 1, 'file batches should remain asynchronous');
    r.io.shift()();

    assert.ok(nameReads > 0 && nameReads <= 8,
        'one compositor callback must obey both the item cap and CPU slice');
    assert.equal(nameReads, 2,
        'the synthetic 0.8 ms/item workload should yield near the 1.5 ms budget');
    assert.ok(panel._fileProcessIdleId,
        'remaining FileInfo scoring should continue through a low-priority idle');
    const readsAtCancel = nameReads;

    panel.clear();
    assert.equal(panel._fileProcessIdleId, 0,
        'clearing search must remove the pending filesystem processing slice');
    r.advance(0);
    assert.equal(nameReads, readsAtCancel,
        'cancelled filesystem slices must never resume on the compositor thread');
    finish(r);
});

test('filesystem scan materializes children and ranking metadata only for hits or traversed folders', () => {
    const r = openCatalog();
    const panel = query(r, 'target');
    panel._cancelFileSearch();
    panel._getPriorityFileSearchRoots = () => ['/test-home'];
    r.imports.gi.Cinnamon.DocSystem.get_default = () => ({ get_all: () => [] });
    const children = [];
    let rootFileCreations = 0;
    let modifiedReads = 0;
    let requestedAttributes = '';
    const info = (name, type) => ({
        get_name: () => name,
        get_is_hidden: () => false,
        get_file_type: () => type,
        get_display_name: () => name,
        get_attribute_uint64: () => { modifiedReads++; return 1; },
        get_icon: () => null
    });
    const infos = [info('unrelated.txt', 0), info('target.txt', 0), info('folder', 2)];
    class Enumerator {
        constructor() { this.batch = 0; }
        has_pending() { return false; }
        next_files_async(_count, _priority, _token, callback) {
            r.io.push(() => callback(this, {}));
        }
        next_files_finish() { return this.batch++ === 0 ? infos : []; }
        close_async(_priority, _token, callback) {
            r.io.push(() => callback?.(this, {}));
        }
        close_finish() { return true; }
    }
    class File {
        constructor(path) { this.path = path; }
        get_path() { return this.path; }
        get_child(name) { children.push(name); return new File(this.path + '/' + name); }
        enumerate_children_async(attrs, _flags, _priority, _token, callback) {
            requestedAttributes = attrs;
            r.io.push(() => callback(this, {}));
        }
        enumerate_children_finish() { return new Enumerator(); }
    }
    r.imports.gi.Gio.File.new_for_path = path => {
        rootFileCreations++;
        return new File(path);
    };

    panel._fileSearchPending = true;
    panel._startFileSearch('target', panel._fileSearchGeneration);
    r.io.shift()(); // enumerate root
    r.io.shift()(); // process first FileInfo batch
    assert.deepEqual(children, ['target.txt', 'folder']);
    assert.equal(modifiedReads, 1,
        'modification recency must still contribute to matching-file ranking');
    assert.doesNotMatch(requestedAttributes, /standard::icon/,
        'broad traversal must not materialize a native icon for every entry');
    assert.equal(rootFileCreations, 1,
        'queued child directories should reuse their existing Gio.File');
    panel.clear();
    while (r.io.length) r.io.shift()();
    finish(r);
});

test('filesystem deadline between scoring slices closes the active enumerator exactly once', () => {
    const r = openCatalog();
    const panel = query(r, 'report');
    panel._cancelFileSearch();

    let cpuUs = 0;
    let closes = 0;
    let closeFinishes = 0;
    const baseClock = r.imports.gi.GLib.get_monotonic_time;
    r.imports.gi.GLib.get_monotonic_time = () => baseClock() + cpuUs;

    const infos = Array.from({ length: 24 }, (_, index) => ({
        get_name() { cpuUs += 800; return `report-${index}.txt`; },
        get_is_hidden: () => false,
        get_file_type: () => 0,
        get_display_name: () => `report-${index}.txt`,
        get_attribute_uint64: () => 1,
        get_icon: () => null
    }));

    let enumerator;
    class DeadlineEnumerator {
        constructor() { this.batch = 0; }
        has_pending() { return false; }
        next_files_async(_count, _priority, _cancellable, callback) {
            r.io.push(() => callback(this, {}));
        }
        next_files_finish() { return this.batch++ === 0 ? infos : []; }
        close_async(_priority, token, callback) {
            closes++;
            assert.equal(token, null);
            r.io.push(() => callback?.(this, {}));
        }
        close_finish() { closeFinishes++; return true; }
    }
    class DeadlineFile {
        constructor(filePath) { this.path = filePath; }
        get_path() { return this.path; }
        get_uri() { return 'file://' + this.path; }
        get_child(name) { return new DeadlineFile(this.path + '/' + name); }
        enumerate_children_async(_attributes, _flags, _priority, _cancellable, callback) {
            r.io.push(() => callback(this, {}));
        }
        enumerate_children_finish() {
            enumerator = new DeadlineEnumerator();
            return enumerator;
        }
    }
    r.imports.gi.Gio.File.new_for_path = value => new DeadlineFile(value);

    panel._fileSearchPending = true;
    panel._startFileSearch('report', panel._fileSearchGeneration);
    r.io.shift()(); // enumerate_children_async completion
    r.io.shift()(); // next_files_async completion -> first scoring slice

    assert.ok(panel._fileProcessIdleId,
        'fixture must park remaining FileInfo work between low-priority slices');
    assert.equal(panel._activeFileEnumerator, enumerator);
    const staleSlice = r.timers.get(panel._fileProcessIdleId).callback;
    const deadlineId = panel._fileSearchDeadlineId;
    const deadline = r.timers.get(deadlineId);
    assert.ok(deadline, 'independent filesystem deadline must be armed');

    // Fire only the deadline, without allowing the pending idle slice to run.
    r.timers.delete(deadlineId);
    deadline.callback();
    assert.equal(panel._fileProcessIdleId, 0);
    assert.equal(panel._activeFileEnumerator, null);
    assert.equal(closes, 1,
        'deadline must asynchronously close the enumerator parked between slices');

    // Model a stale callback that escaped cancellation. Idempotent close ownership
    // must keep the backend at one close operation.
    staleSlice();
    panel._closeEnumerator(enumerator);
    assert.equal(closes, 1,
        'late work must not close the same FileEnumerator a second time');
    while (r.io.length) r.io.shift()();
    assert.equal(closeFinishes, 1);
    finish(r);
});

test('recent scan avoids Gio.File and icon allocation for nonmatching metadata', () => {
    const r = openCatalog(); recentFixture(r, 2000);
    let files = 0; const create = r.imports.gi.Gio.File.new_for_uri;
    r.imports.gi.Gio.File.new_for_uri = uri => { files++; return create(uri); };
    query(r, 'report'); r.advance(240); while (r.io.length) r.io.shift()();
    assert.equal(files, 0); finish(r);
});

test('replacing a query cancels recent scoring immediately and cannot publish stale rows', () => {
    const r = openCatalog(), recent = recentFixture(r, 10000, true);
    const p = query(r, 'report'); p._startFileSearch('report', p._fileSearchGeneration);
    const token = p._fileSearchCancellable; assert.equal(recent.reads, 8);
    p.queueSearch('firefox'); assert.ok(token.is_cancelled()); assert.equal(p._recentScanIdleId, 0);
    r.advance(170); assert.equal(recent.reads, 8); assert.equal(p._lastQuery, 'firefox');
    assert.equal(p._sections.has('Files'), false); finish(r);
});

test('malformed recent entries do not abort the remaining matches', () => {
    const r = openCatalog(), recent = recentFixture(r, 7, true);
    recent.infos[0].get_uri = () => { throw new Error('stale GTK item'); };
    query(r, 'report'); r.advance(240);
    while (r.io.length) r.io.shift()();
    assert.equal(r.overview.searchResultsPanel._resultButtons.length, 6);
    assert.equal(r.overview.searchResultsPanel._fileSearchPending, false);
    finish(r);
});

test('directory closing remains asynchronous even when a search is cancelled', () => {
    const r = openCatalog(), p = query(r, 'report'); let closes = 0, finishes = 0;
    const enumerator = {
        has_pending() { return false; },
        close() { throw new Error('synchronous close is forbidden'); },
        close_async(priority, token, callback) {
            closes++; assert.equal(token, null);
            r.io.push(() => callback(enumerator, {}));
        },
        close_finish() { finishes++; return true; }
    };
    p._closeEnumerator(enumerator); assert.equal(finishes, 0);
    p.clear(); while (r.io.length) r.io.shift()();
    assert.equal(closes, 1); assert.equal(finishes, 1); finish(r);
});

test('ten complete close/reopen cycles reuse the launcher and keep all signal counts bounded', () => {
    const r = openCatalog(); r.overview.showAppGrid(); r.advance(300);
    const grid = r.overview.appGrid, entry = r.overview.searchEntry, panel = r.overview.searchResultsPanel;
    const buttons = grid._buttons.filter(Boolean).slice(), handlers = r.appSystem._handlers.size;
    for (let i = 0; i < 10; i++) {
        r.overview.hide(); r.advance(400);
        assert.equal(r.overview.visible, false); assert.equal(r.modalCount, 0);
        assert.equal(r.overview.workspacesView, null);
        assert.equal(r.stage._handlers.size, 0);
        r.overview.showAppGrid(); r.advance(400);
        assert.equal(r.overview.appGrid, grid); assert.equal(r.overview.searchEntry, entry);
        assert.equal(r.overview.searchResultsPanel, panel);
        assert.deepEqual(grid._buttons.filter(Boolean), buttons);
        assert.equal(r.appSystem._handlers.size, handlers);
        assert.equal(r.overview._group.get_first_child(), r.overview._background);
    }
    finish(r);
});

test('apps installed while closed appear on reopen and in the shared search catalog', () => {
    const r = openCatalog(); r.overview.showAppGrid(); r.advance(300);
    const grid = r.overview.appGrid; r.overview.hide(); r.advance(400);
    const entry = { ...A.symbol(r, '_buildAppSearchMetadata')('New Editor', '', '', 'new.desktop'),
        app: { get_name: () => 'New Editor', get_n_windows: () => 0, activate() {} } };
    r.entries.push(entry); r.appSystem.emit('installed-changed');
    assert.equal(grid._rowsBuilt, false);
    r.overview.showAppGrid(); r.advance(400); assert.equal(grid._buttons.length, 601);
    const p = query(r, 'new editor'); assert.equal(p._resultButtons[0], p._appRows.get(entry.app));
    finish(r);
});

test('cached launcher adapts to changed monitor geometry while closed', () => {
    const r = openCatalog(); r.overview.showAppGrid(); r.advance(300);
    const grid = r.overview.appGrid; r.overview.hide(); r.advance(400);
    const monitor = { x: 0, y: 0, width: 1024, height: 768 };
    r.main.layoutManager.monitors = [monitor]; r.main.layoutManager.primaryMonitor = monitor;
    r.shell.screen_width = 1024; r.main.layoutManager.emit('monitors-changed');
    r.overview.showAppGrid(); r.advance(400);
    assert.equal(r.overview.appGrid, grid); assert.ok(grid.actor.width < 1024);
    assert.ok(grid._buttons.filter(Boolean).length > 0); finish(r);
});

test('cached launcher survives theme change while closed without retaining stale search results', () => {
    const r = openCatalog(); query(r, 'firefox');
    const entry = r.overview.searchEntry; r.overview.hide(); r.advance(400);
    r.themeContext.emit('changed'); r.advance(0);
    r.overview.showWorkspaces(); r.advance(400);
    assert.equal(r.overview.searchEntry, entry); assert.equal(entry.get_text(), '');
    assert.equal(r.overview.searchResultsPanel._resultButtons.length, 0); finish(r);
});

test('reopening uses a fresh window scene rather than stale cached window clones', () => {
    const r = openWindows(2); const old = r.overview.workspacesView;
    r.overview.hide(); r.advance(450); assert.equal(old.actor.destroyed, true);
    r.addWindow(); r.overview.showWorkspaces(); r.advance(400);
    assert.notEqual(r.overview.workspacesView, old);
    assert.equal(r.overview.workspacesView._workspaces[0]._monitors[0]._windows.length, 3);
    finish(r);
});

test('rapid open/close reversal preserves one launcher and one modal owner', () => {
    const r = openCatalog();
    r.overview.hide(); r.advance(30); r.overview.showAppGrid(); r.advance(30);
    const grid = r.overview.appGrid;
    assert.ok(grid);
    for (let i = 0; i < 19; i++) {
        r.overview.hide(); r.advance(30); r.overview.showAppGrid(); r.advance(30);
    }
    r.advance(500);
    assert.equal(r.overview.appGrid, grid); assert.equal(r.overview.visible, true);
    assert.equal(r.modalCount, 1); finish(r);
});

test('native resize bursts refresh each clone only once before one monitor layout', () => {
    const r = openWindows(); const monitor = r.overview.workspacesView._workspaces[0]._monitors[0];
    const before = r.cloneBuilds; let layouts = 0;
    const layout = monitor.positionWindows.bind(monitor);
    monitor.positionWindows = flags => { layouts++; layout(flags); };
    for (const actor of r.windowActors) for (let i = 0; i < 8; i++) actor.emit('notify::size');
    assert.equal(r.cloneBuilds, before); r.advance(0);
    assert.equal(r.cloneBuilds - before, 12); assert.equal(layouts, 1); finish(r);
});

test('a queued resize cannot rebuild a clone during the initial handoff', () => {
    const r = openWindows(1), monitor = r.overview.workspacesView._workspaces[0]._monitors[0];
    const clone = monitor._windows[0], before = r.cloneBuilds;
    clone.realWindow.emit('notify::size');
    monitor.positionWindows(3); // ANIMATE | INITIAL
    r.advance(0);
    assert.equal(r.cloneBuilds, before);
    assert.equal(clone._refreshDeferredByAnimation, true);
    monitor.positionWindows(0); // interruption by an immediate layout
    assert.equal(r.cloneBuilds, before + 1);
    assert.equal(clone._refreshPending, false);
    r.advance(350); finish(r);
});

test('clone motion retains native redirect policy and flushes deferred resize once', () => {
    const r = openWindows(1), monitor = r.overview.workspacesView._workspaces[0]._monitors[0];
    const clone = monitor._windows[0];
    const before = r.cloneBuilds;
    monitor.positionWindows(3);
    assert.equal(clone.actor.effects?.length || 0,0);
    assert.equal(clone.actor.offscreen_redirect, undefined,
        'a single native texture must not allocate a redundant offscreen target');
    clone.realWindow.emit('notify::size');
    monitor.positionWindows(2); // replace the initial tween with a normal move
    assert.equal(clone.actor.offscreen_redirect, undefined);
    r.advance(250);
    assert.equal(clone.actor.offscreen_redirect, undefined);
    assert.equal(r.cloneBuilds, before + 1);
    assert.equal(clone._refreshPending, false);
    // Exercise a real composite preview, rather than inventing a cache flag.
    const createClone = r.imports.misc.windowUtils.createWindowClone;
    r.imports.misc.windowUtils.createWindowClone = (...args) => [
        ...createClone(...args), { actor: new r.Actor(), x: 10, y: 10 }
    ];
    clone.refreshClone(true);
    assert.equal(clone.actor.get_children().length, 2);
    monitor.positionWindows(2);
    assert.equal(clone.actor.offscreen_redirect, undefined);
    monitor.positionWindows(0);
    assert.equal(clone.actor.offscreen_redirect, undefined);
    r.advance(350); finish(r);
});

test('drag takeover clears handoff deferral and retains native redirect policy', () => {
    const r = openWindows(1), monitor = r.overview.workspacesView._workspaces[0]._monitors[0];
    const clone = monitor._windows[0], before = r.cloneBuilds;
    monitor.positionWindows(3);
    clone.realWindow.emit('notify::size');
    clone._draggable.emit('drag-begin', 0);
    assert.equal(clone._handoffAnimating, false);
    assert.equal(clone.actor.offscreen_redirect, undefined);
    clone._draggable.emit('drag-end', 1, false);
    r.advance(0);
    assert.equal(r.cloneBuilds, before + 1);
    assert.equal(clone._refreshPending, false);
    finish(r);
});

test('resizing a dragged window never rebuilds or repositions the DND-owned actor', () => {
    const r = openWindows(2), view = r.overview.workspacesView;
    const monitor = view._workspaces[0]._monitors[0], clone = monitor._windows[0];
    let dragging = true; r.imports.ui.dnd.isDragging = () => dragging;
    clone._draggable.emit('drag-begin', 0);
    r.main.uiGroup.add_actor(clone.actor); clone.actor.set_position(321, 432);
    const before = r.cloneBuilds;
    for (let i = 0; i < 8; i++) clone.realWindow.emit('notify::size');
    r.advance(0); assert.equal(r.cloneBuilds, before);
    assert.deepEqual(clone.actor.get_position(), [321, 432]);
    monitor.actor.add_actor(clone.actor); dragging = false;
    clone._draggable.emit('drag-end', 1, false); r.advance(0);
    assert.equal(r.cloneBuilds, before + 1); assert.equal(clone._refreshPending, false); finish(r);
});

test('disabling with a pending native clone refresh cancels it before touching disposed actors', () => {
    const r = openWindows(2), before = r.cloneBuilds;
    r.windowActors[0].emit('notify::size'); finish(r); assert.equal(r.cloneBuilds, before);
});

test('workspace construction shares one snapshot and a crossfade loads only its live destination', () => {
    const r = createRuntime();
    configureWindows(r, 6, 3);
    r.main.layoutManager.monitors.push({ x: 1920, y: 0, width: 1920, height: 1080 });
    r.modules.extension.enable();
    const proto = A.symbol(r, 'WorkspacesView').prototype;
    const init = proto._init;
    const getWindows = r.shell.get_window_actors;
    let building = false, reads = 0;
    r.shell.get_window_actors = () => {
        if (building) reads++;
        return getWindows();
    };
    proto._init = function (...args) {
        building = true;
        try { return init.apply(this, args); }
        finally { building = false; }
    };
    try { r.main.overview.show(); } finally { proto._init = init; }
    assert.equal(reads, 2, 'one shared construction snapshot plus the independent initial restack');
    const view = A.overview(r).workspacesView;
    assert.equal(r.cloneBuilds, 2);
    r.advance(1000);
    assert.equal(r.cloneBuilds, 2, 'opening completion does not prewarm inactive workspaces');
    const removed = r.windowActors.findIndex(actor => actor.meta_window.get_workspace() === r.workspaceSet[2]);
    const added = r.addWindow(2);
    const [closed] = r.windowActors.splice(removed, 1);
    r.workspaceSet[2].activate();
    const windows = view.getActiveWorkspace()._monitors[0]._windows;
    assert.equal(r.cloneBuilds, 4);
    assert.equal(windows[0].metaWindow, added.meta_window, 'first layout follows the current stacking order');
    assert.ok(windows.every(clone => clone.metaWindow !== closed.meta_window));
    assert.equal(view._workspaces[1].isDeferred(), true);
    r.modules.extension.disable();
    r.advance(1000);
    assert.equal(r.timers.size, 0);
    assert.deepEqual(r.errors, []);
});

test('animated and immediate window layouts refresh selection once per completed group', () => {
    const r = openWindows(); const ws = r.overview.workspacesView._workspaces[0], monitor = ws._monitors[0];
    const hidden = new Map();
    for (const clone of monitor._windows) {
        const hide = clone.overlay.hide.bind(clone.overlay);
        clone.overlay.hide = () => { hidden.set(clone, (hidden.get(clone) || 0) + 1); hide(); };
    }
    let refreshes = 0; ws.connect('focus-refresh-required', () => refreshes++);
    for (const flags of [0, 2]) {
        hidden.clear(); refreshes = 0;
        // The animated pass needs real motion: previews resting in their slot
        // settle immediately (see the in-place drop test).
        if (flags === 2)
            for (const clone of monitor._windows) clone.actor.set_position(clone.actor.x + 30, clone.actor.y);
        monitor.positionWindows(flags);
        for (const clone of monitor._windows) {
            // An immediate pass that moves nothing keeps visible chrome in place.
            assert.equal(hidden.get(clone) || 0, flags === 2 ? 1 : 0,
                'animated layouts hide chrome once; unchanged immediate ones keep it');
            assert.equal(clone.overlay._hidden, flags === 2,
                'animated chrome stays hidden; immediate layout restores it');
        }
        r.advance(300); assert.equal(refreshes, 1);
    }
    finish(r);
});

test('restack bursts are coalesced and ignored until native window dragging ends', () => {
    const r = openWindows(), view = r.overview.workspacesView;
    let calls = 0; const restack = view._onRestacked.bind(view);
    view._onRestacked = () => { calls++; restack(); };
    for (let i = 0; i < 30; i++) r.shell.display.emit('restacked');
    assert.equal(calls, 0); r.advance(0); assert.equal(calls, 1);
    view._dragSource = view._workspaces[0]._monitors[0]._windows[0];
    r.imports.ui.dnd.isDragging = () => true;
    for (let i = 0; i < 30; i++) r.shell.display.emit('restacked');
    assert.equal(view._restackIdleId, 0); assert.equal(calls, 1);
    r.imports.ui.dnd.isDragging = () => false; view._dragSource = null; finish(r);
});

test('a one-page workspace slide does not paint six distant workspaces', () => {
    const r = openWindows(16, 8), view = r.overview.workspacesView;
    r.workspaceSet[1].activate();
    assert.ok(view._workspaces.filter(ws => ws.actor.visible).length <= 2);
    assert.equal(view._workspaces[0].actor.visible, true);
    assert.equal(view._workspaces[1].actor.visible, true);
    r.advance(300); assert.equal(view._workspaces.filter(ws => ws.actor.visible).length, 1);
    finish(r);
});

test('retained search rows reorder using native sibling semantics, without reparenting', () => {
    const r = openCatalog(), p = query(r, 'application');
    const section = p._sections.get('Applications').rows;
    const retained = section.get_children(), target = retained[retained.length - 1];
    section.remove_actor = () => { throw new Error('Unexpected retained-row unparent'); };
    p._placeRow(section, target, 0);
    assert.equal(section.get_first_child(), target);
    assert.equal(target.get_parent(), section);
    delete section.remove_actor;
    finish(r);
});

test('native synchronous easing completion refreshes selection once, not twice', () => {
    const r = openWindows(), ws = r.overview.workspacesView._workspaces[0];
    const monitor = ws._monitors[0];
    let refreshes = 0;
    ws.connect('focus-refresh-required', () => refreshes++);
    for (const clone of monitor._windows) clone.actor.ease = params => {
        for (const name of ['x', 'y', 'scale_x', 'scale_y'])
            if (name in params) clone.actor[name] = params[name];
        params.onComplete?.();
    };
    monitor.positionWindows(2);
    assert.equal(refreshes, 1); finish(r);
});

test('a distant workspace jump loads every page on its path and leaves other pages deferred', () => {
    const r = openWindows(16, 8), view = r.overview.workspacesView;
    assert.equal(r.cloneBuilds, 2);
    r.workspaceSet[5].activate();
    for (let i = 0; i <= 5; i++) {
        assert.equal(view._workspaces[i].actor.visible, true);
        assert.equal(view._workspaces[i]._monitors[0]._windows.length, 2);
    }
    assert.equal(view._workspaces[6].actor.visible, false);
    assert.equal(view._workspaces[7].actor.visible, false);
    assert.equal(r.cloneBuilds, 12);
    r.advance(300);
    assert.equal(view._workspaces.filter(ws => ws.actor.visible).length, 1);
    r.workspaceSet[4].activate();
    assert.equal(view._workspaces[4].actor.visible, true);
    assert.equal(view._workspaces[5].actor.visible, true);
    r.advance(300);
    assert.equal(r.cloneBuilds, 12, 'revisiting a materialized page reuses its previews');
    finish(r);
});

test('a distant jump without animations loads only its destination', () => {
    const r = openWindows(16, 8, undefined, { 'overview-animations': false });
    const view = r.overview.workspacesView;
    r.workspaceSet[5].activate();
    assert.equal(view._workspaces[5].actor.visible, true);
    assert.equal(view._workspaces[5]._monitors[0]._windows.length, 2);
    assert.equal(view._workspaces[1].isDeferred(), true);
    assert.equal(r.cloneBuilds, 4);
    finish(r);
});

test('a hidden workspace cannot synchronously end a visible native transition', () => {
    const r = openWindows(16, 8), view = r.overview.workspacesView;
    r.workspaceSet[5].activate(); r.advance(300);
    let hiddenEases = 0, visibleEases = 0;
    for (const ws of view._workspaces) {
        const ease = ws.actor.ease.bind(ws.actor);
        ws.actor.ease = params => {
            if (!ws.actor.visible) {
                hiddenEases++; ws.actor.x = params.x; params.onComplete?.();
            } else {
                visibleEases++; ease(params);
            }
        };
    }
    r.workspaceSet[6].activate();
    assert.equal(view._animating, true);
    assert.equal(view._workspaces[5].actor.visible, true);
    assert.equal(view._workspaces[6].actor.visible, true);
    assert.equal(hiddenEases, 0); assert.equal(visibleEases, 2);
    r.advance(300);
    assert.equal(view._animating, false);
    assert.equal(view._workspaces.filter(ws => ws.actor.visible).length, 1);
    finish(r);
});

test('window title changes invalidate cached caption geometry', () => {
    const r = openWindows(1);
    const monitor = r.overview.workspacesView.getActiveWorkspace()._monitors[0];
    const clone = monitor._windows[0], overlay = clone.overlay;
    overlay.appIcon.get_preferred_width = () => [32, 32];
    overlay.titleLabel.get_preferred_width = () => [0, clone.metaWindow.title.length > 15 ? 400 : 40];
    clone.metaWindow.title = 'Short';
    clone.metaWindow.emit('notify::title');
    monitor.positionWindows(0); r.advance(0);
    assert.equal(overlay.titleLabel.width, 40);
    clone.metaWindow.title = 'A much longer window title that needs a wider caption';
    clone.metaWindow.emit('notify::title'); r.advance(0);
    assert.equal(overlay.titleLabel.width, 400);
    finish(r);
});

test('failed asynchronous close allows a later retry', () => {
    const r = openCatalog(), panel = query(r, 'report');
    let attempts = 0;
    const enumerator = {
        has_pending: () => false,
        close_async(_priority, _token, callback) { r.io.push(() => callback(this, {})); },
        close_finish() { if (++attempts === 1) throw Error('backend close failed'); return true; }
    };
    panel._closeEnumerator(enumerator); r.io.shift()();
    assert.equal(panel._closingFileEnumerators.has(enumerator), false);
    panel._closeEnumerator(enumerator); r.io.shift()();
    assert.equal(attempts, 2);
    finish(r);
});

test('unchanged relayout requests preserve window geometry and transition state', () => {
    const r = openWindows(12, 4), overview = r.overview;
    let layouts = 0;
    for (const workspace of overview.workspacesView._workspaces) {
        for (const monitor of workspace._monitors) {
            const original = monitor.positionWindows.bind(monitor);
            monitor.positionWindows = flags => { layouts++; return original(flags); };
        }
    }
    const generation = overview._viewAnimationGeneration;
    overview._queueLayout(); r.advance(0);
    overview._queueLayout(); r.advance(0);
    assert.equal(layouts, 0);
    assert.equal(overview._viewAnimationGeneration, generation);
    // Changes to location, scale, theme or fonts must still update every workspace.
    r.main.layoutManager.monitors[0].x += 10;
    overview._queueLayout(); r.advance(0); assert.equal(layouts, 4);
    r.shell.ui_scale = 2;
    overview._queueLayout(); r.advance(0); assert.equal(layouts, 8);
    r.themeContext.emit('changed'); r.advance(0); assert.equal(layouts, 12);
    r.gtkSettings.emit('notify::gtk-font-name'); r.advance(0); assert.equal(layouts, 16);
    const entry = overview.searchEntry, node = entry.get_theme_node.bind(entry);
    entry.get_theme_node = () => ({ ...node(), get_font: () => ({ to_string: () => 'Sans 18' }) });
    overview._queueLayout(); r.advance(0); assert.equal(layouts, 20);
    finish(r);
    assert.equal(r.themeContext._handlers.size, 0);
    assert.equal(r.gtkSettings._handlers.size, 0);
});

test('unchanged caption style skips relayout while font and geometry changes refresh it', () => {
    const r = openWindows(1);
    const overlay = r.overview.workspacesView.getActiveWorkspace()._monitors[0]._windows[0].overlay;
    overlay._onStyleChanged(); r.advance(0);
    let requests = 0;
    const parent = overlay._parentActor, original = parent.queue_relayout.bind(parent);
    parent.queue_relayout = () => { requests++; original(); };
    overlay._onStyleChanged(); overlay._onStyleChanged();
    assert.equal(requests, 0);
    const node = overlay.titleLabel.get_theme_node.bind(overlay.titleLabel);
    overlay.titleLabel.get_theme_node = () => ({ ...node(), get_font: () => ({ to_string: () => 'Sans 18' }) });
    overlay._onStyleChanged(); assert.equal(requests, 1);
    r.shell.ui_scale = 2;
    overlay._onStyleChanged(); assert.equal(requests, 2);
    finish(r);
});

test('ordinary Overview activations avoid diagnostic log writes', () => {
    const r = openCatalog();
    const logs = [];
    r.shell.log = message => logs.push(message);
    r.overview.hide(); r.advance(500);
    r.main.overview.toggle(); r.advance(600);
    r.main.overview.toggle(); r.advance(500);
    assert.deepEqual(logs, []);
    finish(r);
});

console.log(`Fluidity regressions: ${failed ? 'FAIL' : 'PASS'} (${passed} passed, ${failed} failed; simulated runtime, not native FPS)`);
if (failed) process.exitCode = 1;
