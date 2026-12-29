#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const A = require('./access');
const { createRuntime } = require('./runtime-harness');
const { openCatalog } = require('./performance-fixture');
const { configureWindows } = require('./fluidity-fixture');

let passed = 0, failed = 0;
function test(name, callback) {
    try { callback(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}

function finishRuntime(r) {
    r.modules.extension.disable?.();
    r.advance(1000);
    while (r.io.length) r.io.shift()();
    assert.equal(r.timers.size, 0);
    assert.equal(r.modalCount, 0);
    assert.deepEqual(r.errors, []);
}

test('arrow navigation reaches windows across monitors at the visual edge', () => {
    const r = openCatalog(0, undefined, runtime => {
        configureWindows(runtime, 3);
        runtime.main.layoutManager.monitors = [
            { x: 0, y: 0, width: 1366, height: 768 },
            { x: 1366, y: 0, width: 1366, height: 768 }
        ];
        runtime.windowActors[2].meta_window.get_monitor = () => 1;
    });
    const workspace = r.overview.workspacesView._workspaces[0];
    const [left, right] = workspace._monitors;
    assert.equal(left._windows.length, 2);
    assert.equal(right._windows.length, 1);
    const place = (clone, x, y) => {
        clone.actor.get_transformed_position = () => [x, y];
        clone.actor.get_transformed_size = () => [100, 100];
    };
    place(left._windows[0], 100, 100);
    place(left._windows[1], 650, 100);
    place(right._windows[0], 1600, 100);
    const press = symbol => workspace._onKeyPress(workspace.actor, {
        get_key_symbol: () => symbol,
        get_key_code: () => 9,
        get_state: () => 0
    });
    left.selectIndex(0);
    assert.equal(press(r.imports.gi.Clutter.KEY_Right), true);
    assert.equal(workspace.currentMonitorIndex, 0,
        'a local window in the requested direction keeps priority');
    assert.equal(left._kbWindowIndex, 1);
    assert.equal(press(r.imports.gi.Clutter.KEY_Right), true);
    assert.equal(workspace.currentMonitorIndex, 1);
    assert.equal(workspace._activeClone, right._windows[0]);
    assert.equal(press(r.imports.gi.Clutter.KEY_Left), true);
    assert.equal(workspace.currentMonitorIndex, 0);
    assert.equal(workspace._activeClone, left._windows[1]);

    // With side-by-side monitors, different row heights on the other screen
    // must not turn Up/Down at the local edge into a diagonal monitor jump.
    place(left._windows[0], 500, 100);
    place(left._windows[1], 500, 500);
    place(right._windows[0], 1600, 300);
    left.selectIndex(0);
    assert.equal(press(r.imports.gi.Clutter.KEY_Up), true);
    assert.equal(workspace._activeClone, left._windows[0]);
    assert.equal(press(r.imports.gi.Clutter.KEY_KP_Up), true);
    assert.equal(workspace.currentMonitorIndex, 0);
    assert.equal(press(r.imports.gi.Clutter.KEY_Down), true);
    assert.equal(workspace._activeClone, left._windows[1],
        'Down still navigates within the source monitor');
    assert.equal(press(r.imports.gi.Clutter.KEY_Down), true);
    assert.equal(press(r.imports.gi.Clutter.KEY_KP_Down), true);
    assert.equal(workspace._activeClone, left._windows[1],
        'the last row stays selected instead of jumping diagonally right');
    right.selectIndex(0);
    assert.equal(press(r.imports.gi.Clutter.KEY_Up), true);
    assert.equal(press(r.imports.gi.Clutter.KEY_Down), true);
    assert.equal(workspace._activeClone, right._windows[0],
        'the inverse direction also stays on the side-by-side monitor');

    // A monitor physically below the first one remains reachable with Down,
    // and Up returns to the closest window above it.
    r.main.layoutManager.monitors = [
        { x: 0, y: 0, width: 1366, height: 768 },
        { x: 0, y: 768, width: 1366, height: 768 }
    ];
    place(right._windows[0], 520, 900);
    left.selectIndex(1);
    r.overview._focusWorkspacesView();
    assert.equal(r.overview._onStageKeyPress(r.stage, {
        get_key_symbol: () => r.imports.gi.Clutter.KEY_Down,
        get_key_code: () => 9,
        get_state: () => 0
    }), true, 'the Overview stage route must use the same cross-monitor navigation');
    assert.equal(workspace.currentMonitorIndex, 1);
    assert.equal(press(r.imports.gi.Clutter.KEY_Up), true);
    assert.equal(workspace._activeClone, left._windows[1]);
    assert.equal(press(r.imports.gi.Clutter.KEY_Right), true);
    assert.equal(workspace.currentMonitorIndex, 0,
        'Right must not cross to a vertically stacked monitor');

    // No visual destination must not fall back to index wrapping in the
    // opposite direction, for either standard or keypad arrows.
    r.main.layoutManager.monitors = [
        { x: 0, y: 0, width: 1366, height: 768 },
        { x: 1366, y: 0, width: 1366, height: 768 }
    ];
    place(left._windows[0], 100, 100);
    place(left._windows[1], 650, 100);
    place(right._windows[0], 1600, 100);
    right.selectIndex(0);
    let fallbackCalls = 0;
    r.imports.misc.gridNavigator.nextIndex = () => { fallbackCalls++; return 0; };
    assert.equal(press(r.imports.gi.Clutter.KEY_Right), true);
    assert.equal(press(r.imports.gi.Clutter.KEY_KP_Right), true);
    assert.equal(workspace._activeClone, right._windows[0]);
    assert.equal(fallbackCalls, 0);
    finishRuntime(r);
});

test('keys go on working after Page Down leaves a selected preview behind', () => {
    const r = openCatalog(0, undefined, runtime => configureWindows(runtime, 6, 3));
    const { Clutter } = r.imports.gi, o = r.overview, view = o.workspacesView;
    const event = name => ({ type: () => Clutter.EventType.KEY_PRESS, get_key_symbol: () => Clutter['KEY_' + name],
        get_key_code: () => 9, get_state: () => 0, get_key_unicode: () => '' });
    const index = () => r.shell.workspace_manager.get_active_workspace_index();
    view.actor.emit('key-press-event', event('Right'));
    assert.ok(r.stage.get_key_focus()._delegate?.metaWindow, 'an arrow focuses a preview');
    view.actor.emit('key-press-event', event('Page_Down')); r.advance(600);
    assert.equal(index(), 1);
    const focus = r.stage.get_key_focus();
    assert.ok(focus && view.actor.contains(focus) && !view._workspaces[0].actor.contains(focus),
        'focus does not stay on the page that left');
    // Muffin reports the stage itself, not null, when nothing has key focus.
    r.stage.set_key_focus(r.stage);
    assert.equal(o._onStageKeyPress(r.stage, event('Page_Up')), true);
    r.advance(600);
    assert.equal(index(), 0);
    finishRuntime(r);
});

test('window Home, Page and context-menu keys work without changing Tab ownership', () => {
    const r = openCatalog(0, undefined, runtime => configureWindows(runtime, 9, 3));
    const workspace = r.overview.workspacesView._workspaces[0];
    const monitor = workspace._monitors[0];
    let menus = 0;
    monitor.showMenuForSelectedWindow = () => { menus++; return true; };
    const press = (name, modifiers = 0) => workspace._onKeyPress(workspace.actor, {
        get_key_symbol: () => r.imports.gi.Clutter['KEY_' + name],
        get_key_code: () => 9,
        get_state: () => modifiers
    });
    monitor.selectIndex(2);
    assert.equal(press('KP_Home'), true);
    assert.equal(monitor._kbWindowIndex, 0);
    assert.equal(press('KP_End'), true);
    assert.equal(monitor._kbWindowIndex, 2);
    assert.equal(press('Menu'), true);
    assert.equal(press('F10', r.imports.gi.Clutter.ModifierType.SHIFT_MASK), true);
    assert.equal(menus, 2);
    assert.equal(press('Page_Down'), true);
    assert.equal(r.shell.workspace_manager.get_active_workspace_index(), 1);
    assert.equal(press('KP_Page_Up'), true);
    assert.equal(r.shell.workspace_manager.get_active_workspace_index(), 0);
    r.overview._focusSearchEntry();
    assert.equal(r.overview._onSearchEntryKeyPress(r.overview.searchEntry.clutter_text, {
        get_key_symbol: () => r.imports.gi.Clutter.KEY_Menu,
        get_key_code: () => 9,
        get_state: () => 0
    }), true);
    assert.equal(menus, 2);
    assert.equal(r.overview.searchEntry._menu.isOpen, true);
    r.overview.searchEntry._menu.close(false);
    finishRuntime(r);
});

test('maximized/full-screen clone uses Meta buffer geometry without changing native window shape', () => {
    const r = createRuntime();
    r.imports.ui.dnd.makeDraggable = actor => {
        const draggable = new r.Emitter();
        actor.connect('destroy', () => draggable.disconnectAll());
        return draggable;
    };

    const frame = { x: 1920, y: 0, width: 1920, height: 1080 };
    const buffer = { x: 1912, y: -8, width: 1936, height: 1096 };
    const realWindow = new r.Actor({ width: 1280, height: 720 });
    const workspace = Object.assign(new r.Emitter(), { index: () => 0 });
    const metaWindow = Object.assign(new r.Emitter(), {
        get_frame_rect: () => ({ ...frame }),
        get_buffer_rect: () => ({ ...buffer }),
        get_workspace: () => workspace,
        get_stable_sequence: () => 1,
        get_compositor_private: () => realWindow
    });
    realWindow.meta_window = metaWindow;
    realWindow.get_meta_window = () => metaWindow;

    // Simulate the Cinnamon mismatch seen while a large/maximized actor has a
    // stale 1280x720 allocation although Meta already reports its 1936x1096
    // compositor buffer.
    r.imports.misc.windowUtils.createWindowClone = () => [{
        actor: new r.Actor({ width: 1280, height: 720 }),
        x: buffer.x,
        y: buffer.y
    }];

    const clone = new (A.symbol(r, 'WindowClone'))(realWindow, {});
    const content = clone.actor.get_first_child();
    assert.ok(content);
    assert.equal(clone.actor.clip_to_allocation, true);
    assert.deepEqual(clone.actor.get_size(), [frame.width, frame.height]);
    assert.deepEqual(content.get_size(), [buffer.width, buffer.height]);
    assert.deepEqual(content.get_position(), [buffer.x - frame.x, buffer.y - frame.y]);
    assert.deepEqual(content.clip, [frame.x - buffer.x, frame.y - buffer.y, frame.width, frame.height]);
    assert.equal(clone.actor.effects?.length || 0,0,
        'the preview must not paint a synthetic corner mask over window pixels');
    clone.actor.scale_x=0.25;
    clone.actor.emit('notify::scale-x');
    assert.equal(clone.actor.effects?.length || 0,0,
        'scaling must not install a later corner mask');

    clone.destroy();
    r.advance(1000);
    assert.equal(r.timers.size, 0);
    assert.deepEqual(r.errors, []);
});

test('one Down from search moves from the default first result to the second without leaving the entry', () => {
    const r = openCatalog(12);
    const overview = r.overview;
    const text = overview.searchEntry.clutter_text;
    const Clutter = r.imports.gi.Clutter;

    overview._focusSearchEntry();
    overview.searchEntry.set_text('Application');
    r.advance(300);

    const panel = overview.searchResultsPanel;
    assert.ok(panel._resultButtons.length >= 3);
    assert.equal(panel._resultButtons.indexOf(panel._selectedResult), 0,
        'first result must already be the default selection');
    assert.equal(r.stage.get_key_focus(), text);

    const downEvent = { get_key_symbol: () => Clutter.KEY_Down };
    assert.equal(text.emit('key-press-event', downEvent), true);
    assert.equal(panel._resultButtons.indexOf(panel._selectedResult), 1,
        'one Down should select the second result');
    assert.equal(r.stage.get_key_focus(), text,
        'selection navigation must not steal typing focus');

    text.insert_unichar('x');
    r.advance(300);
    assert.equal(overview.searchEntry.get_text(), 'Applicationx');
    assert.equal(r.stage.get_key_focus(), text,
        'typing continues immediately after result navigation');

    finishRuntime(r);
});

test('Up and Down adjust virtual result selection while the caret keeps ownership', () => {
    const r = openCatalog(12);
    const overview = r.overview;
    const text = overview.searchEntry.clutter_text;
    const Clutter = r.imports.gi.Clutter;
    overview._focusSearchEntry();
    overview.searchEntry.set_text('Application');
    r.advance(300);
    const panel = overview.searchResultsPanel;
    const event = symbol => ({ get_key_symbol: () => symbol });

    text.emit('key-press-event', event(Clutter.KEY_Down));
    text.emit('key-press-event', event(Clutter.KEY_Down));
    assert.equal(panel._resultButtons.indexOf(panel._selectedResult), 2);
    text.emit('key-press-event', event(Clutter.KEY_Up));
    assert.equal(panel._resultButtons.indexOf(panel._selectedResult), 1);
    assert.equal(r.stage.get_key_focus(), text);

    finishRuntime(r);
});

console.log(`Window/search regressions: ${failed ? 'FAIL' : 'PASS'} (${passed} passed, ${failed} failed; simulated runtime)`);
if (failed) process.exitCode = 1;
