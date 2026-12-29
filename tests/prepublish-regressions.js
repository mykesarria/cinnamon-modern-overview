#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const A = require('./access');
const { createRuntime } = require('./runtime-harness');
const { configureWindows } = require('./fluidity-fixture');

let passed = 0;
let failed = 0;
function test(name, callback) {
    try {
        callback();
        passed++;
        console.log('PASS ' + name);
    } catch (error) {
        failed++;
        console.error('FAIL ' + name + ': ' + error.stack);
    }
}

function finish(r) {
    r.modules.extension.disable();
    r.advance(1000);
    while (r.io.length) r.io.shift()();
    assert.equal(r.timers.size, 0);
    assert.equal(r.modalCount, 0);
    assert.equal(r.stage._handlers.size, 0);
    assert.deepEqual(r.errors, []);
}

function createTopologyRuntime(count = 3) {
    const r = createRuntime();
    let activeIndex = 0;
    let dragging = false;
    let pointer = [700, 400, 0];
    let activations = [];
    const workspaces = [];

    function makeWorkspace() {
        const ws = Object.assign(new r.Emitter(), {
            list_windows: () => [],
            index: () => workspaces.indexOf(ws),
            get_neighbor(direction) {
                const index = workspaces.indexOf(ws);
                const target = Math.max(0, Math.min(workspaces.length - 1, index + direction));
                return workspaces[target];
            },
            activate(time) {
                const index = workspaces.indexOf(ws);
                if (index < 0) return;
                const from = activeIndex;
                activeIndex = index;
                activations.push({ index, time });
                r.shell.window_manager.emit('switch-workspace', from, index, 0);
            }
        });
        return ws;
    }

    for (let i = 0; i < count; i++) workspaces.push(makeWorkspace());
    Object.assign(r.shell.workspace_manager, {
        n_workspaces: workspaces.length,
        get_active_workspace_index: () => activeIndex,
        get_active_workspace: () => workspaces[activeIndex],
        get_workspace_by_index: index => workspaces[index]
    });
    r.shell.get_pointer = () => pointer;
    r.imports.ui.dnd.isDragging = () => dragging;

    r.modules.extension.enable();
    r.main.overview.toggle();
    r.advance(600);
    const overview = A.overview(r);
    const view = overview.workspacesView;

    return Object.assign(r, {
        overview,
        view,
        workspaces,
        activations,
        setDragging(value) { dragging = !!value; },
        setPointer(x, y = 400) { pointer = [x, y, 0]; },
        addWorkspace() {
            workspaces.push(makeWorkspace());
            r.shell.workspace_manager.n_workspaces = workspaces.length;
            r.shell.workspace_manager.emit('notify::n-workspaces');
        },
        removeLastWorkspace() {
            workspaces.pop();
            if (activeIndex >= workspaces.length)
                activeIndex = Math.max(0, workspaces.length - 1);
            r.shell.workspace_manager.n_workspaces = workspaces.length;
            r.shell.workspace_manager.emit('notify::n-workspaces');
        }
    });
}

test('Wayland never toggles the X11 unredirect compositor path', () => {
    const r = createRuntime({ wayland: true });
    r.modules.extension.enable();
    r.main.overview.toggle();
    r.advance(600);
    assert.equal(r.unredirectStats.disable, 0,
        'Wayland must not call Meta.disable_unredirect_for_display');
    r.main.overview.hide();
    r.advance(700);
    assert.equal(r.unredirectStats.enable, 0,
        'Wayland must not call Meta.enable_unredirect_for_display');
    finish(r);
});

test('X11 retains the unredirect optimisation and restores it on close', () => {
    const r = createRuntime({ wayland: false });
    configureWindows(r, 2, 1);
    r.modules.extension.enable();
    r.main.overview.toggle();
    r.advance(600);
    assert.equal(r.unredirectStats.disable, 1);
    r.main.overview.hide();
    r.advance(337);
    assert.equal(r.unredirectStats.enable, 0,
        'Muffin must not switch unredirect mode in the clone-to-desktop frame');
    r.stage.emit('after-paint'); r.advance(0);
    assert.equal(r.unredirectStats.enable, 1);
    r.advance(363);
    finish(r);
});

test('X11 rapid reopen keeps one unredirect disable until the final desktop frame', () => {
    const r = createRuntime({ wayland: false });
    configureWindows(r, 2, 1);
    r.modules.extension.enable();
    r.main.overview.toggle();
    r.advance(400);
    const overview = A.overview(r);
    overview.hide();
    r.advance(337);
    assert.equal(r.unredirectStats.enable, 0);
    overview.showWorkspaces();
    assert.equal(r.unredirectStats.disable, 1,
        'reopening before desktop paint must not nest a second disable');
    r.advance(400);
    overview.hide();
    r.advance(337);
    r.stage.emit('after-paint'); r.advance(0);
    assert.equal(r.unredirectStats.enable, 1,
        'the final completed close balances the original disable');
    finish(r);
});

test('DND edge timeout reuses a real drag timestamp instead of META_CURRENT_TIME', () => {
    const r = createTopologyRuntime(2);
    const fakeSource = { metaWindow: {}, actor: new r.Actor() };
    r.setDragging(true);
    r.shell.get_current_time = () => 0;
    r.view.beginDrag(fakeSource, 77);
    r.setPointer(1365);
    r.view._onWindowDragMotion({ source: fakeSource, x: 1365, y: 400 });
    r.advance(451);
    assert.equal(r.activations.length, 1);
    assert.equal(r.activations[0].index, 1);
    assert.equal(r.activations[0].time, 77,
        'timer-based workspace activation must keep the positive drag event timestamp');
    r.setDragging(false);
    r.view.endDrag(fakeSource, false);
    finish(r);
});

test('workspace topology change cancels an in-flight swipe and re-clamps adjustment', () => {
    const r = createTopologyRuntime(2);
    const view = r.view;
    view._swipeScrollBegin();
    view._scrollAdjustment.value = 0.45;
    view._onScroll(view._scrollAdjustment);
    assert.equal(view._scrolling, true);

    r.addWorkspace();
    assert.equal(view._scrolling, false);
    assert.equal(view._animating, false);
    assert.equal(view._animatingScroll, false);
    assert.equal(view._pendingSwipeCommitIndex, -1);
    assert.equal(view._workspaces.length, 3);
    assert.equal(view._scrollAdjustment.upper, 3);
    assert.equal(Number.isFinite(Number(view._scrollAdjustment.value)), true);
    assert.equal(view._scrollAdjustment.value, 0);
    assert.equal(view._workspaces[0].actor.visible, true);
    assert.equal(view._workspaces[2].actor.visible, false);
    for (const workspace of view._workspaces)
        assert.equal(workspace.actor.transitions.length, 0);
    finish(r);
});

test('workspace removal during DND cancels stale edge timers before actors are reconciled', () => {
    const r = createTopologyRuntime(2);
    const fakeSource = { metaWindow: {}, actor: new r.Actor() };
    r.setDragging(true);
    r.view.beginDrag(fakeSource, 91);
    r.setPointer(1365);
    r.view._onWindowDragMotion({ source: fakeSource, x: 1365, y: 400 });
    assert.ok(r.view._edgeSwitchTimeoutId > 0);

    r.removeLastWorkspace();
    assert.equal(r.view._edgeSwitchTimeoutId, 0,
        'topology reconciliation must retire the timer targeting the removed page');
    assert.equal(r.view._workspaces.length, 1);
    assert.equal(r.view._scrollAdjustment.upper, 1);
    assert.equal(Number.isFinite(Number(r.view._scrollAdjustment.value)), true);
    r.advance(600);
    assert.equal(r.activations.length, 0,
        'removed workspace must never be activated by a stale DND callback');

    r.setDragging(false);
    r.view.endDrag(fakeSource, false);
    finish(r);
});

test('all internal scroll-adjustment paths sanitize NaN and infinity', () => {
    const r = createTopologyRuntime(3);
    const view = r.view;

    view._updateScrollAdjustment(Number.NaN);
    assert.equal(Number.isFinite(Number(view._scrollAdjustment.value)), true);

    view._setScrollAdjustmentValue(Number.POSITIVE_INFINITY, 'regression');
    assert.equal(Number.isFinite(Number(view._scrollAdjustment.value)), true);

    view._setScrollAdjustmentUpper(Number.NaN);
    assert.equal(view._scrollAdjustment.upper, 1);

    // Model a malformed external/native notify. Recovery is synchronous and
    // all subsequent writes go through the finite-value gate.
    view._scrollAdjustment.value = Number.NaN;
    view._onScroll(view._scrollAdjustment);
    assert.equal(Number.isFinite(Number(view._scrollAdjustment.value)), true);
    assert.equal(view._scrollAdjustment.value, 0);
    finish(r);
});

test('transient workspace detachment cannot crash window context actions', () => {
    const r = createRuntime();
    const leftActor = new r.Actor();
    const rightActor = new r.Actor();
    let changes = 0;
    const fake = {
        metaWindow: {
            is_on_all_workspaces: () => false,
            get_workspace: () => null,
            get_maximized: () => false,
            change_workspace: () => { changes++; }
        },
        itemOnAllWorkspaces: { label: { set_text() {} } },
        itemMoveToLeftWorkspace: { actor: leftActor },
        itemMoveToRightWorkspace: { actor: rightActor },
        itemMaximizeWindow: { label: { set_text() {} } }
    };
    const proto = A.symbol(r, 'WindowContextMenu').prototype;
    assert.doesNotThrow(() => proto._onToggled.call(fake, null, true));
    assert.equal(leftActor.visible, false);
    assert.equal(rightActor.visible, false);
    assert.doesNotThrow(() => proto._onMoveToLeftWorkspace.call(fake, null, null));
    assert.doesNotThrow(() => proto._onMoveToRightWorkspace.call(fake, null, null));
    assert.equal(changes, 0);
    finish(r);
});

test('restack skips compositor actors whose MetaWindow disappeared', () => {
    const r = createRuntime();
    let captured = null;
    const valid = {
        get_meta_window: () => ({ get_stable_sequence: () => 42 })
    };
    const detached = { get_meta_window: () => null };
    r.shell.get_window_actors = () => [valid, detached];
    const View = A.symbol(r, 'WorkspacesView');
    const fakeView = Object.assign(Object.create(View.prototype), {
        _restackIdleId: 0,
        isDragInProgress: () => false,
        _workspaces: [{ syncStacking(map) { captured = map; } }]
    });
    assert.doesNotThrow(() => fakeView._onRestacked());
    assert.equal(captured[42], 1);
    assert.equal(Object.keys(captured).length, 1);
    finish(r);
});

if (failed) process.exit(1);
console.log(`Pre-publish regressions: PASS (${passed} scenarios; simulated Cinnamon runtime)`);
