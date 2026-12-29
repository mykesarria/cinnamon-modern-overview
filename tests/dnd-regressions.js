#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const A = require('./access');
const { createRuntime } = require('./runtime-harness');
let passed = 0;
function test(name, callback) { callback(); passed++; console.log('PASS ' + name); }

// Model the native drag ownership boundary: drag-begin precedes reparenting;
// cancellation keeps the clone in drag until snap-back and drag-end finish.
function createDragRuntime(options = {}) {
    const r = createRuntime(options);
    if (options.twoMonitors)
        r.main.layoutManager.monitors = [
            { x: 0, y: 0, width: 1366, height: 768 },
            { x: 1366, y: 0, width: 1366, height: 768 }
        ];
    let activeIndex = options.sourceWorkspace || 0;
    let currentDrag = null, pointer = [700, 400, 16];
    const workspaces = [0, 1, 2, 3].map(index => Object.assign(new r.Emitter(), {
        index: () => index,
        list_windows: () => [],
        get_neighbor: direction => workspaces[Math.max(0, Math.min(3, index + direction))],
        activate() {
            const from = activeIndex;
            activeIndex = index;
            r.shell.window_manager.emit('switch-workspace', from, index, 0);
        }
    }));
    Object.assign(r.shell.workspace_manager, {
        n_workspaces: workspaces.length,
        get_active_workspace_index: () => activeIndex,
        get_active_workspace: () => workspaces[activeIndex],
        get_workspace_by_index: index => workspaces[index]
    });
    r.shell.get_pointer = () => pointer;
    r.main.isWindowActorDisplayedOnWorkspace = (actor, index) =>
        actor.meta_window.is_on_all_workspaces() || actor.meta_window.get_workspace().index() === index;
    r.imports.misc.windowUtils.createWindowClone = window => [{ actor: new r.Actor(), ...window.get_frame_rect() }];
    r.imports.ui.dnd.isDragging = () => currentDrag !== null;
    r.imports.ui.dnd.makeDraggable = actor => {
        const drag = new r.Emitter();
        drag.begin = () => {
            currentDrag = drag;
            drag.emit('drag-begin', 1);
            drag._dragOrigParent = actor.get_parent();
            drag._dragOrigX = actor.x;
            drag._dragOrigY = actor.y;
            drag._dragOrigScale = actor.scale_x;
            drag._dragOrigOpacity = actor.opacity;
            r.main.uiGroup.add_actor(actor);
            actor.set_position(777, 333);
            actor.set_scale(0.4, 0.4);
            actor.opacity = 209;
        };
        drag.finish = success => {
            r.shell.reparentActor(actor, drag._dragOrigParent);
            drag.emit('drag-end', 2, success);
            currentDrag = null;
        };
        actor.connect('destroy', () => { if (currentDrag === drag) currentDrag = null; drag.disconnectAll(); });
        return drag;
    };
    let windowWorkspace = workspaces[activeIndex];
    let windowMonitor = options.sourceMonitor || 0;
    let windowSticky = !!options.sticky;
    const window = Object.assign(new r.Emitter(), {
        title: 'Drag test', minimized: false,
        get_frame_rect: () => ({ x: windowMonitor * 1366 + 20, y: 30, width: 640, height: 480 }),
        get_workspace: () => windowSticky ? workspaces[activeIndex] : windowWorkspace,
        get_monitor: () => windowMonitor,
        get_stable_sequence: () => 1, showing_on_its_workspace: () => true,
        is_on_all_workspaces: () => windowSticky,
        unstick() {
            // Muffin removes old lists before updating sticky state, then emits workspace-changed last.
            for (const workspace of workspaces) workspace.emit('window-removed', window);
            windowSticky = false;
            windowWorkspace = workspaces[activeIndex];
            windowWorkspace.emit('window-added', window);
            window.emit('workspace-changed');
        },
        move_to_monitor(target) {
            const previous = windowMonitor;
            windowMonitor = target;
            r.shell.display.emit('window-left-monitor', previous, window);
            r.shell.display.emit('window-entered-monitor', target, window);
        },
        change_workspace(target) {
            if (windowWorkspace === target) return;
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

    const actors = [realWindow];
    if (options.destinationWindow) {
        const destinationMeta = Object.assign(new r.Emitter(), {
            title: 'Destination window', minimized: false,
            get_frame_rect: () => ({ x: 120, y: 90, width: 700, height: 500 }),
            get_workspace: () => workspaces[1], get_monitor: () => 0,
            get_stable_sequence: () => 2, showing_on_its_workspace: () => true,
            is_on_all_workspaces: () => false
        });
        const destinationActor = new r.Actor();
        destinationActor.meta_window = destinationMeta;
        destinationActor.get_meta_window = () => destinationMeta;
        destinationMeta.get_compositor_private = () => destinationActor;
        actors.push(destinationActor);
    }

    r.shell.get_window_actors = () => actors.slice();
    r.modules.extension.enable(); r.main.overview.toggle(); r.advance(600);
    const overview = A.overview(r);
    const view = overview.workspacesView;
    const monitor = view._workspaces[activeIndex]._monitors[windowMonitor];
    const clone = monitor._windows[0];
    return Object.assign(r, { view, monitor, clone, workspaces, overview,
        startEdge(direction) {
            pointer = [direction > 0 ? 1365 : 1, 400, 16];
            view._onWindowDragMotion({ source: view._dragSource, x: 700, y: 400 });
            view._onWindowDragMotion({ source: view._dragSource, x: pointer[0], y: pointer[1] });
        },
        edge(direction) {
            this.startEdge(direction);
            r.advance(450 + 250);
        },
        finish() {
            r.modules.extension.disable(); r.advance(1000);
            assert.equal(r.timers.size, 0);
            assert.equal(r.main.uiGroup.children.length, 0);
            assert.deepEqual(r.errors, []);
        }
    });
}

function dragGeometry(clone) {
    const a = clone.actor;
    return [a.x, a.y, a.scale_x, a.scale_y, a.opacity];
}

test('returning across workspace edges cannot reposition a held window', () => {
    const r = createDragRuntime();
    r.clone._draggable.begin();
    const geometry = dragGeometry(r.clone);
    for (const direction of [1, 1, 1, -1, -1, -1, 1, -1]) {
        r.edge(direction);
        assert.equal(r.clone.inDrag, true);
        assert.equal(r.clone.actor.get_parent(), r.main.uiGroup);
        assert.deepEqual(dragGeometry(r.clone), geometry, 'workspace layout moved a drag-owned actor');
    }
    assert.equal(r.clone.overlay.caption.visible, false, 'drag overlays must stay hidden');
    r.clone._draggable.finish(false);
    assert.equal(r.clone.actor.opacity,255,'a rejected drop must release drag transparency');
    assert.notDeepEqual(dragGeometry(r.clone), geometry, 'layout must resume after drag-end');
    assert.equal(r.clone.actor.get_parent(), r.monitor.actor);
    r.finish();
});

test('layout and overlay callbacks cannot interfere with native snap-back', () => {
    const r = createDragRuntime();
    r.clone._draggable.begin();
    r.clone._draggable.emit('drag-cancelled', 2);
    const geometry = dragGeometry(r.clone);
    r.monitor.positionWindows(A.symbol(r, 'WindowPositionFlags').ANIMATE);
    r.monitor.showWindowsOverlays();
    r.advance(500);
    assert.deepEqual(dragGeometry(r.clone), geometry);
    assert.equal(r.clone.overlay.caption.visible, false);
    r.clone._draggable.finish(false);
    assert.equal(r.clone.actor.opacity,255,'snap-back must finish with an opaque preview');
    r.finish();
});

test('starting a drag cancels a pending overview positioning animation', () => {
    const r = createDragRuntime();
    // Displace the preview so the animated pass has real motion to run.
    r.clone.actor.set_position(r.clone.actor.x + 40, r.clone.actor.y);
    r.monitor.positionWindows(A.symbol(r, 'WindowPositionFlags').ANIMATE);
    assert.ok(r.clone.actor.transitions.length > 0);
    r.clone._draggable.begin();
    assert.equal(r.clone.actor.transitions.length, 0);
    r.clone._draggable.finish(true);
    assert.equal(r.clone.actor.opacity,255,'a retained successful drag actor must be opaque');
    r.finish();
});

test('starting DND midway through translated motion preserves its visual origin', () => {
    const r = createDragRuntime();
    const actor = r.clone.actor;
    actor.translation_x = 36;
    actor.translation_y = -14;
    const visualX = actor.x + 36;
    const visualY = actor.y - 14;
    const drag = r.clone._draggable;
    drag.begin();
    assert.equal(drag._dragOrigX, visualX);
    assert.equal(drag._dragOrigY, visualY);
    assert.equal(actor.translation_x, 0);
    assert.equal(actor.translation_y, 0);
    drag.finish(false);
    r.finish();
});

test('window edge switching crossfades workspace scenes while the held clone stays under the pointer', () => {
    const r = createDragRuntime();
    r.clone._draggable.begin();
    const held = dragGeometry(r.clone);
    const source = r.view._workspaces[0].actor;
    const target = r.view._workspaces[1].actor;

    r.startEdge(1);
    r.advance(450);
    assert.equal(r.shell.workspace_manager.get_active_workspace_index(), 1);
    assert.equal(r.view._animating, true);
    assert.equal(source.visible, true);
    assert.equal(target.visible, true);
    assert.equal(source.x, 0);
    assert.equal(target.x, 0, 'DND crossfade must stay monitor-local instead of sweeping the stage');
    assert.ok(source.transitions.length > 0);
    assert.ok(target.transitions.length > 0);
    assert.deepEqual(dragGeometry(r.clone), held,
        'workspace crossfade must never transform the DND-owned window actor');

    r.advance(221);
    assert.equal(r.view._animating, false);
    assert.equal(target.visible, true);
    assert.equal(source.visible, false);
    r.clone._draggable.finish(false);
    r.finish();
});

test('an X11 drag crossfade holds pointer resyncs back and makes up for them once', () => {
    const r = createDragRuntime();
    let syncs = 0;
    r.shell.sync_pointer = () => { syncs++; };
    const stock = r.shell.sync_pointer;
    r.clone._draggable.begin();
    r.startEdge(1); r.advance(450);
    assert.equal(r.view._animating, true);
    syncs = 0;
    r.shell.sync_pointer(); r.shell.sync_pointer();
    assert.equal(syncs, 0, 'nothing resyncs while both scenes fade');
    r.advance(221);
    assert.equal(r.view._animating, false);
    assert.equal(syncs, 1, 'the delayed resync runs once at the end');
    assert.equal(r.shell.sync_pointer, stock, 'Cinnamon gets its own method back');

    r.startEdge(-1); r.advance(450);
    r.advance(221);
    assert.equal(syncs, 1, 'a fade that delayed nothing adds no resync');
    r.clone._draggable.finish(false);
    r.finish();
});

test('a released workspace swipe cannot start a second drag from a moving preview', () => {
    const r = createDragRuntime({destinationWindow:true});
    const source = r.clone.actor;
    assert.equal(source.reactive,true);
    r.view._swipeScrollBegin();
    assert.equal(r.view._workspaces[1].isDeferred(), true, 'a press without movement does not build previews');
    r.view._scrollAdjustment.value = 0.1;
    r.view._onScroll(r.view._scrollAdjustment);
    const destination = r.view._workspaces[1]._monitors[0]._windows[0].actor;
    assert.equal(source.reactive,false,'source preview stops accepting presses during the swipe');
    assert.equal(destination.reactive,false,'emerging preview stops accepting presses during the swipe');
    r.view._swipeScrollEnd(r.overview,A.symbol(r, 'SwipeScrollResult').SWIPE,1);
    assert.equal(r.shell.workspace_manager.get_active_workspace_index(),1);
    assert.equal(destination.reactive,false,'release must not expose a clickable moving shadow');
    r.advance(60);
    assert.equal(destination.reactive,false,'the settling frame still owns pointer input');
    r.advance(250);
    assert.equal(source.reactive,false,'inactive workspace remains noninteractive');
    assert.equal(destination.reactive,true,'the settled active preview accepts a new drag');
    r.finish();
});

test('releasing window DND mid-crossfade does not leave a moving shadow pickable', () => {
    const r=createDragRuntime({destinationWindow:true});
    r.clone._draggable.begin();
    assert.equal(r.view._workspaces[1].isDeferred(), true, 'beginning a drag does not build inactive previews');
    r.startEdge(1);
    r.advance(450);
    const destination=r.view._workspaces[1]._monitors[0]._windows[0].actor;
    assert.equal(r.view._workspaces[2].isDeferred(), true, 'the crossfade builds only the destination');
    assert.equal(r.view._animating,true);
    assert.equal(destination.reactive,false,'the appearing destination window cannot start a second drag');
    r.clone._draggable.finish(false);
    assert.equal(r.view._animating,false,'drag-end settles the crossfade before allowing input');
    assert.equal(destination.reactive,true,'the stable active destination becomes interactive again');
    r.finish();
});

test('leaving the monitor cannot trigger a delayed workspace edge switch', () => {
    const r = createDragRuntime();
    r.clone._draggable.begin();
    r.startEdge(1);
    assert.ok(r.view._edgeSwitchTimeoutId, 'edge hover should arm the switch');

    r.shell.get_pointer = () => [1365, -20, 16];
    r.advance(450);
    assert.equal(r.shell.workspace_manager.get_active_workspace_index(), 0);

    r.startEdge(1);
    r.main.layoutManager.findMonitorIndexAt = () => -1;
    r.view._onWindowDragMotion({ source: r.clone, x: 1365, y: -20 });
    assert.equal(r.view._edgeSwitchTimeoutId, 0,
        'an off-monitor drag event should cancel a pending edge switch');
    r.advance(450);
    assert.equal(r.shell.workspace_manager.get_active_workspace_index(), 0);

    r.clone._draggable.finish(false);
    r.finish();
});

test('an accepted drop restores local clone geometry and stages the destination before native drag-end', () => {
    const r = createDragRuntime();
    const drag = r.clone._draggable;
    const window = r.clone.metaWindow;
    const original = {
        parent: r.clone.actor.get_parent(),
        x: r.clone.actor.x,
        y: r.clone.actor.y,
        scale: r.clone.actor.scale_x,
        opacity: r.clone.actor.opacity
    };
    drag.begin(); r.edge(1);
    const destination = r.view._workspaces[1]._monitors[0];
    const stagedOpacities = [];
    const add = destination.actor.add_actor.bind(destination.actor);
    const easeStarts = [];
    destination.actor.add_actor = actor => {
        if (actor._overviewWindowActor) {
            stagedOpacities.push(actor.opacity);
            // The harness applies an ease's target at once: record where it starts.
            const ease = actor.ease.bind(actor);
            actor.ease = params => {
                easeStarts.push({ x: actor.x + actor.translation_x, y: actor.y + actor.translation_y,
                    width: actor.width * actor.scale_x, opacity: actor.opacity, params });
                return ease(params);
            };
        }
        add(actor);
    };

    const released = r.clone.actor.get_transformed_position();
    const releasedWidth = r.clone.actor.get_transformed_size()[0];
    assert.equal(destination.acceptDrop(r.clone, r.clone.actor, 300, 300, 2), true);
    assert.equal(window.get_workspace(), r.workspaces[0]);
    assert.equal(r.clone.actor.get_parent(), original.parent,
        'successful DND must leave the reusable source clone in its local workspace container');
    assert.equal(r.clone.actor.x, original.x,
        'uiGroup pointer coordinates must not leak into workspace-local geometry');
    assert.equal(r.clone.actor.y, original.y);
    assert.equal(r.clone.actor.scale_x, original.scale,
        'native DND scale-down must be reset by a successful drop target');
    assert.equal(r.clone.actor.opacity, 0,
        'accepted source is hidden until the destination clone takes over');

    drag.finish(true);
    assert.equal(r.clone.actor.opacity, 0,
        'native drag-end must not remap the old source for a frame');
    r.advance(0);
    assert.equal(window.get_workspace(), r.workspaces[1]);
    assert.equal(r.clone._acceptedTransferPending, false);
    assert.equal(destination._pendingDropRestores.size, 0);
    assert.equal(r.monitor._windows.length, 0);
    assert.equal(destination._windows.length, 1);
    assert.deepEqual(stagedOpacities, [0],
        'destination clone must be parented transparent before target layout can paint it');
    const transferred = destination._windows[0];
    assert.equal(transferred._is_new_window, false,
        'a moved MetaWindow must not be reclassified as a freshly-created application window');
    assert.equal(transferred._is_transferred_window, false,
        'transfer staging must be consumed after final destination geometry is known');
    // The replacement starts where the window was released, never from a
    // synthetic birth position: no fade from 0 and no growth from scale 0.
    assert.equal(transferred._positionAnimating, true, 'the dropped preview settles from the release point');
    assert.equal(transferred.actor.opacity, 255);
    const flight = easeStarts.find(start => 'translation_x' in start.params);
    assert.ok(flight, 'the preview eases into its slot');
    assert.deepEqual([flight.x, flight.y], released, 'it starts where the window was released');
    assert.ok(Math.abs(flight.width - releasedWidth) < 1e-6, 'at the size it was released at');
    assert.equal(flight.opacity, 255, 'never fading in like a new window');
    assert.ok(!('opacity' in flight.params));
    assert.equal(transferred.overlay._hidden, true, 'its caption waits for the motion to end');
    r.advance(400);
    assert.equal(transferred._positionAnimating, false);
    assert.equal(transferred.actor.translation_x, 0);
    assert.equal(transferred.actor.translation_y, 0);
    assert.ok(transferred.actor.scale_x > 0);
    assert.equal(transferred.overlay._hidden, false, 'the caption returns once it rests in its slot');
    r.finish();
});

test('a transferred clone settles with its rearranging siblings and is hover-responsive once it rests', () => {
    const r = createDragRuntime({ destinationWindow: true });
    const drag = r.clone._draggable;
    const window = r.clone.metaWindow;
    drag.begin(); r.edge(1);
    const destination = r.view._workspaces[1]._monitors[0];
    assert.equal(destination._windows.length, 1, 'fixture must start with an occupied destination');

    assert.equal(destination.acceptDrop(r.clone, r.clone.actor, 300, 300, 2), true);
    drag.finish(true); r.advance(0);

    assert.equal(window.get_workspace(), r.workspaces[1]);
    assert.equal(destination._windows.length, 2);
    const transferred = destination._windows.find(clone => clone.metaWindow === window);
    assert.ok(transferred);
    assert.equal(transferred._positionAnimating, true, 'the dropped preview moves from the release point');
    assert.equal(destination._animating, true,
        'existing destination previews may still animate to make room');

    r.advance(300);
    assert.equal(destination._animating, false);
    assert.equal(transferred._positionAnimating, false);
    transferred.overlay.setSelected(true);
    assert.equal(transferred.overlay.border.visible, true,
        'a settled transferred preview takes pointer focus');
    assert.equal(transferred.overlay.border.opacity, 255);
    r.finish();
});

test('accepted monitor transfers in both directions never replay a source or birth tween', () => {
    for (const sourceIndex of [0, 1]) {
        const r = createDragRuntime({ twoMonitors: true, sourceMonitor: sourceIndex });
        const targetIndex = 1 - sourceIndex;
        const destination = r.view._workspaces[0]._monitors[targetIndex];
        r.clone._draggable.begin();
        assert.equal(destination.acceptDrop(r.clone, r.clone.actor, 300, 300, 2), true);
        r.clone._draggable.finish(true);
        assert.equal(r.clone.actor.opacity, 0,
            'accepted source must stay hidden while Muffin changes monitor');
        r.advance(0);
        assert.equal(r.monitor._windows.length, 0);
        assert.equal(destination._windows.length, 1);
        const transferred = destination._windows[0];
        assert.equal(transferred._is_new_window, false);
        assert.equal(transferred.actor.opacity, 255, 'no birth fade');
        assert.ok(transferred.actor.scale_x > 0, 'no growth from scale 0');
        r.advance(400);
        assert.equal(transferred._positionAnimating, false);
        assert.equal(transferred.actor.translation_x, 0);
        assert.ok(transferred.actor.x >= r.main.layoutManager.monitors[targetIndex].x);
        r.finish();
    }
});

test('accepted workspace transfers in both directions settle only at the destination', () => {
    for (const sourceIndex of [0, 1]) {
        const r = createDragRuntime({ sourceWorkspace: sourceIndex });
        const targetIndex = 1 - sourceIndex;
        const destination = r.view._workspaces[targetIndex]._monitors[0];
        r.clone._draggable.begin();
        r.edge(targetIndex > sourceIndex ? 1 : -1);
        assert.equal(destination.acceptDrop(r.clone, r.clone.actor, 300, 300, 2), true);
        r.clone._draggable.finish(true);
        assert.equal(r.clone.actor.opacity, 0);
        r.advance(0);
        assert.equal(r.monitor._windows.length, 0);
        assert.equal(destination._windows.length, 1);
        const transferred = destination._windows[0];
        assert.equal(transferred._is_new_window, false);
        assert.equal(transferred.actor.opacity, 255);
        r.advance(400);
        assert.equal(transferred._positionAnimating, false);
        assert.equal(transferred.actor.translation_x, 0);
        r.finish();
    }
});

test('dropping a sticky window on its current workspace restores the retained preview', () => {
    const r = createDragRuntime({ sticky: true });
    const clone = r.clone;
    // Visit the strip so the drop exercises cleanup of already-mapped duplicates.
    r.workspaces[3].activate(); r.advance(300);
    r.workspaces[0].activate(); r.advance(300);
    assert.equal(r.view._workspaces.reduce((count, workspace) =>
        count + workspace._monitors[0]._windows.length, 0), 4);
    clone._draggable.begin();
    assert.equal(r.monitor.acceptDrop(clone, clone.actor, 300, 300, 2), true);
    clone._draggable.finish(true);
    assert.equal(clone.actor.opacity, 0);
    r.advance(0);

    assert.equal(clone.metaWindow.is_on_all_workspaces(), false);
    assert.equal(clone.metaWindow.get_workspace(), r.workspaces[0]);
    assert.equal(r.monitor._windows[0], clone, 'unsticking should keep the existing active preview');
    assert.equal(clone._destroyed, false);
    assert.equal(clone._acceptedTransferPending, false);
    assert.equal(clone.actor.opacity, 255);
    assert.equal(clone.overlay.caption.visible, true);
    assert.equal(r.monitor._pendingDropRestores.size, 0);
    assert.equal(r.view.isDragInProgress(), false);
    r.finish();
});

test('removing an accepted drop destination restores the source before cancelling its move', () => {
    const r = createDragRuntime({ destinationWindow: true });
    const clone = r.clone;
    clone._draggable.begin(); r.edge(1);
    const destination = r.view._workspaces[1]._monitors[0];
    assert.equal(destination.acceptDrop(clone, clone.actor, 300, 300, 2), true);
    clone._draggable.finish(true);

    r.workspaces[0].activate();
    const migrated = destination._windows[0].metaWindow;
    const previous = migrated.get_workspace();
    migrated.get_workspace = () => r.workspaces[0];
    previous.emit('window-removed', migrated);
    migrated.emit('workspace-changed', previous);
    r.workspaces[0].emit('window-added', migrated);
    r.workspaces.splice(1, 3);
    r.shell.workspace_manager.n_workspaces = 1;
    r.shell.workspace_manager.emit('notify::n-workspaces');
    r.advance(0);

    assert.equal(destination._destroyed, true);
    assert.equal(destination._idleIds.size, 0);
    assert.equal(destination._pendingDropRestores.size, 0);
    assert.equal(clone.metaWindow.get_workspace(), r.workspaces[0]);
    assert.equal(r.monitor._windows.length, 2, 'native removal also migrates the destination window');
    assert.equal(r.monitor._windows.includes(clone), true);
    assert.equal(clone._acceptedTransferPending, false);
    assert.equal(clone.actor.opacity, 255);
    assert.equal(clone.overlay.caption.visible, true);
    assert.equal(r.view.isDragInProgress(), false);
    assert.equal(r.view._windowDragMonitorActive, false);
    r.finish();
});

test('failed native workspace and monitor moves restore the accepted source preview', () => {
    for (const monitorMove of [false, true]) {
        const r = createDragRuntime({ twoMonitors: monitorMove });
        const clone = r.clone;
        const destination = monitorMove
            ? r.view._workspaces[0]._monitors[1]
            : r.view._workspaces[1]._monitors[0];
        clone.metaWindow[monitorMove ? 'move_to_monitor' : 'change_workspace'] = () => {
            throw new Error('native move failed');
        };
        clone._draggable.begin();
        assert.equal(destination.acceptDrop(clone, clone.actor, 300, 300, 2), true);
        clone._draggable.finish(true);
        r.advance(0);

        assert.equal(clone.metaWindow.get_workspace(), r.workspaces[0]);
        assert.equal(clone.metaWindow.get_monitor(), 0);
        assert.equal(clone._acceptedTransferPending, false);
        assert.equal(clone.actor.opacity, 255);
        assert.equal(clone.actor.get_parent(), r.monitor.actor);
        assert.equal(clone.overlay.caption.visible, true);
        assert.equal(destination._pendingDropRestores.size, 0);
        assert.equal(r.view.isDragInProgress(), false);
        assert.equal(r.errors.length, 1);
        assert.match(r.errors[0], /native move failed/);
        r.errors.length = 0;
        r.finish();
    }
});

test('disabling after an accepted drop cancels its move and releases pending restoration', () => {
    const r = createDragRuntime();
    const clone = r.clone;
    const destination = r.view._workspaces[1]._monitors[0];
    let moves = 0;
    clone.metaWindow.change_workspace = () => { moves++; };
    clone._draggable.begin();
    assert.equal(destination.acceptDrop(clone, clone.actor, 300, 300, 2), true);
    clone._draggable.finish(true);
    r.finish();

    assert.equal(moves, 0);
    assert.equal(clone._destroyed, true);
    assert.equal(clone._acceptedTransferPending, false);
    assert.equal(destination._pendingDropRestores.size, 0);
});

test('a left press releases only the hover transforms that could block native window dragging', () => {
    const r = createDragRuntime();
    const {clone} = r;
    clone.setHoverScale(true);
    const press = button => clone.actor.emit('button-press-event', {get_button: () => button});
    assert.ok(clone.actor.get_transition('scale-x'));
    press(3);
    assert.ok(clone.actor.get_transition('scale-x'));
    clone._positionAnimating = true;
    press(1);
    assert.ok(clone.actor.get_transition('scale-x'), 'workspace layout still owns the preview');
    clone._positionAnimating = false;
    press(1);
    assert.equal(clone.actor.get_transition('scale-x'), null);
    assert.equal(clone.actor.get_transition('translation-x'), null);
    r.finish();
});

test('dragging a grid app opens it only in an accepted workspace and restores the grid on cancel', () => {
    const r = createDragRuntime();
    const launches = [];
    const app = {get_name: () => 'Test app', open_new_window: index => launches.push(index)};
    A.owner(r, 'getAppCatalog').getAppCatalog = () => [{app, desktopId: 'test.desktop', displayName: 'Test app'}];
    r.overview.showAppGrid();
    r.advance(600);
    const button = r.overview.appGrid._buttons[0];
    const source = button._delegate;
    assert.equal(source.app, app);
    const drag = source._draggable;
    // An icon owns its own drag actor. The virtualized source button stays in its row.
    const dragActor = source.getDragActor();
    assert.notEqual(dragActor, source.getDragActorSource());
    r.imports.ui.dnd.isDragging = () => true;
    drag.emit('drag-begin', 100);
    assert.equal(r.overview._viewMode, 'workspaces');
    r.edge(1);
    assert.equal(r.shell.workspace_manager.get_active_workspace_index(), 1);
    const target = r.view._workspaces[1]._monitors[0];
    assert.equal(target.handleDragOver(source, dragActor, 0, 0, 100), r.dndModule.DragMotionResult.COPY_DROP);
    assert.equal(target.acceptDrop(source, dragActor, 0, 0, 100), true);
    assert.deepEqual(launches, []);
    drag.emit('drag-end', 101, true);
    r.advance(0);
    assert.deepEqual(launches, [1]);
    assert.equal(r.view.isDragInProgress(), false);

    r.overview.showAppGrid();
    r.advance(600);
    drag.emit('drag-begin', 200);
    drag.emit('drag-end', 201, false);
    r.advance(0);
    assert.equal(r.overview._viewMode, 'apps');
    assert.deepEqual(launches, [1]);
    assert.equal(target.acceptDrop(source, dragActor, 0, 0, 202), false);
    r.finish();
});

test('Wayland app drops place the matching new windows after switching away and closing Overview', () => {
    const r = createDragRuntime({wayland: true});
    const {appActions} = r.modules;
    let windows = [];
    const contexts = [];
    r.shell.create_app_launch_context = (...args) => {
        assert.deepEqual(args, []);
        return Object.assign(new r.Emitter(), {
            set_timestamp(time) { this.time = time; },
            set_workspace(workspace) { this.index = workspace.index(); }
        });
    };
    const app = Object.assign(new r.Emitter(), {
        get_windows: () => windows,
        get_app_info: () => ({
            launch(_files, context) {
                contexts.push(context);
                const pid = 50 + context.index;
                context.emit('launched', null, {
                    lookup_value: key => key === 'pid' ? {get_int32: () => pid} : null
                });
                return true;
            }
        })
    });
    function makeWindow(pid) {
        let workspace = r.workspaces[0];
        return {
            get_pid: () => pid, get_startup_id: () => null, get_transient_for: () => null,
            get_workspace: () => workspace, change_workspace: target => { workspace = target; }
        };
    }
    const existing = makeWindow(51);
    windows.push(existing);
    appActions.launchDroppedApp(app, r.workspaces[1]);
    appActions.launchDroppedApp(app, r.workspaces[2]);
    r.workspaces[3].activate();
    r.overview.hide();
    r.advance(650);
    assert.deepEqual(contexts.map(({time, index}) => [time, index]), [[0, 1], [0, 2]]);

    const unrelated = makeWindow(60);
    const second = makeWindow(52);
    windows.push(unrelated, second);
    app.emit('windows-changed');
    r.advance(0);
    assert.equal(second.get_workspace(), r.workspaces[2]);
    assert.equal(unrelated.get_workspace(), r.workspaces[0]);
    assert.equal(existing.get_workspace(), r.workspaces[0]);
    const first = makeWindow(51);
    windows.push(first);
    app.emit('windows-changed');
    r.advance(0);
    assert.equal(first.get_workspace(), r.workspaces[1]);
    assert.equal(r.shell.workspace_manager.get_active_workspace_index(), 3);
    assert.equal(app._handlers.size, 0);

    appActions.launchDroppedApp(app, r.workspaces[1]);
    r.advance(0);
    assert.equal(app._handlers.size, 1);
    r.finish();
    assert.equal(app._handlers.size, 0);
    assert.ok(contexts.every(context => context._handlers.size === 0));
});

console.log(`DND regressions: PASS (${passed} scenarios; simulated Cinnamon runtime)`);
