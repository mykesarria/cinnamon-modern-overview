#!/usr/bin/env node
'use strict';

// Exercise the installed Cinnamon DND and its real transition completion gate
// with isolated actors; never grab input in the desktop session.
const assert = require('assert/strict');
const A = require('./access');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const repo = path.resolve(__dirname, '..');
const runtimeRoot = process.env.CMO_RUNTIME_ROOT || path.join(repo, 'dist/modern-overview@mykesarria');
const harnessPath = path.join(repo, 'tests/runtime-harness.js');
const nativeDndPath = '/usr/share/cinnamon/js/ui/dnd.js';
const nativeEnvironmentPath = '/usr/share/cinnamon/js/ui/environment.js';
if (!fs.existsSync(nativeDndPath) || !fs.existsSync(nativeEnvironmentPath)) {
    console.log('SKIP native DND regression: installed Cinnamon sources unavailable');
    process.exit(0);
}
const nativeDnd = fs.readFileSync(nativeDndPath, 'utf8');
const nativeEnvironment = fs.readFileSync(nativeEnvironmentPath, 'utf8');
const { createRuntime } = require(harnessPath);

// Use the native completion gate, including stopped(false) on cancellation.
const easeContext = vm.createContext({});
vm.runInContext(nativeEnvironment.slice(nativeEnvironment.indexOf('function _makeEaseCallback('),
    nativeEnvironment.indexOf('function _makeFrameCallback(')), easeContext);
let completed = 0, stopped = null;
easeContext._makeEaseCallback({ onComplete: () => completed++, onStopped: value => stopped = value }, () => {})(false);
assert.equal(completed, 0);
assert.equal(stopped, false);

function fixture(snapBack = true, waylandWithoutGtkSettings = false) {
    const r = createRuntime({ root: runtimeRoot, wayland: waylandWithoutGtkSettings });
    if (waylandWithoutGtkSettings) r.imports.gi.Gtk.Settings.get_default = () => null;
    const ease = r.Actor.prototype.ease;
    const removeTransitions = r.Actor.prototype.remove_all_transitions;
    const easeStats = { finished: 0, interrupted: 0 };
    r.Actor.prototype.ease = function(params) {
        const nativeParams = { ...params };
        const callbacks = this._auditEaseCallbacks ||= new Set();
        const callback = easeContext._makeEaseCallback(nativeParams, () => callbacks.delete(callback));
        callbacks.add(callback);
        return ease.call(this, { ...nativeParams, onComplete: () => {
            easeStats.finished++;
            callback(true);
        } });
    };
    r.Actor.prototype.remove_all_transitions = function() {
        removeTransitions.call(this);
        for (const callback of [...(this._auditEaseCallbacks || [])]) {
            easeStats.interrupted++;
            callback(false);
        }
    };
    r.imports.lang.Class = function(definition) {
        function NativeClass(...args) { this._init(...args); }
        Object.assign(NativeClass.prototype, definition);
        return NativeClass;
    };
    r.imports.misc.params = { parse: (values, defaults) => ({ ...defaults, ...values }) };
    r.imports.ui.tweener = { getTweenCount: () => 0 };
    r.imports.gi.St.Button = class extends r.Actor { fake_release() {} };
    Object.assign(r.imports.gi.Cinnamon, {
        Cursor: { DND_UNSUPPORTED_TARGET: 0, DND_COPY: 1, DND_MOVE: 2, POINTING_HAND: 3, DND_IN_DRAG: 4 },
        util_set_hidden_from_pick(actor, value) { actor.alive(); actor.hiddenFromPick = value; }
    });
    r.imports.gi.GLib.source_remove = r.imports.mainloop.source_remove;
    r.imports.gi.Clutter.PickMode = { ALL: 0 };
    r.stage.get_actor_at_pos = () => null;
    Object.assign(r.shell, { set_cursor(cursor) { this.cursor = cursor; }, unset_cursor() { this.cursor = null; } });
    const dnd = vm.createContext({ imports: r.imports, global: r.shell });
    vm.runInContext(nativeDnd, dnd, { filename: nativeDndPath });
    Object.assign(r.dndModule, {
        makeDraggable: dnd.makeDraggable, isDragging: dnd.isDragging,
        addDragMonitor: dnd.addDragMonitor, removeDragMonitor: dnd.removeDragMonitor,
        DragMotionResult: dnd.DragMotionResult, DragDropResult: dnd.DragDropResult
    });
    let active = 0;
    const workspaces = [0, 1, 2].map(() => Object.assign(new r.Emitter(), {
        index() { return workspaces.indexOf(this); }, list_windows: () => [],
        get_neighbor(direction) { return workspaces[Math.max(0, Math.min(workspaces.length - 1, this.index() + direction))]; },
        activate() {
            const previous = active;
            active = this.index();
            r.shell.window_manager.emit('switch-workspace', previous, active, 0);
        }
    }));
    Object.assign(r.shell.workspace_manager, {
        n_workspaces: workspaces.length,
        get_active_workspace_index: () => active,
        get_active_workspace: () => workspaces[active],
        get_workspace_by_index: index => workspaces[index]
    });
    r.main.layoutManager.monitors.push({ x: 1366, y: 0, width: 1366, height: 768 });
    let windowWorkspace = workspaces[0], windowMonitor = 0;
    const window = Object.assign(new r.Emitter(), {
        title: 'Native DND interruption audit', minimized: false,
        get_frame_rect: () => ({ x: windowMonitor * 1366 + 20, y: 30, width: 640, height: 480 }),
        get_workspace: () => windowWorkspace, get_monitor: () => windowMonitor,
        get_stable_sequence: () => 1, showing_on_its_workspace: () => true, is_on_all_workspaces: () => false,
        move_to_monitor(target) {
            const previous = windowMonitor;
            windowMonitor = target;
            r.shell.display.emit('window-left-monitor', previous, window);
            r.shell.display.emit('window-entered-monitor', target, window);
        },
        change_workspace(target) {
            const previous = windowWorkspace;
            windowWorkspace = target;
            previous.emit('window-removed', window);
            window.emit('workspace-changed', previous);
            target.emit('window-added', window);
        }
    });
    const realWindow = new r.Actor();
    realWindow.meta_window = window;
    realWindow.get_meta_window = () => window;
    window.get_compositor_private = () => realWindow;
    r.shell.get_window_actors = () => [realWindow];
    r.main.isWindowActorDisplayedOnWorkspace = (actor, index) => actor.meta_window.get_workspace().index() === index;
    r.imports.misc.windowUtils.createWindowClone = win => [{ actor: new r.Actor(), ...win.get_frame_rect() }];
    r.modules.extension.enable();
    r.main.overview.toggle();
    r.advance(600);
    const overview = A.overview(r);
    const view = overview.workspacesView;
    const clone = view._workspaces[0]._monitors[0]._windows[0];
    const drag = clone._draggable;
    assert.ok(drag instanceof dnd._Draggable, 'the audit must use native _Draggable, not the test stub');
    const device = { actor: null, grabs: 0, ungrabs: 0,
        grab(actor) { this.actor = actor; this.grabs++; },
        ungrab() { this.actor = null; this.ungrabs++; }
    };
    const event = (type, coords = [400, 300]) => ({
        type: () => type, get_button: () => 1, get_coords: () => coords,
        get_time: () => r.shell.get_current_time(), get_device: () => device,
        get_key_symbol: () => r.imports.gi.Clutter.KEY_Escape
    });
    const initial = snapshot();
    drag._onButtonPress(clone.actor, event(r.imports.gi.Clutter.EventType.BUTTON_PRESS));
    const motion = r.imports.gi.Clutter.EventType.MOTION;
    if (waylandWithoutGtkSettings) {
        drag._onEvent(clone.actor, event(motion, [408, 300]));
        assert.equal(dnd.isDragging(), false, 'movements at the drag threshold remain clicks');
        drag._onEvent(clone.actor, event(motion, [409, 300]));
    } else {
        drag.startDrag(400, 300, event(motion));
    }
    r.advance(300); // Let native drag scaling finish before cancellation.
    const dragging = snapshot();
    if (snapBack) drag._onEvent(dnd.eventHandlerActor, event(r.imports.gi.Clutter.EventType.KEY_PRESS));
    r.advance(50); // Interruption is inside native 250ms snap-back.
    const snapback = snapshot();
    assert.equal(snapback.dragInProgress, !snapBack);
    assert.equal(snapback.animationInProgress, snapBack);
    assert.equal(snapback.modalCount, 2, 'Overview and native DND both own a modal grab');
    return { r, dnd, window, clone, drag, device, view, workspaces, initial, dragging, snapback, snapshot,
        release() { drag._onEvent(dnd.eventHandlerActor, event(r.imports.gi.Clutter.EventType.BUTTON_RELEASE)); },
        removeSourceWorkspace() {
            const source = workspaces[0];
            window.change_workspace(workspaces[1]);
            workspaces.splice(workspaces.indexOf(source), 1);
            active = 0;
            r.shell.workspace_manager.n_workspaces = workspaces.length;
            r.shell.workspace_manager.emit('notify::n-workspaces');
        }
    };
    function snapshot() {
        const globalEmitters = [r.shell.display, r.shell.workspace_manager, r.shell.window_manager,
            r.main.layoutManager, r.main.overview, r.stage, r.themeContext, r.gtkSettings,
            r.iconTheme, r.appSystem, r.cinnamonSettings, window, realWindow, ...workspaces];
        return {
            modalCount: r.main.modalCount, isDragging: dnd.isDragging(), eventsGrabbed: drag._eventsGrabbed,
            dragInProgress: drag._dragInProgress, animationInProgress: drag._animationInProgress,
            buttonDown: drag._buttonDown, actorDestroyed: !!drag._actorDestroyed,
            cloneDestroyed: clone._destroyed, nativeDragSignals: drag._handlers?.size || 0,
            pendingTimers: r.timers.size,
            globalSignals: globalEmitters.reduce((count, emitter) => count + emitter._handlers.size, 0),
            dragMonitors: dnd.dragMonitors.length, deviceGrabbed: !!device.actor,
            eventHandlerSignals: dnd.eventHandlerActor?._handlers.size || 0,
            uiGroupActors: r.main.uiGroup.children.length,
            easeFinished: easeStats.finished, easeInterrupted: easeStats.interrupted,
            errors: r.errors.slice()
        };
    }
}

const cases = [
    ['move monitor', f => f.window.move_to_monitor(1)],
    ['remove source workspace', f => f.removeSourceWorkspace()],
    ['destroy actor directly', f => f.clone.actor.destroy()],
    ['disable/re-enable', f => {
        f.r.modules.extension.disable();
        f.r.modules.extension.enable();
        f.r.main.overview.toggle();
        f.r.advance(600);
    }]
];
let passed = 0;
for (const snapBack of [true, false]) {
    for (const releasedFirst of [false, true]) {
        for (const [name, interrupt] of cases) {
            const f = fixture(snapBack);
            if (releasedFirst) f.release();
            interrupt(f);
            if (!releasedFirst) {
                assert.equal(f.device.actor, f.dnd.eventHandlerActor,
                    'keep input captured until release to prevent a click through');
                f.release();
            }
            f.r.advance(1000);
            f.r.modules.extension.disable();
            f.r.advance(1000);
            const result = f.snapshot();
            for (const key of ['modalCount', 'pendingTimers', 'globalSignals', 'nativeDragSignals', 'dragMonitors'])
                assert.equal(result[key], 0, name + ': leaked ' + key);
            for (const key of ['isDragging', 'eventsGrabbed', 'animationInProgress', 'deviceGrabbed'])
                assert.equal(result[key], false, name + ': stranded ' + key);
            assert.deepEqual(result.errors, []);
            passed++;
            console.log('PASS native DND ' + name + (snapBack ? ' during return' : ' during drag') +
                (releasedFirst ? ' after release' : ' with button held'));
        }
    }
}
for (const snapBack of [true, false]) {
    const f = fixture(snapBack);
    f.r.main.overview.hide();
    assert.equal(f.r.main.overview.visible, true);
    f.r.advance(700);
    assert.equal(f.r.main.overview.visible, true, 'pending close must wait for physical release');
    assert.equal(f.snapshot().eventsGrabbed, true);
    f.release();
    f.r.advance(1000);
    assert.equal(f.r.main.overview.visible, false, 'pending close must run after native DND');
    assert.equal(f.snapshot().modalCount, 0);
    f.r.modules.extension.disable();
    f.r.advance(1000);
    assert.equal(f.snapshot().pendingTimers, 0);
    assert.deepEqual(f.snapshot().errors, []);
    passed++;
    console.log('PASS native DND completes pending hide after release, snap-back=' + snapBack);
}
{
    const f = fixture(false);
    const adjustment = f.view._scrollAdjustment;
    const dispose = adjustment.run_dispose.bind(adjustment);
    const removeTransition = adjustment.remove_transition.bind(adjustment);
    let disposed = false;
    let transitionCallsAfterDispose = 0;
    adjustment.remove_transition = name => {
        if (disposed) transitionCallsAfterDispose++;
        removeTransition(name);
    };
    adjustment.run_dispose = () => {
        dispose();
        disposed = true;
        f.view.endDrag(f.clone, false);
    };
    f.r.modules.extension.disable();
    f.release();
    f.r.advance(1000);
    assert.equal(disposed, true);
    assert.equal(transitionCallsAfterDispose, 0, 'native drag-end must not touch a disposed St.Adjustment');
    assert.equal(f.snapshot().modalCount, 0);
    passed++;
    console.log('PASS native drag-end skips layout after the scroll adjustment is disposed');
}
{
    const f = fixture(false, true);
    f.r.modules.extension.disable();
    f.release();
    f.r.advance(1000);
    assert.equal(f.snapshot().modalCount, 0);
    assert.equal(f.snapshot().eventsGrabbed, false);
    assert.deepEqual(f.snapshot().errors, []);
    passed++;
    console.log('PASS native Wayland drag starts and releases without a GTK display');
}
console.log('Native DND lifecycle regressions: PASS (' + passed + ' scenarios)');
