#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const A = require('./access');
const { createRuntime } = require('./runtime-harness');
const { configureWindows } = require('./fluidity-fixture');

let passed = 0, failed = 0;
function test(name, callback) {
    try { callback(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}
function setup(count, monitors = 1) {
    const r = createRuntime();
    configureWindows(r, count);
    r.main.layoutManager.monitors = Array.from({ length: monitors }, (_, index) =>
        ({ x: index * 1366, y: 0, width: 1366, height: 768 }));
    r.windowActors.forEach((actor, index) => actor.meta_window.get_monitor = () => index % monitors);
    r.modules.extension.enable(); r.main.overview.toggle(); r.advance(600);
    r.overview = A.overview(r);
    r.ws = r.overview.workspacesView._workspaces[0];
    r.monitor = r.ws._monitors[0];
    r.remove = clone => {
        const actor = clone.realWindow;
        r.windowActors.splice(r.windowActors.indexOf(actor), 1);
        clone.metaWindow.get_compositor_private = () => null;
        r.workspaceSet[0].emit('window-removed', clone.metaWindow);
    };
    return r;
}
function finish(r) {
    r.modules.extension.disable(); r.advance(1000);
    while (r.io.length) r.io.shift()();
    assert.equal(r.timers.size, 0);
    assert.equal(r.modalCount, 0);
    assert.equal(r.stage._handlers.size, 0);
    assert.deepEqual(r.errors, []);
}
function recordMotion(clone) {
    const calls = [], ease = clone.actor.ease;
    clone.actor.ease = function(params) {
        calls.push(params);
        ease.call(this, params);
    };
    return calls;
}

test('Wayland previews share a single texture and fall back when the window composition changes', () => {
    const r = createRuntime({ wayland: true });
    configureWindows(r, 1);
    const win = r.windowActors[0];
    const texture = {};
    const surface = new r.Actor({ width: 600, height: 400, content: texture });
    win.get_texture = () => texture;
    win.add_actor(surface);
    let withDialog = false;
    r.imports.misc.windowUtils.createWindowClone = () => [
        { actor: new r.Actor(), x: 0, y: 0 },
        ...(withDialog ? [{ actor: new r.Actor(), x: 20, y: 20 }] : []),
    ];
    r.modules.extension.enable(); r.main.overview.toggle(); r.advance(600);
    const o = A.overview(r);
    const clone = o.workspacesView.getActiveWorkspace()._monitors[0]._windows[0];
    assert.equal(clone.actor.get_first_child().content, texture);
    const subsurface = new r.Actor();
    win.add_actor(subsurface); win.emit('actor-added', subsurface); r.advance(20);
    assert.equal(clone.actor.get_first_child().content, undefined);
    win.remove_actor(subsurface); win.emit('actor-removed', subsurface); r.advance(20);
    assert.equal(clone.actor.get_first_child().content, texture);
    win.opacity = 128; win.emit('notify::opacity'); r.advance(20);
    assert.equal(clone.actor.get_first_child().content, undefined);
    win.opacity = 255;
    withDialog = true;
    clone.refreshClone(true);
    assert.ok(clone.actor.get_children().every(a => a.content === undefined));
    assert.equal(clone.actor.get_n_children(), 2);
    finish(r);
    assert.equal(win._handlers.size, 0);
});

test('Wayland lightweight handoff changes the real windows’ easing and preserves their endpoints', () => {
    const r = createRuntime({ wayland: true });
    configureWindows(r, 4);
    r.extensionSettingValues['overview-lightweight'] = true;
    r.extensionSettingValues['overview-live-previews'] = true;
    const [behind, side, front, minimized] = r.windowActors.map(actor => actor.meta_window);
    front.get_frame_rect = front.get_buffer_rect = () => ({ x: 67, y: 121, width: 600, height: 400 });
    minimized.minimized = true;
    minimized.showing_on_its_workspace = () => false;
    r.shell.display.focus_window = front;
    const mode = r.imports.gi.Clutter.AnimationMode;
    const motion = new Map();
    const ease = r.Actor.prototype.ease;
    r.Actor.prototype.ease = function (params) {
        if (this._delegate?.metaWindow && 'scale_x' in params)
            motion.set(this._delegate.metaWindow, { fromScale: this.scale_x, params });
        return ease.call(this, params);
    };

    r.modules.extension.enable();
    r.main.overview.show();
    for (const window of [front, behind, side]) {
        assert.equal(motion.get(window).fromScale, 1);
        assert.equal(motion.get(window).params.mode, mode.EASE_OUT_CUBIC);
    }
    assert.equal(motion.get(minimized).params.mode, mode.EASE_IN_OUT_SINE);
    r.advance(600);
    const o = A.overview(r);
    const clone = o.workspacesView.getActiveWorkspace()._monitors[0]._windows.find(c => c.metaWindow === front);
    assert.ok(clone.actor.get_first_child().visible);

    r.main.overview.hide();
    for (const window of [front, behind, side]) {
        assert.equal(motion.get(window).params.scale_x, 1);
        assert.equal(motion.get(window).params.opacity, 255);
    }
    assert.deepEqual(clone.actor.bezierTransitions.map(transition => [transition.a.x, transition.a.y, transition.b.x, transition.b.y]),
        Array(4).fill([0.73, 0, 0.915, 1]));
    assert.equal(motion.get(minimized).params.mode, mode.EASE_IN_OUT_SINE);
    assert.deepEqual(clone.actor.get_position(), [67, 121]);
    r.advance(80);
    r.main.overview.show();
    r.advance(600);
    assert.equal(clone.actor.opacity, 255);
    assert.equal(clone.actor.scale_x, clone.getRestScale());
    assert.ok(clone.actor.get_first_child().visible);
    finish(r);
});

test('X11 lightweight real previews keep the opaque shade and accelerate only covered windows', () => {
    for (const [light, live] of [[false, true], [true, false], [true, true]]) {
        const r = createRuntime();
        configureWindows(r, 5);
        r.extensionSettingValues['overview-lightweight'] = light;
        r.extensionSettingValues['overview-live-previews'] = live;
        const [behind, side, pinned, focus, above] = r.windowActors.map(actor => actor.meta_window);
        focus.maximized_horizontally = focus.maximized_vertically = true;
        side.get_frame_rect = () => ({ x: -20, y: 0, width: 600, height: 400 });
        pinned.is_above = () => true;
        r.shell.display.focus_window = focus;
        r.shell.display.sort_windows_by_stacking = windows =>
            [behind, side, pinned, focus, above].filter(window => windows.includes(window));
        const modes = new Map(), ease = r.Actor.prototype.ease;
        const C = r.imports.gi.Clutter.AnimationMode;
        r.Actor.prototype.ease = function (params) {
            if (this._delegate?.metaWindow && 'scale_x' in params)
                modes.set(this._delegate.metaWindow, params.mode);
            return ease.call(this, params);
        };

        r.modules.extension.enable();
        r.main.overview.show();
        const o = A.overview(r);
        // Lightweight always drops the wallpaper; only the covered-window
        // motion depends on real previews being painted.
        const enabled = light && live;
        assert.equal(o._solidWindowBackdrop, light);
        assert.equal(o._background.visible, true);
        assert.equal(o._background.get_first_child().visible, !light);
        assert.equal(o._backgroundShade.visible, true);
        assert.equal(modes.get(behind), enabled ? C.EASE_OUT_EXPO : C.EASE_IN_OUT_SINE);
        for (const window of [focus, side, pinned, above])
            assert.equal(modes.get(window), C.EASE_IN_OUT_SINE);
        if (enabled) {
            assert.equal(o._backgroundShade.opacity, 255);
            assert.ok(o.workspacesView.getActiveWorkspace()._monitors[0]._windows.every(c =>
                c.actor.get_first_child().visible));
        }
        r.advance(600);
        r.main.overview.hide();
        assert.equal(modes.get(behind), C.EASE_IN_OUT_SINE);
        assert.equal(r.shell.window_group.visible, false);
        r.advance(650);
        assert.equal(r.shell.window_group.visible, true);
        finish(r);
    }
});

test('closing a detached thumbnail still reaches Muffin and retires the old watcher', () => {
    const r = setup(1), clone = r.monitor._windows[0];
    const times = [];
    clone.metaWindow.delete = time => times.push(time);
    clone.closeWindow();
    const { display } = r.shell, handlers = display._handlers.size;
    clone.metaWindow.get_workspace = () => null;
    clone.overlay.closeButton.emit('clicked');
    assert.deepEqual(times, [r.shell.get_current_time(), r.shell.get_current_time()]);
    assert.equal(display._handlers.size, handlers, 'one watcher at a time');
    finish(r);
});

test('a native close restriction applies to the thumbnail, middle click and keyboard', () => {
    const r = setup(1), clone = r.monitor._windows[0];
    clone.metaWindow.can_close = () => false;
    clone.metaWindow.delete = () => assert.fail('unclosable window received delete');
    clone.overlay._showCloseButton();
    assert.equal(clone.overlay.closeButton.visible, false);
    assert.equal(clone.overlay.closeButton.reactive, false);
    assert.equal(clone.overlay.border.visible, true);
    clone.overlay.closeButton.emit('clicked');
    clone.actor.emit('button-release-event', { get_button: () => 2 });
    r.monitor.closeSelectedWindow();
    assert.equal(clone.closedFromOverview, false);
    finish(r);
});

test('the window menu disables blocked actions and still allows restoring prior states', () => {
    const r = setup(1), clone = r.monitor._windows[0], window = clone.metaWindow;
    const calls = [];
    let allowed = true, maximized = 0;
    Object.assign(window, {
        can_close: () => allowed, can_minimize: () => allowed, can_maximize: () => allowed,
        get_maximized: () => maximized, delete: () => calls.push('close'),
        minimize: () => calls.push('minimize'), unminimize: () => calls.push('restore'),
        maximize: () => calls.push('maximize'), unmaximize: () => calls.push('unmaximize')
    });
    function makeMenu() {
        const menu = new (A.symbol(r, 'WindowContextMenu'))(clone.actor, window, () => {});
        const actions = [menu.itemCloseWindow, menu.itemMinimizeWindow, menu.itemMaximizeWindow];
        for (const item of actions) item.setSensitive = value => { item.actor.can_focus = value; };
        menu.open();
        return { menu, actions };
    }

    const open = makeMenu();
    assert.ok(open.actions.every(item => item.actor.can_focus));
    allowed = false;
    for (const item of open.actions) item.emit('activate');
    assert.deepEqual(calls, [], 'actions recheck restrictions even after the menu has opened');
    open.menu.destroy();

    const blocked = makeMenu();
    assert.ok(blocked.actions.every(item => !item.actor.can_focus));
    blocked.menu._onKeyFocusIn();
    assert.equal(r.stage.get_key_focus(), blocked.menu.itemOnAllWorkspaces.actor);
    blocked.menu.destroy();

    window.minimized = true;
    maximized = r.imports.gi.Meta.MaximizeFlags.HORIZONTAL;
    const restore = makeMenu();
    assert.equal(restore.menu.itemMinimizeWindow.label.text, 'Restore');
    assert.equal(restore.menu.itemMaximizeWindow.label.text, 'Unmaximize');
    assert.deepEqual(restore.actions.map(item => item.actor.can_focus), [false, true, true]);
    restore.menu.itemMinimizeWindow.emit('activate');
    restore.menu.itemMaximizeWindow.emit('activate');
    assert.deepEqual(calls, ['restore', 'unmaximize']);
    restore.menu.destroy();
    finish(r);
});

for (const relative of ['before', 'after']) {
    test('closing a preview ' + relative + ' the selection retains the same window', () => {
        const r = setup(4), m = r.monitor;
        const selected = m._windows[1];
        m.selectClone(selected);
        r.remove(m._windows[relative === 'before' ? 0 : 3]);
        assert.ok(r.ws._activeClone === selected, 'window selection identity changed');
        assert.ok(m._windows[m._kbWindowIndex] === selected, 'window selection identity changed');
        r.advance(500);
        assert.ok(r.ws._activeClone === selected, 'window selection identity changed');
        finish(r);
    });
}

for (const count of [1, 2, 4]) {
    test('closing the selected preview chooses a valid replacement among ' + (count - 1) + ' remaining', () => {
        const r = setup(count), m = r.monitor;
        assert.equal(m._emptyPlaceHolder, null);
        const selected = m._windows[count - 1];
        m.selectClone(selected); r.remove(selected);
        if (count === 1) {
            assert.ok(r.ws._activeClone === null, 'window selection identity changed');
            assert.equal(m._kbWindowIndex, -1);
            assert.equal(m._emptyPlaceHolder.visible, true);
        } else {
            assert.ok(r.ws._activeClone === m._windows[count - 2], 'window selection identity changed');
            assert.equal(m._kbWindowIndex, count - 2);
        }
        finish(r);
    });
}

test('closing another monitor preview retains keyboard selection and monitor', () => {
    const r = setup(4, 2), other = r.ws._monitors[1];
    const selected = other._windows[1];
    other.selectClone(selected); r.remove(r.monitor._windows[0]);
    assert.ok(r.ws._activeClone === selected, 'window selection identity changed');
    assert.equal(r.ws.currentMonitorIndex, 1);
    r.advance(500);
    assert.ok(r.ws._activeClone === selected, 'window selection identity changed');
    assert.equal(r.ws.currentMonitorIndex, 1);
    finish(r);
});

test('removing a monitor last selected preview transfers selection to the populated monitor', () => {
    const r = setup(2, 2), other = r.ws._monitors[1];
    other.selectClone(other._windows[0]); r.remove(other._windows[0]);
    assert.ok(r.ws._activeClone === r.monitor._windows[0], 'window selection identity changed');
    assert.equal(r.ws.currentMonitorIndex, 0);
    finish(r);
});

test('repeated removals during relayout retain the selected clone', () => {
    const r = setup(5), m = r.monitor, selected = m._windows[3];
    m.selectClone(selected);
    r.remove(m._windows[0]); r.advance(20);
    r.remove(m._windows[0]); r.advance(20);
    assert.ok(r.ws._activeClone === selected, 'window selection identity changed');
    assert.ok(m._windows[m._kbWindowIndex] === selected, 'window selection identity changed');
    r.advance(500);
    assert.ok(r.ws._activeClone === selected, 'window selection identity changed');
    finish(r);
});

for (const frame of [
    { x: 330, y: 180, width: 600, height: 400 },
    { x: -1400, y: -200, width: 600, height: 400 }
]) {
    test('closing matches a window moved without resize to ' + frame.x + ',' + frame.y, () => {
        const r = setup(1), clone = r.monitor._windows[0];
        const sourceSize = clone.actor.get_size();
        const motions = recordMotion(clone);
        clone.metaWindow.get_frame_rect = () => ({ ...frame });
        clone.metaWindow.get_buffer_rect = () =>
            ({ x: frame.x - 10, y: frame.y - 20, width: frame.width + 20, height: frame.height + 30 });
        r.overview.hide();
        assert.equal(clone.actor.x, frame.x, 'use the logical frame, excluding buffer shadows');
        assert.equal(clone.actor.y, frame.y);
        assert.deepEqual(clone.actor.get_size(), sourceSize, 'position updates do not rebuild the thumbnail');
        const motion = motions.find(params => params.scale_x === 1);
        assert.ok(motion, 'the existing native scale/translation transition remains active');
        assert.equal(motion.translation_x, 0);
        assert.equal(motion.translation_y, 0);
        assert.equal(motion.scale_y, 1);
        r.advance(1000);
        assert.equal(r.overview.visible, false);
        finish(r);
    });
}

test('a minimized window still closes toward its own monitor center', () => {
    const r = setup(2, 2), m = r.ws._monitors[1], clone = m._windows[0];
    clone.metaWindow.get_frame_rect = () => ({ x: 1500, y: 100, width: 600, height: 400 });
    clone.metaWindow.minimized = true;
    clone.metaWindow.showing_on_its_workspace = () => false;
    const motions = recordMotion(clone);
    r.overview.hide();
    assert.equal(clone.actor.x, 1366 + 1366 / 2);
    assert.equal(clone.actor.y, 768 / 2);
    const motion = motions.find(params => params.scale_x === 0);
    assert.ok(motion);
    assert.equal(motion.opacity, 0);
    finish(r);
});

test('hovering expands preview in paint space without border or relayout and keeps outline for keyboard/lightweight', () => {
    const r = setup(2), clone = r.monitor._windows[0];
    const settings = r.extensionSettingsInstances.at(-1);
    const baseScale = clone.getRestScale();
    const baseX = clone.actor.x, baseY = clone.actor.y;
    let positionCalls = 0;
    const origUpdatePositions = clone.overlay.updatePositions.bind(clone.overlay);
    clone.overlay.updatePositions = (...args) => { positionCalls++; return origUpdatePositions(...args); };

    clone.overlay.setSelected(true);
    r.advance(200);
    assert.equal(clone._hoverScaled, false, 'passive selection must not expand without pointer hover');
    assert.equal(clone.actor.scale_x, baseScale);
    assert.equal(clone.overlay.border.visible, true, 'keyboard selection keeps the visual outline');

    clone.actor.emit('enter-event');
    r.advance(200);
    assert.ok(clone._hoverScaled);
    assert.ok(clone.actor.scale_x > baseScale);
    assert.ok(clone.actor.translation_x < 0 && clone.actor.translation_y < 0);
    assert.equal(clone.actor.x, baseX);
    assert.equal(clone.actor.y, baseY);
    assert.equal(clone.overlay.border.visible, false, 'pointer hover zoom replaces the outline');
    assert.equal(positionCalls, 0, 'hover expansion must not trigger overlay geometry relayout');

    clone.actor.emit('leave-event');
    r.advance(200);
    assert.equal(clone._hoverScaled, false);
    assert.equal(clone.actor.scale_x, baseScale);
    assert.equal(clone.actor.translation_x, 0);
    assert.equal(clone.actor.translation_y, 0);
    assert.equal(clone.overlay.border.visible, false);

    clone.actor.emit('enter-event');
    r.advance(200);
    assert.ok(clone._hoverScaled);
    clone._onDragBegin(clone._draggable, 100);
    assert.equal(clone._hoverScaled, false);
    assert.equal(clone.overlay.border.visible, false);
    clone._onDragEnd(clone._draggable, 120, false);
    r.monitor.positionWindows(0);
    assert.equal(clone.actor.scale_x, baseScale);
    assert.equal(clone.actor.translation_x, 0);
    assert.equal(clone.actor.translation_y, 0);

    settings.changeValue('overview-lightweight', true);
    clone.actor.emit('enter-event');
    r.advance(200);
    assert.equal(clone._hoverScaled, false);
    assert.equal(clone.actor.scale_x, baseScale);
    assert.equal(clone.overlay.border.visible, true, 'lightweight mode uses the outline without hover zoom');
    assert.equal(clone.overlay.border.scale_x, 1);
    finish(r);
});

test('opening overview keeps outline hidden until keyboard navigation begins and clears outline on pointer hover', () => {
    const r = setup(2), workspace = r.ws, monitor = r.monitor;
    assert.equal(monitor._windows[0].overlay.border.visible, false);
    assert.equal(monitor._windows[1].overlay.border.visible, false);

    workspace._onKeyPress(workspace.actor, {
        get_key_symbol: () => r.imports.gi.Clutter.KEY_Right,
        get_key_code: () => 9,
        get_state: () => 0
    });
    assert.equal(workspace._keyboardNavigation, true);
    assert.equal(monitor._windows[0].overlay.border.visible, true);

    monitor._windows[1].actor.emit('enter-event');
    r.advance(200);
    assert.equal(workspace._keyboardNavigation, false);
    assert.equal(monitor._windows[0].overlay.border.visible, false);
    assert.equal(monitor._windows[1].overlay.border.visible, false);
    assert.equal(monitor._windows[1]._hoverScaled, true);
    finish(r);
});

const press = (clone, button) => clone.actor.emit('button-press-event', { get_button: () => button });
const release = (clone, button) => clone.actor.emit('button-release-event', { get_button: () => button });

test('a double click that closes a preview does not act on the preview that takes its place', () => {
    for (const [name, close] of [['middle button', clone => { press(clone, 2); release(clone, 2); }],
        ['close button', clone => clone.overlay.closeButton.emit('clicked')]]) {
        const r = setup(3), [first, second, third] = r.monitor._windows, closed = [];
        let pointer = [300, 300, 0], left = 0;
        r.shell.get_pointer = () => pointer;
        for (const clone of [first, second, third]) {
            clone.metaWindow.delete = () => closed.push(clone);
            clone.connect('activated', () => left++);
        }
        close(first); r.advance(130);
        close(first);
        press(second, 2); release(second, 2); press(second, 1); release(second, 1);
        second.overlay.closeButton.emit('clicked');
        assert.deepEqual([closed.length, left], [1, 0], name + ': the second click belongs to the first');
        pointer = [700, 300, 0];
        press(third, 2); release(third, 2);
        assert.deepEqual([closed.length, closed[1] === third], [2, true], name + ': a click elsewhere is a new one');
        pointer = [300, 300, 0]; r.advance(600);
        press(second, 2); release(second, 2);
        assert.equal(closed.length, 3, name + ': and so is a later click at the same place');
        finish(r);
    }
});

test('a preview acts only on a click that began on it', () => {
    const r = setup(2), clone = r.monitor._windows[0], seen = [];
    clone.metaWindow.delete = () => seen.push('closed');
    clone.metaWindow.get_maximized = () => 0;
    clone.connect('activated', () => seen.push('activated'));
    clone.connect('context-menu-requested', () => seen.push('menu'));
    for (const button of [1, 2, 3]) release(clone, button);
    press(clone, 3); release(clone, 1);
    assert.deepEqual(seen, [], 'the pressed window closed and this preview slid under the pointer');
    press(clone, 1); release(clone, 1); release(clone, 1);
    assert.deepEqual(seen, ['activated']);
    finish(r);
});

test('the dialog of a closing window is found when it appears, whatever opens before it', () => {
    const r = setup(2), clone = r.monitor._windows[0], { display } = r.shell;
    let activated = 0, parent = null;
    clone.metaWindow.delete = () => {};
    clone.connect('activated', () => activated++);
    clone.closeWindow();
    const create = transientFor => {
        const actor = new r.Actor(), window = { get_transient_for: transientFor, get_compositor_private: () => actor };
        display.emit('window-created', window);
        return actor;
    };
    // Wayland tells the parent only after the window was created.
    const dialog = create(() => parent), other = create(() => null);
    other.emit('show'); r.advance(50);
    assert.equal(activated, 0);
    parent = clone.metaWindow;
    dialog.emit('show'); r.advance(50);
    assert.equal(activated, 1);
    assert.deepEqual([dialog._handlers.size, other._handlers.size], [0, 0]);
    finish(r);
});

test('a dialog that outlives its window gets a preview of its own', () => {
    const r = setup(3), [parent, , dialog] = r.monitor._windows.map(clone => clone.metaWindow);
    const windows = r.windowActors.map(actor => actor.meta_window);
    r.workspaceSet[0].list_windows = () => windows;
    let hasParent = true;
    r.main.isInteresting = window => window !== dialog || !hasParent;
    const clone = r.monitor._windows[2];
    r.monitor._windows.splice(2, 1); clone.destroy();
    r.advance(300);
    const shown = () => r.monitor._windows.map(each => each.metaWindow);
    assert.equal(shown().includes(dialog), false);
    windows.splice(windows.indexOf(parent), 1); r.remove(r.monitor._windows[0]);
    // Muffin drops the relation only after it announced the removal.
    hasParent = false; r.advance(300);
    assert.equal(shown().length, 2);
    assert.equal(shown().includes(dialog), true);
    finish(r);
});

test('the visibility of a dialog whose window has closed is never asked of Muffin, which would crash', () => {
    const r = createRuntime();
    configureWindows(r, 3);
    const windows = r.windowActors.map(actor => actor.meta_window), [orphan, child, plain] = windows;
    // Activating the dialog puts its closed window back on the workspace.
    const closed = { get_workspace: () => r.workspaceSet[0], get_compositor_private: () => null, get_transient_for: () => null };
    const asked = [];
    orphan.get_transient_for = () => closed;
    child.get_transient_for = () => orphan;
    for (const window of windows) window.showing_on_its_workspace = () => { asked.push(window); return true; };
    r.modules.extension.enable(); r.main.overview.toggle(); r.advance(600);
    const workspace = A.overview(r).workspacesView._workspaces[0], monitor = workspace._monitors[0];
    assert.equal(monitor._windows.length, 3);
    monitor.positionWindows(1); monitor.hasMaximizedWindows(); r.advance(600);
    monitor._windows[0].actor.emit('enter-event'); r.advance(200);
    r.main.overview.hide(); r.advance(900);
    assert.equal(asked.includes(orphan) || asked.includes(child), false);
    assert.equal(asked.includes(plain), true);
    const shows = A.symbol(r, 'showsOnWorkspace');
    assert.deepEqual([shows(orphan), shows(child)], [true, true]);
    orphan.minimized = true;
    assert.equal(shows(orphan), false);
    r.modules.extension.disable(); r.advance(200);
    assert.deepEqual(r.errors, []);
});

test('a dragged preview whose window was destroyed is not captured again', () => {
    const r = setup(2), clone = r.monitor._windows[0];
    let captures = 0;
    clone.refreshClone = () => captures++;
    clone.inDrag = true; clone._refreshPending = true;
    clone.realWindow.destroyed = true;
    clone._onDragEnd(null, 0, false);
    assert.equal(captures, 0);
    finish(r);
});

test('a tap whose release reaches the close button before its new style is laid out still closes', () => {
    const r = setup(2), overlay = r.monitor._windows[0].overlay;
    r.monitor._windows[0].metaWindow.delete = () => {};
    {
        const button = overlay.closeButton;
        let clicks = 0, laidOut = false, source = r.monitor._windows[0].actor, coords = [110, 60];
        const event = { get_button: () => 1, get_source: () => source, get_coords: () => coords };
        const release = () => button.emit('button-release-event', event);
        const press = () => button.emit('button-press-event', event);
        Object.assign(button, { has_allocation: () => laidOut, contains: actor => actor === button,
            get_transformed_position: () => [100, 50], get_transformed_size: () => [34, 34] });
        button.connect('clicked', () => clicks++);
        release();
        assert.equal(clicks, 0, 'no press');
        press(); release(); release();
        assert.equal(clicks, 1, 'one click per press');
        coords = [300, 60]; press(); release();
        assert.equal(clicks, 1, 'released outside');
        coords = [110, 60]; source = button; press(); release();
        source = null; laidOut = true; press(); release();
        assert.equal(clicks, 1, 'St makes the ordinary clicks');
    }
    finish(r);
});

if (failed) process.exit(1);
console.log(`Window behavior regressions: PASS (${passed} scenarios; simulated Cinnamon runtime)`);
