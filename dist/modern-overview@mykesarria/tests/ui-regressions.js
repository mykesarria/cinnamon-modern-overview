#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const A = require('./access');
const { createRuntime } = require('./runtime-harness');
let passed = 0;
function test(name, callback) { callback(); passed++; console.log('PASS ' + name); }

function assertClean(runtime) {
    assert.equal(runtime.modalCount, 0, 'modal keyboard grab');
    assert.equal(runtime.timers.size, 0, 'pending main-loop callbacks');
    assert.equal(runtime.shell.overlay_group.children.length, 0, 'overview actors');
    assert.equal(runtime.appSystem._handlers.size, 0, 'application catalog listeners');
    assert.equal(runtime.main.layoutManager._handlers.size, 0, 'monitor listeners');
    assert.equal(runtime.stage._handlers.size, 0, 'stage input listeners');
    assert.equal(runtime.shell.display._handlers.size, 0, 'display listeners');
    assert.equal(runtime.shell.window_manager._handlers.size, 0, 'workspace switch listeners');
    assert.equal(runtime.shell.workspace_manager._handlers.size, 0, 'workspace count listeners');
}

test('complete extension cycles release actors, grabs, timers and signals', () => {
    const r = createRuntime();
    const stock = r.main.overview;
    const stockToggle = stock.toggle;
    for (let cycle = 0; cycle < 12; cycle++) {
        r.modules.extension.enable();
        stock.toggle();
        // Alternate fully open and interrupted opening animations.
        if (cycle % 2) r.advance(600);
        r.modules.extension.disable();
        r.modules.extension.disable();
        r.advance(1000);
        assert.equal(r.main.overview, stock);
        assert.equal(stock.toggle, stockToggle);
        assertClean(r);
    }
    assert.deepEqual(r.errors, []);
});

test('stable-open native Overview action closes once without recursive hide routing', () => {
    const r = createRuntime();
    r.modules.extension.enable();
    r.main.overview.toggle();
    r.advance(600);
    const overview = A.overview(r);
    overview._activationController.cancel();
    let classifications = 0;
    overview._currentEventIsNativeOverviewAction = () => { classifications++; return true; };

    assert.doesNotThrow(() => overview.hide(),
        'native stable-open hide must not recurse through ActivationController');
    assert.equal(classifications, 1,
        'the physical Overview action should be classified exactly once');
    assert.equal(overview._shown, false,
        'the same action should begin the normal close immediately');

    r.advance(1000);
    r.modules.extension.disable();
    r.advance(1000);
    assertClean(r);
    assert.deepEqual(r.errors, []);
});

test('Apps, keyboard Tab and search can be interrupted by disable', () => {
    const r = createRuntime();
    r.modules.extension.enable();
    r.main.overview.toggle();
    r.advance(200);
    r.main.overview.toggle();
    r.advance(400);
    assert.equal(r.main.overview.isAppGridVisible, true);
    const overview = A.overview(r);
    overview.searchEntry.set_text('report');
    assert.equal(r.main.overview.isSearchVisible, false,
        'search surface mapping should be deferred while typing is still hot');
    r.advance(151);
    assert.equal(r.main.overview.isSearchVisible, true);
    overview._onStageCapturedKeyEvent(r.stage, {
        type: () => r.imports.gi.Clutter.EventType.KEY_PRESS,
        get_key_symbol: () => r.imports.gi.Clutter.KEY_Tab, get_flags: () => 0,
        get_state: () => 0
    });
    r.modules.extension.disable();
    r.advance(1000);
    assertClean(r);
    assert.deepEqual(r.errors, []);
});

test('failed enable rolls back panels and the partially created overview', () => {
    const r = createRuntime();
    r.main.layoutManager.connect = () => { throw new Error('injected monitor failure'); };
    assert.throws(() => r.modules.extension.enable(), /injected monitor failure/);
    assert.equal(Object.hasOwn(r.main.panelManager, 'enterOverviewMode'), false);
    assertClean(r);
    assert.deepEqual(r.errors, []);
});

test('teardown keeps the facade until views release their scroll adjustment', () => {
    const r = createRuntime();
    let stockAdjustmentWrites = 0;
    r.main.overview.setScrollAdjustment = () => { stockAdjustmentWrites++; };
    r.modules.extension.enable();
    r.main.overview.toggle();
    r.modules.extension.disable();
    r.advance(1000);
    assert.equal(stockAdjustmentWrites, 0);
    assertClean(r);
    assert.deepEqual(r.errors, []);
});

test('one failed view cleanup does not prevent other views from being released', () => {
    const r = createRuntime();
    r.modules.extension.enable();
    r.main.overview.toggle(); r.advance(600);
    const overview = A.overview(r);
    overview.showAppGrid(); r.advance(300);
    overview.searchEntry.set_text('report'); r.advance(420);
    const searchActor = overview.searchResultsPanel.actor;
    const cancellable = overview.searchResultsPanel._fileSearchCancellable;
    const grid = overview.appGrid;
    const dispose = grid.destroy.bind(grid);
    grid.destroy = () => { dispose(); throw new Error('injected app cleanup failure'); };
    r.modules.extension.disable(); r.advance(1000);
    while (r.io.length) r.io.shift()();
    assert.equal(searchActor.destroyed, true);
    assert.equal(cancellable.is_cancelled(), true);
    assertClean(r);
    assert.equal(r.errors.length, 1);
    assert.match(r.errors[0], /injected app cleanup failure/);
});

test('compatibility failures leave stock hooks intact', () => {
    const r = createRuntime();
    const stockToggle = r.main.overview.toggle;
    r.main.expo.visible = true;
    assert.throws(() => r.modules.extension.enable(), /Close Cinnamon Overview/);
    r.main.expo.visible = false;
    const pushModal = r.main.pushModal;
    r.main.pushModal = undefined;
    assert.throws(() => r.modules.extension.enable(), /shell APIs are unavailable/);
    r.main.pushModal = pushModal;
    assert.equal(r.main.overview.toggle, stockToggle);
    assert.equal(Object.hasOwn(r.main.panelManager, 'enterOverviewMode'), false);
    assertClean(r);
    r.modules.extension.enable();
    r.modules.extension.enable();
    assert.equal(r.io.length, 0, 'enable completes synchronously');
    assert.equal(r.shell.overlay_group.children.length, 1);
    r.modules.extension.disable();
    assertClean(r);
});

test('only the declared Cinnamon 6.6 and 6.8 series can install hooks', () => {
    for (const version of ['6.4.8', '6.60.0', '6.7.0', '6.80.0', '7.0.0']) {
        const r = createRuntime({version});
        assert.throws(() => r.modules.extension.enable(), /supports Cinnamon 6\.6\.x/);
        assertClean(r);
    }
    for (const version of ['6.6.9+gigi', '6.8.4+mint27']) {
        const r = createRuntime({version});
        r.modules.extension.enable();
        assert.equal(Object.hasOwn(r.main.panelManager, 'enterOverviewMode'), true);
        r.modules.extension.disable();
        assertClean(r);
    }
});

test('catalog invalidation has one owner and disconnects across reloads', () => {
    const r = createRuntime();
    for (let cycle = 0; cycle < 5; cycle++) {
        A.symbol(r, 'getAppCatalog')();
        A.symbol(r, 'getAppCatalog')();
        assert.equal(r.appSystem._handlers.size, 1);
        r.appSystem.emit('installed-changed');
        A.symbol(r, 'getAppCatalog')();
        assert.equal(r.appSystem._handlers.size, 1);
        A.symbol(r, 'releaseAppCatalog')();
        A.symbol(r, 'releaseAppCatalog')();
        assert.equal(r.appSystem._handlers.size, 0);
    }
});

test('application matching preserves accents, multiple terms and fuzzy names', () => {
    const r = createRuntime();
    const grid = r.modules.appSearch;
    const entries = [
        ['Calculadora', 'Cálculos científicos', 'math', 'calc.desktop'],
        ['Firefox', 'Navegador web', 'internet', 'firefox.desktop'],
        ['Visual Studio Code', 'Editor de código', 'development', 'code.desktop']
    ].map(args => ({ ...grid._buildAppSearchMetadata(...args), app: { get_n_windows: () => 0 } }));
    const names = query => Array.from(grid.findAppMatches(entries, query, 6), result => result.displayName);
    assert.deepEqual(names('calculos'), ['Calculadora']);
    assert.deepEqual(names('visual codigo'), ['Visual Studio Code']);
    assert.deepEqual(names('firefx'), ['Firefox']);
    assert.deepEqual(names('no-such-application'), []);
});

test('bounded app search has the same ranking as the full grid', () => {
    const grid = createRuntime().modules.appSearch;
    const entries = Array.from({ length: 80 }, (_, index) => {
        const title = index % 4 === 0 ? `Application ${index}`
            : index % 4 === 1 ? `Calculator ${index}`
            : index % 4 === 2 ? `App Tools ${index}`
            : `Utility ${index}`;
        return grid._buildAppSearchMetadata(title, 'Development tools',
            'utility', `sample-${index}.desktop`);
    });
    for (const query of ['app', 'application', 'calc', 'tools', 'utility',
        'develop', 'applcation', 'sample', 'missing']) {
        assert.deepEqual(grid.findAppMatches(entries, query, 6),
            grid.findAppMatches(entries, query, entries.length).slice(0, 6), query);
    }
});

test('calculator enforces precedence and rejects invalid or non-finite input', () => {
    const calc = A.symbol(createRuntime(), 'evaluateMathExpression');
    for (const [input, expected] of [
        ['2+3*4',14], ['(2+3)*4',20], ['2^3^2',512], ['-2^2',-4], ['2^-2',0.25],
        ['0.1+0.2',0.3], ['1/100000000000',1e-11], ['10^-320',1e-320],
        ['10^299',1e299], ['10^308',1e308], ['-0+0',0],
        ['1/0',null], ['2+(',null], ['2**3',null], ['process.exit()',null], ['9^9999',null]
    ]) assert.equal(calc(input), expected, input);
});

test('file path labels abbreviate only paths actually inside Home', () => {
    const r = createRuntime();
    const panel = new (A.symbol(r, 'SearchResults'))([], null, null);
    const labelText = actor => [actor.text || '',
        ...actor.get_children().flatMap(labelText)].join(' ');
    const inside = panel._makeFileRow({ path: '/test-home/report.txt',
        name: 'report.txt', isDirectory: false });
    const sibling = panel._makeFileRow({ path: '/test-home-backup/report.txt',
        name: 'report.txt', isDirectory: false });
    assert.match(labelText(inside), /~\/report\.txt/);
    assert.match(labelText(sibling), /\/test-home-backup\/report\.txt/);
    assert.doesNotMatch(labelText(sibling), /~\/backup/);
    panel.destroy();
    A.symbol(r, 'releaseAppCatalog')();
    assert.deepEqual(r.errors, []);
});

test('late asynchronous file results cannot update a destroyed search view', () => {
    const r = createRuntime();
    const view = new (A.symbol(r, 'SearchResults'))([], null, null);
    view.search('report');
    r.advance(240);
    assert.equal(r.io.length, 1);
    const cancellable = view._fileSearchCancellable;
    view.destroy();
    assert.equal(cancellable.is_cancelled(), true);
    assert.doesNotThrow(() => { while (r.io.length) r.io.shift()(); });
    assert.equal(view.actor.destroyed, true);
    assert.equal(r.timers.size, 0);
    assert.deepEqual(r.errors, []);
    A.symbol(r, 'releaseAppCatalog')();
});

test('new queries invalidate older asynchronous file searches', () => {
    const r = createRuntime();
    const view = new (A.symbol(r, 'SearchResults'))([], null, null);
    view.search('report'); r.advance(240);
    const old = view._fileSearchCancellable;
    view.search('notes'); r.advance(240);
    assert.equal(old.is_cancelled(), true);
    assert.notEqual(view._fileSearchCancellable, old);
    assert.doesNotThrow(() => { while (r.io.length) r.io.shift()(); });
    assert.equal(view._lastQuery, 'notes');
    view.destroy(); A.symbol(r, 'releaseAppCatalog')();
    assert.equal(r.timers.size, 0);
});

test('workspace adjustment remains finite and clamps out-of-range indexes', () => {
    const r = createRuntime();
    r.modules.extension.enable();
    r.main.overview.toggle();
    const view = A.overview(r).workspacesView;
    for (const value of [NaN, Infinity, -Infinity, 'not-a-number']) {
        assert.equal(view._setScrollAdjustmentValue(value, 'test'), true);
        assert.equal(view._scrollAdjustment.value, 0);
    }
    assert.equal(view._setScrollAdjustmentValue(99, 'test'), true);
    assert.equal(view._scrollAdjustment.value, 0);
    r.modules.extension.disable(); r.advance(1000);
    assertClean(r);
});

test('window positioning delegates to each workspace monitor', () => {
    const r = createRuntime();
    const workspace = Object.create(A.symbol(r, 'Workspace').prototype);
    const received = [];
    workspace._monitors = [0, 1].map(index => ({ positionWindows: flags => received.push([index, flags]) }));
    workspace.positionWindows(A.symbol(r, 'WindowPositionFlags').ANIMATE);
    assert.deepEqual(received, [[0,2],[1,2]]);
});

test('destroyed workspace monitors cancel deferred window moves', () => {
    const r = createRuntime();
    const workspace = new (A.symbol(r, 'Workspace'))(r.workspace, { connect: () => 1, disconnect() {}, emit() {} });
    const monitor = workspace._monitors[0];
    let moved = false;
    monitor._queueIdle(() => { moved = true; });
    monitor.destroy();
    r.advance(0);
    assert.equal(moved, false);
    assert.equal(monitor._idleIds.size, 0);
    workspace.destroy();
});

test('destroyed window previews release overlays and deferred dialog activation', () => {
    const r = createRuntime();
    r.imports.misc.windowUtils.createWindowClone = () => [{ actor: new r.Actor(), x: 20, y: 30 }];
    r.imports.ui.dnd.makeDraggable = actor => {
        const draggable = new r.Emitter();
        actor.connect('destroy', () => draggable.disconnectAll());
        return draggable;
    };
    const window = Object.assign(new r.Emitter(), {
        title: 'Document', get_stable_sequence: () => 1,
        get_frame_rect: () => ({ x: 20, y: 30, width: 640, height: 480 }),
        get_workspace: () => r.workspace, delete() {}
    });
    const realWindow = new r.Actor();
    realWindow.meta_window = window; realWindow.queue_redraw = () => {};
    const clone = new (A.symbol(r, 'WindowClone'))(realWindow, { _showWindowOverlay() {} });
    const parent = new r.Actor();
    const overlay = new (A.symbol(r, 'WindowOverlay'))(clone, parent);
    clone.overlay = overlay;
    const captionIcon = overlay.caption.get_children()[0];
    assert.equal(captionIcon.icon_size, 32, 'window identity uses a stable 32 px logical app-icon size');
    assert.equal(overlay.caption.vertical, true, 'window identity stacks icon above the title');
    assert.equal(overlay.titleLabel.style_class, 'cmo-window-title');
    assert.ok(overlay.caption.get_children()[1].contains(overlay.titleLabel));
    window.emit('notify::title');
    overlay.setSelected(true);
    clone.closeWindow();
    const dialogActor = new r.Actor();
    r.shell.display.emit('window-created', { get_transient_for: () => window, get_compositor_private: () => dialogActor });
    dialogActor.emit('show');
    clone.destroy(); clone.destroy();
    assert.equal(dialogActor._handlers.size, 0);
    assert.equal(r.timers.size, 0);
    r.advance(1000);
    assert.equal(window._handlers.size, 0);
    assert.equal(realWindow._handlers.size, 0);
    assert.equal(r.workspace._handlers.size, 0);
    assert.equal(r.shell.display._handlers.size, 0);
    assert.equal(parent.children.length, 0);
    assert.equal(window._delegate ?? null, null);
    assert.doesNotThrow(() => overlay.setSelected(true));
    assert.deepEqual(r.errors, []);
});

test('window identity keeps a one-line centered title and remains bounded after live title changes', () => {
    const r = createRuntime();
    r.imports.misc.windowUtils.createWindowClone = () => [{ actor: new r.Actor(), x: 0, y: 0 }];
    const window = Object.assign(new r.Emitter(), {
        title: 'Short title',
        get_stable_sequence: () => 2,
        get_frame_rect: () => ({ x: 0, y: 0, width: 800, height: 600 }),
        get_workspace: () => r.workspace, delete() {}
    });
    const realWindow = new r.Actor();
    realWindow.meta_window = window; realWindow.queue_redraw = () => {};
    const container = { _showWindowOverlay() {} };
    const clone = new (A.symbol(r, 'WindowClone'))(realWindow, container);
    const parent = new r.Actor();
    const overlay = new (A.symbol(r, 'WindowOverlay'))(clone, parent);
    clone.overlay = overlay;

    const { appIcon: icon, titleLabel: title } = overlay;
    assert.equal(icon.icon_size, 32);
    assert.equal(icon.x_align, r.imports.gi.Clutter.ActorAlign.CENTER);
    assert.equal(title.x_align, r.imports.gi.Clutter.ActorAlign.CENTER);
    overlay.updatePositions(100, 80, 420, 260, 180);
    assert.ok(overlay.caption.width <= 180, 'identity width is capped by the window slot');
    assert.ok(overlay.titleLabel.width <= 180, 'title surface itself is capped so it cannot spill into another preview');
    assert.equal(Number.isInteger(overlay.caption.x), true);
    assert.equal(Number.isInteger(overlay.caption.y), true);
    const bottomChrome = overlay.chromeHeights()[1];
    assert.ok(bottomChrome >= 66,
        'window slots reserve icon + title + preview gap + row clearance before positioning previews');
    assert.ok(bottomChrome > overlay._captionPreferredHeight(),
        'row reservation includes clearance below the visible title surface');

    window.title = 'A deliberately very long window title that must remain a single ellipsized line';
    window.emit('notify::title');
    assert.equal(title.text, window.title, 'live title changes update the existing label instead of rebuilding the overlay');
    overlay.updatePositions(100, 80, 420, 260, 180);
    assert.ok(overlay.caption.width <= 180);
    assert.ok(overlay.titleLabel.width <= 180);
    clone.destroy();
    assert.equal(parent.children.length, 0);
    assert.deepEqual(r.errors, []);
});

test('window close target uses stable corner geometry and remains clickable after a theme change', () => {
    const r = createRuntime();
    r.imports.misc.windowUtils.createWindowClone = () => [{ actor: new r.Actor(), x: 0, y: 0 }];
    r.imports.ui.dnd.makeDraggable = () => new r.Emitter();
    let deletions = 0, refreshes = 0;
    const window = Object.assign(new r.Emitter(), {
        title: 'Document', get_stable_sequence: () => 3,
        get_frame_rect: () => ({ x: 0, y: 0, width: 800, height: 600 }),
        get_workspace: () => r.workspace, delete() { deletions++; }
    });
    const realWindow = new r.Actor();
    realWindow.meta_window = window; realWindow.queue_redraw = () => {};
    const container = { _showWindowOverlay() { refreshes++; } };
    const clone = new (A.symbol(r, 'WindowClone'))(realWindow, container);
    const parent = new r.Actor();
    const overlay = new (A.symbol(r, 'WindowOverlay'))(clone, parent);
    clone.overlay = overlay;
    overlay.closeButton.width = 0; overlay.closeButton.height = 0;
    overlay.closeButton.get_preferred_width = () => [0, 0];
    overlay.closeButton.get_preferred_height = () => [0, 0];
    overlay.updatePositions(100, 80, 420, 260, 180);
    assert.deepEqual(overlay.closeButton.get_size(), [32, 32]);
    assert.deepEqual(overlay.closeButton.get_position(), [504, 64]);
    assert.ok(overlay.chromeWidths()[0] >= 16);
    overlay.setSelected(true);
    assert.equal(overlay.closeButton.reactive, true);
    overlay.closeButton.emit('clicked');
    assert.equal(deletions, 1);
    overlay.setSelected(false);
    assert.equal(overlay.closeButton.reactive, false);
    overlay.closeButton.emit('style-changed');
    r.advance(0);
    assert.equal(clone._overlayPreparedGeneration, -1);
    assert.equal(refreshes, 1);
    clone.destroy(); r.advance(100);
    assert.equal(r.timers.size, 0);
    assert.deepEqual(r.errors, []);
});

test('window context menu uses the native popup and releases source handlers', () => {
    const r = createRuntime();
    const source = new r.Actor();
    const window = { minimized: false, get_monitor: () => 0, is_on_all_workspaces: () => false,
        get_workspace: () => r.workspace, get_maximized: () => 0 };
    let closed = 0;
    const menu = new (A.symbol(r, 'WindowContextMenu'))(source, window, () => { closed++; });
    assert.equal(source._handlers.size, 2);
    source.emit('key-press-event', { get_key_symbol: () => r.imports.gi.Clutter.KEY_space });
    assert.equal(menu.isOpen, true);
    source.emit('key-press-event', { get_key_symbol: () => r.imports.gi.Clutter.KEY_Escape });
    assert.equal(menu.actor.destroyed, true);
    assert.equal(source._handlers.size, 0);
    menu.destroy();
    assert.equal(closed, 1);
});

test('window menu minimizes and restores through zero-argument native APIs', () => {
    const r = createRuntime(), source = new r.Actor();
    const calls = [];
    const window = { minimized: false, get_monitor: () => 0, is_on_all_workspaces: () => false,
        get_workspace: () => r.workspace, get_maximized: () => 0,
        minimize(...args) { assert.equal(args.length, 0); calls.push('minimize'); this.minimized = true; },
        unminimize(...args) { assert.equal(args.length, 0); calls.push('unminimize'); this.minimized = false; } };
    const menu = new (A.symbol(r, 'WindowContextMenu'))(source, window, () => {});
    menu.itemMinimizeWindow.emit('activate');
    menu.itemMinimizeWindow.emit('activate');
    assert.deepEqual(calls, ['minimize', 'unminimize']);
    menu.destroy();
    source.destroy();
    assertClean(r);
});

test('text is measured with its own font on the first visit, before anything is mapped', () => {
    // St resolves the style of an unmapped label late: until then it asks for
    // the height of the default font (68px rows shrank to 56px on the next key).
    const r = createRuntime({ apps: [{ id: 'a.desktop', name: 'Alpha' }] });
    const { Label } = r.imports.gi.St, native = Label.prototype.get_preferred_height;
    Label.prototype.get_preferred_height = function () {
        const [height] = native.call(this);
        return this.styleEnsured ? [height, height] : [height + 12, height + 12];
    };
    r.modules.extension.enable();
    const o = A.overview(r);
    o.show(); r.advance(1200);
    for (const button of [o._workspaceViewButton, o._appsViewButton])
        assert.ok(button.get_first_child().styleEnsured, 'the switcher is measured styled');
    o.searchEntry.set_text('alp'); r.advance(600);
    const panel = o.searchResultsPanel, row = panel._resultButtons[0];
    const descendantsOf = actor => [actor, ...actor.children.flatMap(descendantsOf)];
    const labels = descendantsOf(row).filter(item => item instanceof Label);
    assert.ok(labels.length);
    row.mapped = false;
    for (const label of labels) label.styleEnsured = 0;
    const section = [...panel._sections.values()][0].actor, heading = descendantsOf(section).find(item => item.style_class === 'cmo-heading');
    section.mapped = false; heading.styleEnsured = 0;
    panel._syncAdaptiveHeight();
    for (const label of [...labels, heading]) assert.ok(label.styleEnsured, 'rows and headings are measured styled');
    o.hide(); r.advance(800);
    r.modules.extension.disable(); r.advance(1000);
    assert.deepEqual(r.errors, []);
});

console.log(`UI and lifecycle regressions: PASS (${passed} scenarios; simulated Cinnamon runtime)`);
