'use strict';
const assert = require('node:assert/strict');
const A = require('./access');
const fs = require('node:fs');
const vm = require('node:vm');
const { createRuntime } = require('./runtime-harness');
const { configureWindows } = require('./fluidity-fixture');

let passed = 0;
function test(name, callback) { callback(); passed++; console.log('PASS ' + name); }

function fixture(animations = true) {
    const r = createRuntime({extensionSettings: {'overview-animations': animations}});
    const modes = r.imports.gi.Cinnamon.StageInputMode;
    r.shell.stage_input_mode = modes.NORMAL;
    Object.assign(r.shell, {
        begin_modal: () => true, end_modal() {},
        set_stage_input_mode(mode) { this.stage_input_mode = mode; }
    });
    const mainPath = '/usr/share/cinnamon/js/ui/main.js';
    if (fs.existsSync(mainPath)) {
        const source = fs.readFileSync(mainPath, 'utf8');
        const start = source.indexOf('function _findModal(actor) {');
        const end = source.indexOf('\n/**\n * createLookingGlass:', start);
        assert.ok(start >= 0 && end > start, 'installed modal contract unavailable');
        const context = vm.createContext({global: r.shell, Meta: r.imports.gi.Meta,
            Cinnamon: r.imports.gi.Cinnamon, layoutManager: r.main.layoutManager,
            log() {}, modalCount: 0, modalActorFocusStack: []});
        vm.runInContext(source.slice(start, end), context, {filename: mainPath});
        r.main.pushModal = context.pushModal;
        r.main.popModal = context.popModal;
        Object.defineProperty(r.main, 'modalCount', {get: () => context.modalCount});
    } else {
        // Preserve native input-mode semantics even when Cinnamon is absent.
        const push = r.main.pushModal, pop = r.main.popModal;
        r.main.pushModal = actor => {
            const grabbed = push(actor);
            if (grabbed) r.shell.stage_input_mode = modes.FULLSCREEN;
            return grabbed;
        };
        r.main.popModal = actor => {
            pop(actor);
            if (!r.main.modalCount) r.shell.stage_input_mode = modes.NORMAL;
        };
    }
    r.modules.extension.enable();
    r.overview = A.overview(r);
    return r;
}

function assertReleased(r) {
    r.advance(2000);
    assert.equal(r.main.modalCount, 0);
    assert.equal(r.shell.stage_input_mode, r.imports.gi.Cinnamon.StageInputMode.NORMAL);
    assert.equal(r.shell.overlay_group.children.length, 0);
    assert.equal(r.stage._handlers.size, 0);
    assert.equal(r.timers.size, 0);
    assert.deepEqual(r.errors, []);
}

for (const phase of ['opening', 'open', 'closing', 'before desktop paint']) {
    test('disable completes native Overview signals during ' + phase, () => {
        const r = fixture();
        const stock = r.main.overview;
        const events = [];
        stock.connect('showing', () => events.push('showing'));
        stock.connect('hiding', () => events.push('hiding'));
        stock.connect('hidden', () => {
            assert.equal(stock.visible, false);
            assert.equal(r.main.modalCount, 0);
            events.push('hidden');
        });
        stock.show();
        if (phase !== 'opening') r.advance(1000);
        if (phase === 'closing' || phase === 'before desktop paint') stock.hide();
        if (phase === 'before desktop paint') {
            r.advance(210);
            assert.equal(stock.visible, false);
            assert.ok(r.overview._panelReleaseFallbackId);
        }
        r.modules.extension.disable();
        assert.deepEqual(events, ['showing', 'hiding', 'hidden']);
        r.stage.emit('after-paint');
        assertReleased(r);
        assert.deepEqual(events, ['showing', 'hiding', 'hidden']);
    });
}

test('closing hands the desktop back right after the last frame, not inside it', () => {
    // Muffin ignores a plain redraw asked for while it emits after-paint, so a
    // panel hidden there stays painted over a fullscreen window.
    const r = fixture();
    const stock = r.main.overview;
    let painting = false;
    const inside = [], after = [];
    const note = what => (painting ? inside : after).push(what);
    stock.connect('hidden', () => note('hidden'));
    const pop = r.main.popModal;
    r.main.popModal = (...args) => { note('popModal'); return pop(...args); };
    stock.show(); r.advance(1000); stock.hide(); r.advance(210);
    assert.equal(stock.visible, false);
    assert.deepEqual(after, [], 'the release waits for a painted desktop');
    painting = true; r.stage.emit('after-paint'); painting = false;
    assert.deepEqual(inside, [], 'the shell changed inside the frame');
    r.advance(0);
    assert.deepEqual(after, ['popModal', 'hidden']);
    assert.equal(r.main.modalCount, 0);
    // Reopening, or disabling, between the frame and the release cancels it.
    for (const action of ['reopen', 'disable']) {
        after.length = 0;
        if (action === 'disable') { stock.show(); r.advance(1000); }
        else stock.show(), r.advance(1000);
        stock.hide(); r.advance(210); r.stage.emit('after-paint');
        if (action === 'reopen') {
            stock.show(); r.advance(1000);
            assert.deepEqual(after, []); assert.equal(r.main.modalCount, 1);
            stock.hide(); r.advance(1000);
        } else {
            r.modules.extension.disable(); r.advance(0);
            assert.deepEqual(after, ['popModal', 'hidden']);
        }
    }
    assertReleased(r);
});

test('a session without a single monitor refuses Overview quietly', () => {
    // The lid is closed and the cable is out: Cinnamon has no primary monitor.
    const r = fixture(), layout = r.main.layoutManager;
    const { monitors, primaryMonitor } = layout, overview = A.overview(r);
    const lose = () => { layout.monitors = []; layout.primaryMonitor = undefined; };
    const regain = () => { layout.monitors = monitors; layout.primaryMonitor = primaryMonitor; };
    lose();
    for (const ask of ['show', 'showAppGrid', 'toggleAppsLauncher', 'showTemporarily', 'toggle']) {
        if (typeof r.main.overview[ask] !== 'function') continue;
        assert.doesNotThrow(() => r.main.overview[ask](), ask);
        r.advance(400);
        assert.equal(overview.visible, false, ask);
        assert.equal(r.main.modalCount, 0, ask + ' kept the input');
        assert.equal(overview._shownTemporarily, false, ask);
    }
    regain();
    r.main.overview.show(); r.advance(1000);
    assert.equal(overview.visible, true);
    lose();
    assert.doesNotThrow(() => r.main.overview.showAppGrid());
    regain(); r.main.overview.hide(); r.advance(1000);
    r.modules.extension.disable();
    assertReleased(r);
});

for (const [name, leave] of [
    ['Applications', r => r.main.overview.showAppGrid()],
    ['Search', (r, overview) => { overview.searchEntry.grab_key_focus(); overview.searchEntry.set_text('app'); }]
]) {
    test('leaving Windows for ' + name + ' right after a monitor went away uses the rebuilt view', () => {
        // The request can come before the queued monitor layout, which then
        // rebuilds the window view in the middle of the change of view.
        const r = fixture(), layout = r.main.layoutManager, overview = A.overview(r);
        const first = layout.monitors[0];
        const second = { ...first, x: first.x + first.width, index: 1 };
        layout.monitors = [first, second];
        r.main.overview.show(); r.advance(1000);
        const old = overview.workspacesView.actor;
        const used = [];
        layout.monitors = [first]; layout.emit('monitors-changed');
        const destroy = old.destroy;
        old.destroy = function () {
            destroy.call(this);
            for (const method of ['remove_all_transitions', 'hide', 'show', 'ease'])
                this[method] = () => { used.push(method); };
        };
        leave(r, overview); r.advance(1000);
        assert.equal(old.destroyed, true, 'the window view was rebuilt');
        assert.deepEqual(used, [], 'the destroyed view was used');
        assert.equal(overview.workspacesView.actor.visible, false, 'the rebuilt view gives way');
        r.main.overview.hide(); r.advance(1000);
        r.modules.extension.disable();
        assertReleased(r);
    });
}

for (const modalFirst of [true, false]) {
    test('temporary Overview keeps dialog focus, modal first=' + modalFirst, () => {
        const r = fixture();
        const dialog = new r.Actor();
        r.main.uiGroup.add_actor(dialog);
        if (modalFirst) r.main.pushModal(dialog);
        r.main.overview.showTemporarily();
        if (!modalFirst) r.main.pushModal(dialog);
        assert.equal(r.stage.get_key_focus(), dialog);
        r.advance(1000);
        assert.equal(r.stage.get_key_focus(), dialog);
        r.modules.extension.disable();
        assert.equal(r.stage.get_key_focus(), dialog);
        r.main.popModal(dialog);
        dialog.destroy();
        assertReleased(r);
    });
}

for (const animations of [true, false]) {
    for (const at of [0, 100, 1000]) {
        test('disable releases temporary input at ' + at + ' ms, animations=' + animations, () => {
            const r = fixture(animations);
            r.main.overview.showTemporarily();
            r.advance(at);
            assert.equal(r.main.modalCount, 0, 'temporary Overview uses fullscreen input without a modal');
            assert.equal(r.shell.stage_input_mode, r.imports.gi.Cinnamon.StageInputMode.FULLSCREEN);
            r.modules.extension.disable();
            assert.equal(r.shell.stage_input_mode, r.imports.gi.Cinnamon.StageInputMode.NORMAL,
                'return desktop input synchronously, including mid-animation');
            assertReleased(r);
        });
    }
}

for (const disable of [false, true]) {
    test('temporary ' + (disable ? 'disable' : 'close') + ' preserves a newer native modal', () => {
        const r = fixture();
        r.main.overview.showTemporarily();
        r.advance(1000);
        const dialog = new r.Actor();
        r.main.uiGroup.add_actor(dialog);
        r.main.pushModal(dialog);
        if (disable) r.modules.extension.disable();
        else r.main.overview.hideTemporarily();
        r.advance(1000);
        assert.equal(r.main.modalCount, 1);
        assert.equal(r.shell.stage_input_mode, r.imports.gi.Cinnamon.StageInputMode.FULLSCREEN,
            'only the remaining modal may restore normal input');
        r.main.popModal(dialog);
        dialog.destroy();
        if (!disable) r.modules.extension.disable();
        assertReleased(r);
    });
}

for (const at of [0, 100, 210]) {
    test('disable releases temporary input during closing at ' + at + ' ms', () => {
        const r = fixture();
        r.main.overview.showTemporarily();
        r.advance(1000);
        r.main.overview.hideTemporarily();
        r.advance(at);
        r.modules.extension.disable();
        assertReleased(r);
    });
}

test('disabling an unopened Overview preserves unrelated fullscreen input', () => {
    const r = fixture();
    r.shell.stage_input_mode = r.imports.gi.Cinnamon.StageInputMode.FULLSCREEN;
    r.modules.extension.disable();
    assert.equal(r.shell.stage_input_mode, r.imports.gi.Cinnamon.StageInputMode.FULLSCREEN);
    r.shell.stage_input_mode = r.imports.gi.Cinnamon.StageInputMode.NORMAL;
    assertReleased(r);
});

test('an old temporary-show callback cannot revive a disabled Overview', () => {
    const r = fixture();
    const oldOverview = r.overview;
    r.modules.extension.disable();
    assertReleased(r);
    oldOverview.showTemporarily();
    assert.equal(oldOverview._shownTemporarily, false);
    assertReleased(r);
    r.modules.extension.enable();
    r.main.overview.show();
    r.advance(1000);
    assert.equal(r.main.overview.visible, true);
    r.modules.extension.disable();
    assertReleased(r);
});

test('a failing hide transition restores modal input and cover pane instead of locking desktop', () => {
    const r = fixture();
    r.main.overview.show();
    r.advance(1000);
    assert.equal(r.main.modalCount, 1);
    r.overview._prepareHideTransition = () => { throw Error('simulated hide failure'); };
    assert.throws(() => r.main.overview.hide(), /simulated hide failure/);
    assert.equal(r.overview.visible, false);
    assert.equal(r.main.modalCount, 0);
    assert.equal(r.shell.stage_input_mode, r.imports.gi.Cinnamon.StageInputMode.NORMAL);
    r.modules.extension.disable();
    assertReleased(r);
});

test('cross-workspace window activation hides Overview even if native activateWindow returns early', () => {
    const r = fixture();
    configureWindows(r, 2, 2);
    r.main.overview.show();
    r.advance(1000);
    const target = r.overview.workspacesView._workspaces[1];
    target.ensureMaterialized();
    const monitor = target._monitors[0];
    const bgClone = monitor._windows[0];
    assert.ok(bgClone);
    monitor._onCloneActivated(bgClone, 1234);
    assert.equal(r.overview._hideInProgress || !r.overview.visible, true);
    r.advance(1000);
    assert.equal(r.overview.visible, false);
    r.modules.extension.disable();
    assertReleased(r);
});

function desktopFixture(animations = true) {
    const r = fixture(animations);
    r.modules.extension.disable();
    const calls = [];
    const getWindows = () => (r.windowActors || []).map(actor => actor.meta_window).filter(Boolean);
    const managerProto = {
        show_desktop(timestamp) {
            calls.push({ method: 'show_desktop', timestamp });
            for (const w of getWindows()) {
                if (w.minimized)
                    continue;
                w.minimized = true;
                w.showing_on_its_workspace = () => false;
            }
            this.emit('showing-desktop-changed');
        },
        toggle_desktop(timestamp) {
            calls.push({ method: 'toggle_desktop', timestamp });
            const windows = getWindows();
            const hasVisible = windows.some(w => !w.minimized);
            for (const w of windows) {
                w.minimized = hasVisible;
                w.showing_on_its_workspace = () => !hasVisible;
            }
            this.emit('showing-desktop-changed');
        }
    };
    Object.setPrototypeOf(managerProto, Object.getPrototypeOf(r.shell.workspace_manager));
    Object.setPrototypeOf(r.shell.workspace_manager, managerProto);
    r.modules.extension.enable();
    r.overview = A.overview(r);
    r.desktopCalls = calls;
    r.desktopProto = managerProto;
    r.getMetaWindows = getWindows;
    return r;
}

test('cornerbar toggle_desktop closes Overview cleanly on empty workspace and leaves desktop clear', () => {
    const r = desktopFixture(true);
    r.main.overview.show();
    r.advance(1000);
    assert.equal(r.main.overview.visible, true);
    assert.equal(r.main.modalCount, 1);

    r.shell.workspace_manager.toggle_desktop(4200);
    r.advance(1000);
    assert.equal(r.main.overview.visible, false);
    assert.equal(r.overview._shown, false);
    assert.equal(r.main.modalCount, 0);
    assert.deepEqual(r.desktopCalls, [{ method: 'show_desktop', timestamp: 4200 }]);

    // Once Overview is closed, cornerbar returns to native toggle_desktop behavior.
    r.shell.workspace_manager.toggle_desktop(4300);
    assert.deepEqual(r.desktopCalls, [
        { method: 'show_desktop', timestamp: 4200 },
        { method: 'toggle_desktop', timestamp: 4300 }
    ]);

    r.modules.extension.disable();
    assert.equal(Object.prototype.hasOwnProperty.call(r.shell.workspace_manager, 'toggle_desktop'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(r.shell.workspace_manager, 'show_desktop'), false);
    assert.equal(r.shell.workspace_manager.toggle_desktop, r.desktopProto.toggle_desktop);
    assert.equal(r.shell.workspace_manager._handlers.size, 0);
    assertReleased(r);
});

test('cornerbar toggle_desktop minimizes open windows and closes Overview to desktop', () => {
    const r = desktopFixture(true);
    configureWindows(r, 1, 2);
    r.main.overview.show();
    r.advance(1000);
    assert.equal(r.main.overview.visible, true);

    r.shell.workspace_manager.toggle_desktop(5100);
    assert.equal(r.getMetaWindows().every(w => w.minimized), true);
    r.advance(1000);
    assert.equal(r.main.overview.visible, false);
    assert.equal(r.main.modalCount, 0);

    // Even when windows were already minimized before opening Overview, Show Desktop
    // closes Overview to the desktop instead of unminimizing windows behind it.
    r.main.overview.showAppGrid();
    r.advance(1000);
    assert.equal(r.main.overview.visible, true);
    r.shell.workspace_manager.toggle_desktop(5200);
    r.advance(1000);
    assert.equal(r.main.overview.visible, false);
    assert.equal(r.getMetaWindows().every(w => w.minimized), true);

    r.modules.extension.disable();
    assert.equal(r.shell.workspace_manager._handlers.size, 0);
    assertReleased(r);
});

test('showing-desktop-changed and toggle_desktop during opening delay close/cancel Overview cleanly', () => {
    const r = desktopFixture(true);
    r.main.overview.show();
    r.advance(1000);
    r.shell.workspace_manager.emit('showing-desktop-changed');
    r.advance(1000);
    assert.equal(r.main.overview.visible, false);

    // Pending opening delay must also be cancelled when Show Desktop fires before reveal.
    r.extensionSettingsInstances.at(-1).setValue('overview-opening-delay', 120);
    r.main.overview.show();
    assert.equal(r.overview.isOpenOrPending(), true);
    r.shell.workspace_manager.toggle_desktop(6100);
    r.advance(1000);
    assert.equal(r.main.overview.visible, false);
    assert.equal(r.overview.isOpenOrPending(), false);

    r.modules.extension.disable();
    assert.equal(r.shell.workspace_manager._handlers.size, 0);
    assertReleased(r);
});

console.log('Overview general regressions: PASS (' + passed + ' scenarios)');
