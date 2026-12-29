#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const A = require('./access');
const { createRuntime } = require('./runtime-harness');
let passed = 0;

function runtime(count = 3, activeIndex = 0) {
    const r = createRuntime();
    const workspaces = [], activations = [];
    const makeWorkspace = () => {
        const workspace = Object.assign(new r.Emitter(), {
            index: () => workspaces.indexOf(workspace), list_windows: () => [],
            activate() {
                const next = workspaces.indexOf(workspace);
                assert.ok(next >= 0, 'a removed workspace cannot be activated');
                const from = activeIndex;
                activeIndex = next; activations.push(next);
                r.shell.window_manager.emit('switch-workspace', from, next, 0);
            }
        });
        return workspace;
    };
    for (let i = 0; i < count; i++) workspaces.push(makeWorkspace());
    Object.assign(r.shell.workspace_manager, {
        n_workspaces: count,
        get_workspace_by_index: index => workspaces[index],
        get_active_workspace: () => workspaces[activeIndex],
        get_active_workspace_index: () => activeIndex
    });
    const clutter = r.imports.gi.Clutter;
    r.shell.get_pointer = () => [900, 400, clutter.ModifierType.BUTTON1_MASK];
    r.modules.extension.enable(); r.main.overview.toggle(); r.advance(600);
    const overview = A.overview(r);
    const view = overview.workspacesView;
    // The harness does not emit notify::mapped or native Adjustment.value
    // notifications automatically; reproduce both native signal boundaries.
    view._onMappedChanged();
    let value = view._scrollAdjustment.value;
    Object.defineProperty(view._scrollAdjustment, 'value', {
        get: () => value,
        set(next) { value = next; this.emit('notify::value'); }, configurable: true
    });
    return Object.assign(r, { overview, view, workspaces, activations,
        start() {
            assert.equal(overview.beginWorkspaceSwipe({
                get_button: () => 1, get_coords: () => [1000, 400]
            }, true), true);
            assert.equal(A.swipe(overview).inProgress, true);
            assert.equal(view._scrolling, true);
        },
        change(kind) {
            if (kind === 'append') workspaces.push(makeWorkspace());
            else {
                workspaces.splice(kind === 'remove-active' ? activeIndex : workspaces.length - 1, 1);
                activeIndex = Math.min(activeIndex, workspaces.length - 1);
            }
            r.shell.workspace_manager.n_workspaces = workspaces.length;
            r.shell.workspace_manager.emit('notify::n-workspaces');
        },
        motion() {
            r.stage.emit('captured-event', {
                type: () => clutter.EventType.MOTION,
                get_coords: () => [0, 400], get_time: () => 1000
            });
        },
        finish() {
            r.modules.extension.disable(); r.advance(1000);
            assert.equal(r.timers.size, 0); assert.equal(r.modalCount, 0);
            assert.equal(r.stage._handlers.size, 0); assert.deepEqual(r.errors, []);
        }
    });
}

for (const kind of ['append', 'remove-inactive', 'remove-active']) {
    const r = runtime(3, kind === 'remove-active' ? 2 : 0);
    r.start(); r.change(kind);
    assert.equal(A.swipe(r.overview).inProgress, false, 'the Overview gesture must end with its view');
    assert.equal(A.swipe(r.overview).capturedEventId, 0, 'retire the old stage capture');
    assert.equal(A.swipe(r.overview).releaseWatchId, 0, 'retire the physical release watcher');
    assert.equal(r.view._scrolling, false);
    const active = r.shell.workspace_manager.get_active_workspace_index();
    const value = r.view._scrollAdjustment.value;
    r.motion(); r.advance(500);
    assert.equal(r.view._scrollAdjustment.value, value, 'continued pointer motion cannot write the retired gesture');
    assert.equal(value, active); assert.equal(r.activations.length, 0);
    assert.equal(r.view._workspaces.length, r.workspaces.length);
    assert.equal(r.view._scrollAdjustment.upper, r.workspaces.length);
    assert.equal(r.view._swipeSettleTimeoutId, 0);
    assert.equal(r.view._workspaces.filter(workspace => workspace.actor.visible).length, 1);
    // A topology change must not disable future gestures.
    r.start(); r.overview.cancelWorkspaceSwipe(); r.advance(400);
    r.finish(); passed++; console.log('PASS workspace ' + kind + ' retires the complete pointer swipe');
}

for (const closing of [false, true]) {
    const r = runtime();
    r.workspaces[1].activate();
    if (closing) r.overview.hide();
    r.change('append');
    assert.equal(r.view._workspaces.at(-1)._monitors[0]._layoutFrozen, closing,
        'new workspaces must inherit the closing layout freeze');
    r.advance(1000);
    assert.equal(r.view._workspaceTopologyChanging, false);
    assert.equal(A.swipe(r.overview).inProgress, false);
    assert.equal(r.overview._shown, !closing);
    r.finish(); passed++;
    console.log('PASS workspace topology change during ' + (closing ? 'closing' : 'workspace transition'));
}

{
    const r = runtime(2, 0);
    const existing = r.view._workspaces[0]._monitors[0];
    r.change('append');
    const appended = r.view._workspaces.at(-1)._monitors[0];
    assert.equal(appended._y, existing._y);
    assert.equal(appended._height, existing._height);
    assert.equal(appended._margin, existing._margin);
    r.advance(1000);
    r.finish(); passed++;
    console.log('PASS dynamically appended workspace inherits Overview monitor geometry');
}

console.log('Workspace topology regressions: PASS (' + passed + ' scenarios; simulated Cinnamon runtime)');
