'use strict';
const assert = require('node:assert/strict');
const A = require('./access');
const fs = require('node:fs');
const vm = require('node:vm');
const { createRuntime } = require('./runtime-harness');
const { configureWindows } = require('./fluidity-fixture');

let passed = 0;
function test(name, callback) {
    callback();
    passed++;
    console.log('PASS ' + name);
}
function connections(r) {
    return [r.main.overview, r.shell.display, r.shell.window_manager,
        r.shell.workspace_manager, ...r.workspaceSet, ...r.windowActors,
        ...r.windowActors.map(actor => actor.meta_window)]
        .map(emitter => emitter._handlers.size);
}
function fixture() {
    const r = createRuntime();
    configureWindows(r, 4, 2);
    r.main.layoutManager.monitors.push({ x: 1366, y: 0, width: 1280, height: 720 });
    r.modules.extension.enable();
    r.overview = A.overview(r);
    r.baseline = connections(r);
    r.themeBindings = A.state(r, 'bindings.size');
    return r;
}
function assertRolledBack(r) {
    assert.equal(r.modalCount, 0, 'failed opening must release input immediately');
    assert.equal(r.overview.visible, false);
    assert.equal(r.overview.animationInProgress, false);
    assert.equal(r.overview._shown, false);
    assert.equal(r.overview._group.visible, false);
    assert.equal(r.overview._group.children.length, 0, 'no partial scene retained');
    assert.equal(A.state(r, 'liveClones.size'), 0);
    assert.equal(A.state(r, 'bindings.size'), r.themeBindings);
    assert.deepEqual(connections(r), r.baseline, 'external signal leak before disable');
    for (const actor of r.windowActors)
        assert.equal(actor.meta_window._delegate ?? null, null);
    r.advance(2000);
    assert.equal(r.timers.size, 0);
    assert.equal(r.stage._handlers.size, 0);
    // The shared catalog keeps one bounded session subscription until disable
    // (the app-usage history holds its own, also released on disable).
    assert.ok([...r.appSystem._handlers.values()].filter(h => h.name === 'installed-changed').length <= 1);
    assert.deepEqual(r.errors, []);
}
function retryAndFinish(r) {
    r.main.overview.show();
    r.advance(1000);
    assert.equal(r.overview.visible, true, 'same enabled instance must recover');
    r.main.overview.hide();
    r.advance(1000);
    r.modules.extension.disable();
    r.advance(1000);
    assert.equal(r.modalCount, 0);
    assert.equal(r.shell.overlay_group.children.length, 0);
    assert.equal(A.state(r, 'liveClones.size'), 0);
    assert.equal(r.timers.size, 0);
    assert.equal(r.stage._handlers.size, 0);
    assert.equal(r.shell.display._handlers.size, 0);
    assert.equal(r.shell.window_manager._handlers.size, 0);
    assert.equal(r.shell.workspace_manager._handlers.size, 0);
    assert.equal(r.appSystem._handlers.size, 0);
    assert.deepEqual(r.errors, []);
}

test('a failing native clone helper degrades one preview instead of aborting the opening', () => {
    const r = fixture();
    const helper = r.imports.misc.windowUtils.createWindowClone;
    const fault = new Error('second clone creation failed');
    const attempts = [];
    let calls = 0;
    r.imports.misc.windowUtils.createWindowClone = (...args) => {
        calls++;
        // Fail both the transient-inclusive call and its fallback for one window.
        if (calls === 2 || calls === 3) {
            attempts.push(args[3]);
            throw fault;
        }
        return helper(...args);
    };
    r.main.overview.show();
    r.advance(1000);
    assert.deepEqual(attempts, [true, false], 'retries the window alone before giving up');
    assert.equal(r.overview.visible, true, 'one broken preview must not abort the Overview');
    assert.equal(r.overview.workspacesView._workspaces[0]._monitors[0]._windows.length, 2);
    r.imports.misc.windowUtils.createWindowClone = helper;
    r.main.overview.hide();
    r.advance(1000);
    assert.deepEqual(r.errors, []);
    retryAndFinish(r);
});

test('a failed inactive preview load rolls back its clones and can be retried', () => {
    const r = fixture();
    r.main.overview.show();
    r.advance(1000);
    const workspace = r.overview.workspacesView._workspaces[1];
    const before = connections(r);
    const create = r.imports.ui.dnd.makeDraggable;
    const fault = new Error('inactive clone construction failed');
    let calls = 0;
    r.imports.ui.dnd.makeDraggable = (...args) => {
        if (++calls === 2) throw fault;
        return create(...args);
    };
    assert.throws(() => workspace.ensureMaterialized(), error => error === fault);
    assert.equal(workspace.isDeferred(), true);
    assert.equal(workspace._monitors[0]._windows.length, 0);
    assert.deepEqual(connections(r), before);
    r.imports.ui.dnd.makeDraggable = create;
    r.workspaceSet[1].activate();
    assert.equal(workspace.isDeferred(), false);
    assert.equal(workspace._monitors[0]._windows.length, 2);
    retryAndFinish(r);
});

test('native window signal failure releases signals acquired earlier by a clone', () => {
    const r = fixture();
    const win = r.windowActors[2].meta_window;
    const connect = win.connect;
    const fault = new Error('window workspace signal failed');
    win.connect = function(name, ...args) {
        if (name === 'workspace-changed') throw fault;
        return connect.call(this, name, ...args);
    };
    assert.throws(() => r.main.overview.show(), error => error === fault);
    assertRolledBack(r);
    win.connect = connect;
    retryAndFinish(r);
});

test('failed native draggable creation releases the partially connected clone', () => {
    const r = fixture();
    const create = r.imports.ui.dnd.makeDraggable;
    const fault = new Error('native draggable creation failed');
    let calls = 0;
    r.imports.ui.dnd.makeDraggable = (...args) => {
        if (++calls === 2) throw fault;
        return create(...args);
    };
    assert.throws(() => r.main.overview.show(), error => error === fault);
    assertRolledBack(r);
    r.imports.ui.dnd.makeDraggable = create;
    retryAndFinish(r);
});

test('partial overlay releases title and attention signals before its clone is discarded', () => {
    const r = fixture();
    const bind = A.symbol(r, 'bind');
    const fault = new Error('second overlay theme failed');
    let calls = 0;
    A.owner(r, 'bind').bind = (...args) => {
        if (args[1] === 'captionTitle' && ++calls === 2) throw fault;
        return bind(...args);
    };
    assert.throws(() => r.main.overview.show(), error => error === fault);
    assertRolledBack(r);
    A.owner(r, 'bind').bind = bind;
    retryAndFinish(r);
});

test('a monitor failing after construction is owned before geometry is assigned', () => {
    const r = fixture();
    const prototype = A.symbol(r, 'WorkspaceMonitor').prototype;
    const geometry = prototype.setGeometry;
    const fault = new Error('second monitor geometry failed');
    prototype.setGeometry = function(...args) {
        geometry.apply(this, args);
        if (this.monitorIndex === 1) throw fault;
    };
    assert.throws(() => r.main.overview.show(), error => error === fault);
    assertRolledBack(r);
    prototype.setGeometry = geometry;
    retryAndFinish(r);
});

test('a later workspace failure also releases earlier complete workspaces', () => {
    const r = fixture();
    const prototype = A.symbol(r, 'Workspace').prototype;
    const init = prototype._init;
    const fault = new Error('second workspace failed');
    prototype._init = function(...args) {
        init.apply(this, args);
        if (this.metaWorkspace.index() === 1) throw fault;
    };
    assert.throws(() => r.main.overview.show(), error => error === fault);
    assertRolledBack(r);
    prototype._init = init;
    retryAndFinish(r);
});

test('failure while subscribing to topology releases preceding native subscriptions', () => {
    const r = fixture();
    const manager = r.shell.workspace_manager;
    const connect = manager.connect;
    const fault = new Error('topology subscription failed');
    manager.connect = function(name, ...args) {
        if (name === 'notify::n-workspaces') throw fault;
        return connect.call(this, name, ...args);
    };
    assert.throws(() => r.main.overview.show(), error => error === fault);
    assertRolledBack(r);
    manager.connect = connect;
    retryAndFinish(r);
});

test('late opening failure restores desktop input and discards the published scene', () => {
    const r = fixture();
    const enter = r.main.panelManager.enterOverviewMode;
    const fault = new Error('panel integration failed');
    r.main.panelManager.enterOverviewMode = () => { throw fault; };
    assert.throws(() => r.main.overview.show(), error => error === fault);
    assertRolledBack(r);
    r.main.panelManager.enterOverviewMode = enter;
    retryAndFinish(r);
});

test('failed search card binding disposes its unpublished actor tree and theme bindings', () => {
    const r = fixture();
    const bind = A.symbol(r, 'bind');
    const fault = new Error('search card theme failed');
    A.owner(r, 'bind').bind = (...args) => {
        bind(...args);
        if (args[1] === 'card') throw fault;
    };
    assert.throws(() => r.main.overview.show(), error => error === fault);
    assertRolledBack(r);
    A.owner(r, 'bind').bind = bind;
    retryAndFinish(r);
});

test('a grid failing after catalog acquisition releases only its own subscriptions', () => {
    const r = fixture();
    const prototype = A.symbol(r, 'AppGrid').prototype;
    const load = prototype._loadApps;
    const fault = new Error('grid catalog setup failed');
    prototype._loadApps = function(...args) {
        load.apply(this, args);
        throw fault;
    };
    assert.throws(() => r.main.overview.showAppGrid(), error => error === fault);
    assertRolledBack(r);
    assert.equal([...r.appSystem._handlers.values()].filter(h => h.name === 'installed-changed').length, 1, 'shared catalog stays session-owned');
    prototype._loadApps = load;
    retryAndFinish(r);
});

test('failed Overview root construction restores enable hooks and allows enabling again', () => {
    const r = createRuntime();
    configureWindows(r, 2);
    const bind = A.symbol(r, 'bind');
    const fault = new Error('root theme binding failed');
    A.owner(r, 'bind').bind = (...args) => {
        bind(...args);
        if (args[1] === 'root') throw fault;
    };
    assert.throws(() => r.modules.extension.enable(), error => error === fault);
    r.advance(2000);
    assert.equal(r.shell.overlay_group.children.length, 0);
    assert.equal(A.state(r, 'bindings.size'), 0);
    assert.equal(A.state(r, 'liveClones.size'), 0);
    assert.equal(r.modalCount, 0);
    assert.equal(r.timers.size, 0);
    assert.equal(r.stage._handlers.size, 0);
    assert.equal(r.shell.display._handlers.size, 0);
    assert.deepEqual(r.errors, []);
    A.owner(r, 'bind').bind = bind;
    r.modules.extension.enable();
    r.overview = A.overview(r);
    retryAndFinish(r);
});

const helperPath = '/usr/share/cinnamon/js/misc/windowUtils.js';
if (fs.existsSync(helperPath)) {
    test('installed helper transient failure still opens and has no accumulation across three enable cycles', () => {
        const r = fixture();
        r.imports.gi.Clutter.Clone = r.Actor;
        r.main.wm.windowSeen = () => true;
        for (const actor of r.windowActors) {
            actor.width = 600;
            actor.height = 400;
            actor.meta_window.foreach_transient = () => {};
        }
        const helper = vm.createContext({ imports: r.imports, global: r.shell });
        vm.runInContext(fs.readFileSync(helperPath, 'utf8'), helper, { filename: helperPath });
        r.imports.misc.windowUtils.createWindowClone = helper.createWindowClone;
        r.windowActors[2].meta_window.foreach_transient = callback => callback({
            get_compositor_private: () => null
        });
        for (let cycle = 0; cycle < 3; cycle++) {
            // Cinnamon's helper throws on a transient without a compositor
            // actor; the preview falls back to the parent window alone.
            r.main.overview.show();
            r.advance(1000);
            assert.equal(r.overview.visible, true);
            const clone = r.overview.workspacesView._workspaces[0]._monitors[0]._windows
                .find(c => c.metaWindow === r.windowActors[2].meta_window);
            assert.ok(clone, 'the window with a broken transient keeps its preview');
            r.main.overview.hide();
            r.advance(1000);
            assert.equal(r.modalCount, 0);
            assert.equal(r.overview.visible, false);
            r.modules.extension.disable();
            r.advance(1000);
            assert.equal(r.shell.overlay_group.children.length, 0);
            if (cycle !== 2) {
                r.modules.extension.enable();
                r.overview = A.overview(r);
                r.baseline = connections(r);
                r.themeBindings = A.state(r, 'bindings.size');
            }
        }
        assert.equal(r.modalCount, 0);
        assert.equal(r.shell.display._handlers.size, 0);
        assert.equal(r.shell.window_manager._handlers.size, 0);
        assert.equal(r.shell.workspace_manager._handlers.size, 0);
        assert.deepEqual(r.errors, []);
    });
} else {
    console.log('SKIP installed WindowUtils helper (Cinnamon unavailable)');
}
console.log('Construction rollback regressions: ' + passed + ' passed');
