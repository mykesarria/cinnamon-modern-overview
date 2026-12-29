#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const { openCatalog } = require('./performance-fixture');
let passed = 0, failed = 0;
function test(name, callback) {
    try { callback(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}
// The grid keeps its viewport plus one page on each side mounted.
function retainedButtons(grid) {
    const [first, last] = grid._retainedRowRange();
    return Math.max(0, last - first + 1) * grid._ncols;
}
function finish(r) {
    r.finish();
    assert.equal(r.timers.size, 0);
    assert.equal(r.modalCount, 0);
    assert.equal(r.stage._handlers.size, 0);
    assert.deepEqual(r.errors, []);
}
function gridRuntime() {
    const r = openCatalog();
    r.overview.showAppGrid(); r.advance(300);
    r.grid = r.overview.appGrid;
    r.adjustment = r.grid._scrollView.get_vscroll_bar().get_adjustment();
    r.adjustment.upper = 9000;
    r.scroll = value => { r.adjustment.value = value; r.adjustment.emit('notify::value'); r.advance(0); };
    return r;
}
function withWindows(r) {
    r.imports.misc.windowUtils.createWindowClone = () => [{ actor: new r.Actor(), x: 0, y: 0 }];
    r.imports.ui.dnd.makeDraggable = actor => {
        const drag = new r.Emitter();
        actor.connect('destroy', () => drag.disconnectAll());
        return drag;
    };
    r.shell.get_window_actors = () => windows;
    const windows = Array.from({ length: 12 }, (_, index) => {
        const actor = new r.Actor();
        const win = Object.assign(new r.Emitter(), {
            title: 'Window ' + index, minimized: false,
            get_frame_rect: () => ({ x: 0, y: 0, width: 600, height: 400 }),
            get_monitor: () => 0, get_workspace: () => r.workspace,
            get_stable_sequence: () => index, showing_on_its_workspace: () => true,
            is_on_all_workspaces: () => false, get_compositor_private: () => actor
        });
        actor.meta_window = win; actor.get_meta_window = () => win;
        return actor;
    });
}

test('a 600-app grid allocates only the retained window and reuses it on view switches', () => {
    const r = openCatalog();
    r.overview.showAppGrid(); r.advance(300);
    const grid = r.overview.appGrid;
    assert.equal(grid._buttons.length, 600, 'logical navigation must include the entire catalog');
    const mounted = grid._buttons.filter(Boolean).length;
    assert.ok(mounted < 600, 'first opening built the entire catalog');
    assert.ok(mounted <= retainedButtons(grid), 'mounted icons beyond the viewport and one page around it');
    assert.ok(grid._buttons.filter(Boolean).length >= 50, 'visible rows were left empty');
    const rendered = grid._buttons.filter(Boolean).slice();
    const opened = r.stats.created;
    for (let i = 0; i < 10; i++) {
        r.overview.showWorkspaces(); r.advance(300);
        r.overview.showAppGrid(); r.advance(300);
    }
    assert.equal(r.stats.created, opened);
    assert.deepEqual(grid._buttons.filter(Boolean), rendered);
    finish(r);
});

test('first Grid turn mounts visible rows and defers overscan until the first visible paint', () => {
    const r = openCatalog();
    r.overview.showAppGrid();
    const grid = r.overview.appGrid;
    const firstTurn = grid._populatedRowIndexes.size;
    assert.ok(firstTurn > 0, 'the first Grid frame must contain its visible rows');
    const viewport = grid._viewportAdjustment.page_size || grid.actor.height;
    const firstOutsideViewport = Math.ceil((Math.max(grid._rowHeight, viewport) - grid._edgeInset) /
        (grid._rowHeight + grid._rowGap));
    assert.ok(grid._gridRows[firstOutsideViewport], 'fixture needs a row beyond the viewport');
    for (let row = 0; row < firstOutsideViewport; row++)
        assert.ok(grid._populatedRowIndexes.has(row), 'visible row is ready for the first paint');
    assert.equal(grid._populatedRowIndexes.has(firstOutsideViewport), false,
        'a full row below the viewport belongs to overscan');
    grid.actor.emit('notify::mapped');
    r.advance(0);
    assert.equal(grid._populatedRowIndexes.size, firstTurn, 'idle cannot fill overscan before a paint');
    grid.actor.opacity = 0;
    r.stage.emit('after-paint'); r.advance(0);
    assert.equal(grid._populatedRowIndexes.size, firstTurn, 'a fully transparent paint does not start overscan');
    grid.actor.opacity = 255;
    r.stage.emit('after-paint'); r.advance(0);
    assert.ok(grid._populatedRowIndexes.size > firstTurn,
        'the visible paint releases the scroll overscan margin');
    finish(r);
});

test('scrolling releases offscreen icons while preserving keyboard and menu sources', () => {
    const r = gridRuntime();
    const focused = r.grid._buttons[0];
    focused.grab_key_focus();
    r.grid.openAppContextMenu(focused._overviewApp, focused);
    assert.equal(r.grid.isContextMenuOpen(), true);
    r.scroll(3500);
    assert.equal(focused.destroyed, false);
    assert.ok(r.grid._buttons.filter(Boolean).length < 120);
    // Native PopupMenuManager closes on focus leaving the popup/source.
    // Keep keyboard focus inside the menu while testing its pinned source.
    r.stage.set_key_focus(r.grid._contextMenu._menu.actor);
    r.scroll(4000);
    assert.equal(focused.destroyed, false, 'scrolling destroyed an open menu source');
    r.grid.closeContextMenu(false);
    // Native keynav dismissal returns focus to the source; explicitly unpin it.
    r.stage.set_key_focus(null);
    r.scroll(4500);
    assert.equal(focused.destroyed, true, 'an unpinned offscreen row remained allocated');
    r.scroll(0);
    assert.ok(r.grid._buttons[0] && r.grid._buttons[0] !== focused);
    finish(r);
});

test('rows near the viewport are mounted ahead while idle, so scrolling back rebuilds nothing', () => {
    const r = gridRuntime();
    const grid = r.grid;
    const stride = grid._rowHeight + grid._rowGap;
    const [first, last] = grid._visibleRowRange;
    const pageRows = last - first + 1;
    r.advance(400);
    for (let row = last + 1; row <= last + pageRows; row++)
        assert.ok(grid._populatedRowIndexes.has(row), 'idle mounted the next page, row ' + row);
    const created = r.stats.created;
    r.scroll(pageRows * stride);
    r.scroll(0);
    assert.equal(r.stats.created, created, 'one page down and back must not build icons');
    finish(r);
});

test('grid prefetch waits for scrolling to stop and for Overview animations to finish', () => {
    const r = gridRuntime();
    const grid = r.grid;
    r.advance(400);
    const stride = grid._rowHeight + grid._rowGap;
    r.scroll(20 * stride);
    const [, last] = grid._visibleRowRange;
    const mountedAfterScroll = grid._populatedRowIndexes.size;
    r.advance(100);
    assert.equal(grid._populatedRowIndexes.size, mountedAfterScroll, 'no prefetch while the wheel is still moving');
    assert.equal(grid._populatedRowIndexes.has(last + 1), false);
    r.main.overview.animationInProgress = true;
    r.advance(400);
    assert.equal(grid._populatedRowIndexes.has(last + 1), false, 'no prefetch during an Overview animation');
    r.main.overview.animationInProgress = false;
    r.advance(400);
    assert.ok(grid._populatedRowIndexes.has(last + 1), 'prefetch resumes once things are still');
    finish(r);
});

test('grid prefetch builds a slow row in slices, and whoever needs the row finishes it at once', () => {
    const r = gridRuntime();
    const grid = r.grid, GLib = r.imports.gi.GLib;
    r.advance(400);
    // Each button takes 3 ms; count how many one main-loop callback builds.
    let spent = 0, slice = 0, widest = 0, steps = 0, allowed = Infinity;
    const clock = GLib.get_monotonic_time, make = grid._makeButton, step = grid._prefetchRow;
    GLib.get_monotonic_time = () => clock() + spent * 1000;
    grid._makeButton = function (entry) { spent += 3; slice++; return make.call(this, entry); };
    grid._prefetchRow = function () {
        if (steps >= allowed) return;
        slice = 0; step.call(this);
        if (slice) steps++;
        widest = Math.max(widest, slice);
    };
    const stride = grid._rowHeight + grid._rowGap;
    r.scroll(20 * stride);
    r.advance(1000);
    const [first, last] = grid._visibleRowRange;
    assert.ok(steps > 1, 'the neighbouring rows were prefetched');
    assert.ok(widest >= 1 && widest <= 2, `one step built ${widest} buttons of 3 ms`);
    for (let i = first - 1; i <= last + 1; i++) {
        const row = grid._gridRows[i];
        assert.equal(row.populated, true);
        assert.deepEqual([...row.box.get_children()], [...grid._buttons.slice(row.start, row.end)], 'every button once, in order');
    }
    // Stop after one slice: the row is mounted in part.
    allowed = steps + 1;
    r.scroll(40 * stride);
    r.advance(1000);
    const index = grid._visibleRowRange[1] + 1, row = grid._gridRows[index];
    assert.equal(row.populated, false);
    assert.ok(row.box.get_children().length > 0 && row.box.get_children().length < grid._ncols);
    assert.equal(grid._focusButtonAt(row.end - 1), true, 'keyboard focus completes the row');
    assert.equal(row.populated, true);
    assert.deepEqual([...row.box.get_children()], [...grid._buttons.slice(row.start, row.end)]);
    // A row left in part and then scrolled away is released whole.
    r.stage.set_key_focus(null);
    allowed = steps + 1;
    r.scroll(20 * stride);
    r.advance(1000);
    const partial = grid._gridRows[grid._visibleRowRange[1] + 1];
    assert.ok(!partial.populated && partial.box.get_children().length > 0);
    r.scroll(50 * stride);
    assert.equal(partial.box.get_children().length, 0);
    assert.equal(grid._buttons[partial.start], null);
    GLib.get_monotonic_time = clock;
    finish(r);
});

test('End and Home focus unmounted app rows immediately without building intervening icons', () => {
    const r = gridRuntime();
    const first = r.grid._buttons[0];
    assert.equal(r.grid._buttons[599], null);
    assert.equal(r.grid._onButtonKeyPress(first, {
        get_key_symbol: () => r.imports.gi.Clutter.KEY_End, get_state: () => 0
    }), true);
    const last = r.grid._buttons[599];
    assert.equal(r.stage.get_key_focus(), last);
    assert.ok(r.grid._buttons.filter(Boolean).length <= retainedButtons(r.grid) + r.grid._ncols,
        'End built rows outside the retained window');
    r.advance(0);
    assert.ok(r.adjustment.value > 7000, 'End did not scroll to the reserved destination geometry');
    r.scroll(7600);
    assert.equal(r.grid._buttons[0], null);
    r.grid._onButtonKeyPress(last, {
        get_key_symbol: () => r.imports.gi.Clutter.KEY_Home, get_state: () => 0
    });
    assert.equal(r.stage.get_key_focus(), r.grid._buttons[0]);
    assert.ok(r.grid._buttons.filter(Boolean).length <= retainedButtons(r.grid) + r.grid._ncols,
        'Home built rows outside the retained window');
    r.advance(0);
    assert.ok(r.adjustment.value <= 18, 'Home did not reveal the first row');
    finish(r);
});

test('scaled theme spacing and taller labels preserve the correct visible rows', () => {
    const r = gridRuntime();
    r.grid._rowsBox.get_theme_node = () => ({ get_length: () => 24, get_padding: () => 36 });
    for (const button of r.grid._buttons.filter(Boolean)) button.get_preferred_height = () => [260, 260];
    const make = r.grid._makeButton.bind(r.grid);
    r.grid._makeButton = entry => {
        const button = make(entry);
        button.get_preferred_height = () => [260, 260];
        return button;
    };
    r.grid._rowsBox.emit('style-changed'); r.advance(0);
    r.stage.set_key_focus(null);
    r.adjustment.upper = 18000;
    r.scroll(36 + 50 * 284);
    assert.ok(r.grid._buttons[49 * r.grid._ncols], 'the adjacent row was lost after scaled spacing accumulated');
    assert.ok(r.grid._buttons[50 * r.grid._ncols], 'the viewport starts with a blank row');
    assert.ok(r.grid._buttons.filter(Boolean).length < 80);
    finish(r);
});

test('a hidden grid refreshes its viewport on return and cancels pending work on disable', () => {
    const r = gridRuntime();
    r.overview.showWorkspaces(); r.advance(300);
    r.scroll(3500);
    r.overview.showAppGrid(); r.advance(300);
    assert.ok(r.grid._buttons[270], 'returning to a scrolled hidden grid left a blank viewport');
    r.adjustment.emit('notify::value');
    r.adjustment.emit('notify::page-size');
    assert.ok(r.grid._viewportIdleId);
    finish(r);
    assert.equal(r.adjustment._handlers.size, 0);
});

test('consecutive text notifications build only the latest query and keep native editing focus', () => {
    const r = openCatalog();
    const panel = r.overview.searchResultsPanel;
    let builds = 0;
    const original = panel.search.bind(panel);
    panel.search = query => { builds++; return original(query); };
    r.overview._focusSearchEntry();
    for (const query of ['f', 'fi', 'fir', 'fire', 'firef', 'firefo', 'firefox'])
        r.overview.searchEntry.set_text(query);
    assert.equal(builds, 0);
    r.advance(99);
    assert.equal(builds, 0, 'typing burst should not reconcile results between keys');
    r.advance(2);
    assert.equal(builds, 1);
    assert.equal(panel._lastQuery, 'firefox');
    assert.equal(r.stage.get_key_focus(), r.overview.searchEntry.clutter_text);
    assert.equal(panel._selectedResult, panel._resultButtons[0]);
    finish(r);
});

test('first search enters only when its first synchronous results are ready', () => {
    const r = openCatalog();
    r.overview._focusSearchEntry();
    const text = ['g', 'go', 'goo', 'goog', 'googl', 'google'];
    for (const query of text) {
        r.overview.searchEntry.set_text(query);
        r.advance(90);
        assert.equal(r.overview._viewMode, 'workspaces',
            'mapping Search between physical key gaps can stall Clutter.Text');
        assert.equal(r.overview.searchResultsPanel.actor.visible, false,
            'the search card must stay hidden before rows are reconciled');
        assert.equal(r.stage.get_key_focus(), r.overview.searchEntry.clutter_text);
    }
    assert.equal(r.overview._searchViewPending, true);
    assert.equal(r.overview.workspacesView._windowOverlaysSuppressed, true,
        'window chrome should disappear on the first printable key');
    r.advance(9);
    assert.equal(r.overview._viewMode, 'workspaces');
    r.advance(2);
    assert.equal(r.overview.searchResultsPanel._lastQuery, 'google');
    assert.equal(r.overview._viewMode, 'search',
        'Search must commit in the same turn that the first rows become ready');
    assert.equal(r.overview.searchResultsPanel.actor.visible, true);
    assert.equal(r.overview.workspacesView.actor.visible, false,
        'window thumbnails must not crossfade behind ready Search results');
    assert.equal(r.stage.get_key_focus(), r.overview.searchEntry.clutter_text);
    finish(r);
});

test('Enter and arrow navigation flush the latest pending query before acting', () => {
    const r = openCatalog();
    const panel = r.overview.searchResultsPanel;
    const launched = [];
    r.entries[0].app.activate = () => launched.push('Firefox');
    r.overview._focusSearchEntry();
    r.overview.searchEntry.set_text('2+2');
    r.overview.searchEntry.set_text('firefox');
    assert.equal(panel.handleKey(r.imports.gi.Clutter.KEY_Down), true);
    assert.equal(panel._lastQuery, 'firefox');
    assert.equal(r.stage.get_key_focus(), panel._resultButtons[0]);
    r.overview.searchEntry.clutter_text.emit('activate');
    assert.deepEqual(launched, ['Firefox']);
    finish(r);

    const quick = openCatalog();
    const immediate = [];
    quick.entries[0].app.activate = () => immediate.push('Firefox');
    quick.overview.searchEntry.set_text('firefox');
    quick.overview.searchEntry.clutter_text.emit('activate');
    assert.deepEqual(immediate, ['Firefox'], 'Enter raced the idle and launched stale results');
    finish(quick);
});

test('search reuses matching app actors and bounds its cache across different queries', () => {
    const r = openCatalog();
    const panel = r.overview.searchResultsPanel;
    panel.search('f');
    const firefox = panel._resultButtons[0];
    const firefoxApp = [...panel._appRows].find(([, button]) => button === firefox)[0];
    for (const query of ['fi', 'fir', 'fire', 'firef', 'firefox']) {
        panel.search(query);
        assert.equal(panel._resultButtons[0], firefox);
        assert.equal(firefox.destroyed, false);
    }
    for (let index = 1; index < 30; index++) {
        panel.search('Application ' + String(index).padStart(4, '0'));
        assert.ok(panel._appRows.size <= 6);
        assert.ok(panel._spareAppRows.length <= 6, 'the row pool is bounded too');
        assert.ok([...panel._appRows.values()].every(button => panel.actor.contains(button)));
    }
    // The Firefox row is gone from the results: destroyed, or pooled and
    // rebound to another app (rows are reused across queries and sessions).
    assert.ok(!panel._appRows.has(firefoxApp));
    assert.ok(firefox.destroyed || !panel.actor.contains(firefox) ||
        [...panel._appRows.values()].includes(firefox));
    panel.search('');
    assert.equal(panel._appRows.size, 0);
    assert.ok(panel._spareAppRows.length <= 6);
    assert.equal(panel._rowStateUpdates.size, 0);
    finish(r);
});

test('typing and erasing back to the rendered query restarts cancelled local discovery', () => {
    const r = openCatalog();
    const panel = r.overview.searchResultsPanel;
    const started = [];
    panel._startFileSearch = query => started.push(query);
    panel.search('report');
    panel.queueSearch('reports');
    panel.queueSearch('report');
    r.advance(420);
    assert.deepEqual(started, ['report']);
    assert.equal(panel._lastQuery, 'report');
    assert.equal(panel._fileSearchPending, true);
    finish(r);
});

test('clearing or disabling before search rendering cancels all queued result work', () => {
    for (const clear of [true, false]) {
        const r = openCatalog();
        const panel = r.overview.searchResultsPanel;
        let builds = 0;
        panel.search = () => { builds++; };
        r.overview.searchEntry.set_text('firefox');
        if (clear) { r.overview.searchEntry.set_text(''); r.advance(0); }
        finish(r);
        assert.equal(builds, 0);
    }
});

test('hovering an already focused app does not restart its highlight animation', () => {
    const r = gridRuntime();
    const button = r.grid._buttons[0];
    button.grab_key_focus();
    const before = { ...r.stats };
    button.emit('enter-event'); button.emit('leave-event'); button.emit('key-focus-in');
    assert.equal(r.stats.eases, before.eases);
    assert.equal(r.stats.styles, before.styles);
    finish(r);
});

test('window resize bursts produce one layout and release it when disabled', () => {
    const r = openCatalog(0, undefined, withWindows);
    const monitor = r.overview.workspacesView._workspaces[0]._monitors[0];
    assert.equal(monitor._windows.length, 12);
    let layouts = 0;
    const original = monitor.positionWindows.bind(monitor);
    monitor.positionWindows = flags => { layouts++; original(flags); };
    for (const clone of monitor._windows)
        for (let i = 0; i < 3; i++) clone.emit('size-changed');
    assert.equal(layouts, 0);
    r.advance(0);
    assert.equal(layouts, 1);
    monitor._windows[0].emit('size-changed');
    finish(r);
    assert.equal(layouts, 1);
});

test('showing twelve window overlays refreshes keyboard selection once', () => {
    const r = openCatalog(0, undefined, withWindows);
    const workspace = r.overview.workspacesView._workspaces[0];
    let refreshed = 0;
    workspace.connect('focus-refresh-required', () => refreshed++);
    workspace.showWindowsOverlays();
    assert.equal(refreshed, 1);
    finish(r);
});

test('disabled native animations settle open, view changes and close without a visual timer', () => {
    const r = openCatalog(20, undefined, runtime => { runtime.main.animations_enabled = false; });
    r.overview.showAppGrid(); r.advance(0);
    assert.equal(r.overview.appGrid.actor.opacity, 255);
    assert.equal(r.overview.workspacesView.actor.visible, false);
    r.overview.hide(); r.advance(0);
    assert.equal(r.overview.visible, false);
    assert.equal(r.overview.animationInProgress, false);
    finish(r);
});

if (failed) {
    console.error(`Performance regressions: FAIL (${failed} failed, ${passed} passed)`);
    process.exitCode = 1;
} else console.log(`Performance regressions: PASS (${passed} scenarios; simulated Cinnamon runtime)`);
