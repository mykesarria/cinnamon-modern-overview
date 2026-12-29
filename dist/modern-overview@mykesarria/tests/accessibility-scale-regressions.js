#!/usr/bin/env node
'use strict';
// Accessible names for Overview controls and HiDPI (ui_scale) geometry that
// is set from JavaScript rather than from scaled St CSS lengths.
const assert = require('assert/strict');
const A = require('./access');
const { configureWindows } = require('./fluidity-fixture');
const { createRuntime } = require('./runtime-harness');
let passed = 0, failed = 0;
function test(name, callback) {
    try { callback(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}
function start({ scale = 1, count = 2 } = {}) {
    const r = createRuntime();
    r.shell.ui_scale = scale;
    configureWindows(r, count);
    r.modules.extension.enable();
    const o = A.overview(r);
    return { r, o };
}
function finish(r) {
    r.modules.extension.disable();
    r.advance(1000);
    assert.equal(r.timers.size, 0, 'pending callbacks after disable');
    assert.deepEqual(r.errors, []);
}
function find(root, predicate, out = []) {
    if (predicate(root)) out.push(root);
    for (const child of root.children || []) find(child, predicate, out);
    return out;
}

test('view switcher buttons and the search entry expose their labels', () => {
    const { r, o } = start();
    o.show(); r.advance(1200);
    for (const button of [o._workspaceViewButton, o._appsViewButton]) {
        assert.ok(button.label_actor, 'label_actor set');
        assert.equal(button.label_actor, button.children[0], 'names the visible label');
    }
    assert.equal(o._workspaceViewButton.accessible_name, 'Windows', 'St needs an explicit accessible_name');
    assert.equal(o._appsViewButton.accessible_name, 'Applications');
    const label = o._appsViewButton.label_actor;
    label.text = 'Apps'; label.emit('notify::text');
    assert.equal(o._appsViewButton.accessible_name, 'Apps', 'follows label changes');
    assert.equal(o.searchEntry.accessible_name, 'Search applications, files or enter a URL…');
    o.hide(); r.advance(800); finish(r);
});

test('app grid buttons announce the full application name', () => {
    const { r } = start();
    const names = ['Files', 'A very long application name that the grid label ellipsizes'];
    const grid = new (A.symbol(r, 'AppGrid'))();
    for (const [index, name] of names.entries()) {
        const entry = { ...A.symbol(r, '_buildAppSearchMetadata')(name, '', '', index + '.desktop'),
            app: { get_name: () => name, get_windows: () => [], activate() {} } };
        const button = grid._makeButton(entry);
        assert.equal(button.accessible_name, name);
        assert.equal(button.label_actor?.style_class, 'cmo-app-label');
    }
    grid.destroy?.();
    finish(r);
});

test('window previews are named after their window and follow title changes', () => {
    const { r, o } = start();
    o.show(); r.advance(1200);
    const clones = o.workspacesView.getActiveWorkspace()._monitors.flatMap(monitor => monitor._windows);
    assert.ok(clones.length > 0);
    for (const clone of clones) {
        const accessible = clone.actor.get_accessible();
        assert.equal(accessible.name, clone.metaWindow.title);
        assert.equal(accessible.role, 42, 'PUSH_BUTTON role');
    }
    const clone = clones[0];
    clone.metaWindow.title = 'Renamed document';
    clone.metaWindow.emit('notify::title');
    assert.equal(clone.actor.get_accessible().name, 'Renamed document');
    const overlays = clones.map(c => c.overlay).filter(Boolean);
    assert.ok(overlays.length > 0, 'previews have overlays');
    for (const overlay of overlays) assert.equal(overlay.closeButton.accessible_name, 'Close window');
    o.hide(); r.advance(800); finish(r);
});

test('search result rows are named after their visible title', () => {
    const { r, o } = start();
    o.show(); r.advance(1200);
    o.searchEntry.set_text('Window');
    r.advance(1000);
    const rows = find(o.searchResultsPanel.actor, actor => actor.style_class === 'cmo-result' && actor.reactive);
    assert.ok(rows.length > 0, 'search produced rows');
    for (const row of rows) {
        assert.ok(row.label_actor, 'row has a label');
        assert.equal(row.accessible_name, row.label_actor.text);
    }
    o.hide(); r.advance(800); finish(r);
});

test('keyboard selection moves key focus to the window preview for screen readers', () => {
    const { r, o } = start({ count: 3 });
    o.show(); r.advance(1200);
    const workspace = o.workspacesView.getActiveWorkspace();
    const monitor = workspace._monitors[0];
    assert.ok(monitor._windows.length >= 2);
    o._focusWorkspacesView('first');
    assert.equal(r.stage.get_key_focus(), monitor._windows[0].actor, 'first window focused');
    assert.ok(o._getWorkspacesActor().contains(r.stage.get_key_focus()), 'key events still bubble to WorkspacesView');
    workspace._keyboardNavigation = true;
    monitor.selectIndex(1);
    assert.equal(r.stage.get_key_focus(), monitor._windows[1].actor, 'focus follows the selection');
    // The Overview's stage fallback still routes navigation keys from a focused preview.
    const before = workspace._activeClone;
    o._onStageKeyPress(r.stage, { get_key_symbol: () => r.imports.gi.Clutter.KEY_Left,
        get_key_code: () => 0, get_state: () => 0 });
    assert.notEqual(workspace._activeClone, before, 'Left moved the selection from a focused preview');
    assert.equal(r.stage.get_key_focus(), workspace._activeClone.actor);
    o.hide(); r.advance(800); finish(r);
});

test('the empty workspace message is measured with its own font, so it is not cut short', () => {
    const { r, o } = start({ count: 0 });
    // St resolves the style of a widget when it is mapped. Until then a label
    // measures with the default font, which is smaller than the message's.
    const { Bin } = r.imports.gi.St, measure = Bin.prototype.get_preferred_width;
    Bin.prototype.get_preferred_width = function (...args) {
        if (this.style_class !== 'cmo-empty-workspace') return measure.apply(this, args);
        const width = this.get_first_child()?.styleEnsured ? 189 : 165;
        return [1, width];
    };
    try {
        o.show(); r.advance(1200);
        const [message] = find(o._group, actor => actor.style_class === 'cmo-empty-workspace' && actor.visible);
        assert.ok(message, 'an empty workspace says so');
        assert.equal(message.width, 189);
        o.hide(); r.advance(800); finish(r);
    } finally { Bin.prototype.get_preferred_width = measure; }
});

test('an arrow with nowhere to go still moves key focus to the preview the pointer selected', () => {
    const { r, o } = start({ count: 3 });
    o.show(); r.advance(1200);
    const workspace = o.workspacesView.getActiveWorkspace();
    const monitor = workspace._monitors[0], view = o._getWorkspacesActor();
    const last = monitor._windows.length - 1;
    const { KEY_Right } = r.imports.gi.Clutter;
    const right = () => o._onStageKeyPress(r.stage, { get_key_symbol: () => KEY_Right, get_key_code: () => 0, get_state: () => 0 });
    // Find the preview at the right edge, then hand its selection to the pointer.
    workspace._keyboardNavigation = true; monitor.selectIndex(last);
    for (let i = 0; i < 5; i++) right();
    const edge = workspace._activeClone;
    view.grab_key_focus();
    workspace._keyboardNavigation = false; monitor.selectIndex(monitor._windows.indexOf(edge));
    assert.equal(r.stage.get_key_focus(), view, 'the pointer does not move key focus');
    right();
    assert.equal(workspace._activeClone, edge, 'nothing lies to the right');
    assert.equal(r.stage.get_key_focus(), edge.actor, 'a screen reader hears the selected window');
    o.hide(); r.advance(800); finish(r);
});

test('pointer selection and search typing never have key focus taken by a preview', () => {
    const { r, o } = start({ count: 3 });
    o.show(); r.advance(1200);
    const workspace = o.workspacesView.getActiveWorkspace();
    const monitor = workspace._monitors[0];
    o._focusSearchEntry();
    const entryFocus = r.stage.get_key_focus();
    workspace._keyboardNavigation = true;
    monitor.selectIndex(1);
    assert.equal(r.stage.get_key_focus(), entryFocus, 'the search entry keeps focus');
    o._focusWorkspacesView();
    workspace._keyboardNavigation = false;
    monitor.selectIndex(0);
    const focus = r.stage.get_key_focus();
    assert.ok(focus === o._getWorkspacesActor() || focus === monitor._windows[0].actor,
        'hover never moves focus onto another preview');
    assert.notEqual(focus, monitor._windows[1].actor);
    o.hide(); r.advance(800); finish(r);
});

test('pointer selection releases stale preview focus left by arrow keys', () => {
    const { r, o } = start({ count: 3 });
    o.show(); r.advance(1200);
    const workspace = o.workspacesView.getActiveWorkspace();
    const monitor = workspace._monitors[0];
    const view = o._getWorkspacesActor();
    o._focusWorkspacesView('first');
    workspace._keyboardNavigation = true;
    monitor.selectIndex(1);
    assert.equal(r.stage.get_key_focus(), monitor._windows[1].actor);
    // The pointer takes over on another preview.
    workspace._keyboardNavigation = false;
    monitor.selectIndex(2);
    assert.equal(r.stage.get_key_focus(), view, 'focus returns to WorkspacesView, no stale announcement');
    // Hovering the preview that already has focus keeps it.
    workspace._keyboardNavigation = true; monitor.selectIndex(0);
    workspace._keyboardNavigation = false; monitor.selectIndex(0);
    assert.equal(r.stage.get_key_focus(), monitor._windows[0].actor);
    // The next arrow continues from the pointer's selection and focuses it.
    workspace._keyboardNavigation = false; monitor.selectIndex(2);
    o._onStageKeyPress(r.stage, { get_key_symbol: () => r.imports.gi.Clutter.KEY_Left,
        get_key_code: () => 0, get_state: () => 0 });
    assert.equal(r.stage.get_key_focus(), workspace._activeClone.actor);
    assert.notEqual(workspace._activeClone, monitor._windows[2]);
    o.hide(); r.advance(800); finish(r);
});

test('px() converts logical pixels with the Cinnamon UI scale', () => {
    const { r } = start({ scale: 2 });
    assert.equal(A.symbol(r, 'px')(6), 12);
    r.shell.ui_scale = 1;
    assert.equal(A.symbol(r, 'px')(6), 6);
    r.shell.ui_scale = 0;
    assert.equal(A.symbol(r, 'px')(6), 6, 'invalid scale falls back to 1');
    r.shell.ui_scale = 2;
    finish(r);
});

test('foreground entrance offsets scale with the UI scale', () => {
    for (const scale of [1, 2]) {
        const { r, o } = start({ scale });
        o.show();
        assert.equal(o.searchEntry.translation_y, 4 * scale, 'scale ' + scale);
        r.advance(1200);
        assert.equal(o.searchEntry.translation_y, 0);
        o.hide(); r.advance(800); finish(r);
    }
});

test('workspace edge zones for window drags scale with the UI scale', () => {
    for (const [scale, expected] of [[1, null], [2, 'left']]) {
        const { r, o } = start({ scale });
        o.show(); r.advance(1200);
        const monitor = { x: 0, y: 0, width: 1366 * scale, height: 768 * scale };
        // 40 px is outside the 34 px edge at 1x and inside the 56 px minimum at 2x.
        const direction = o.workspacesView._edgeDirectionAt(40, 300, monitor);
        const Meta = r.imports.gi.Meta;
        assert.equal(direction === Meta.MotionDirection.LEFT ? 'left' : direction, expected, 'scale ' + scale);
        o.hide(); r.advance(800); finish(r);
    }
});

// Key focus stays in the search field while the arrows move the highlighted
// result, so a screen reader hears nothing unless the result is announced.
function announcements(r) {
    const spoken = [], get = r.Actor.prototype.get_accessible;
    r.Actor.prototype.get_accessible = function () {
        const accessible = get.call(this);
        accessible.emit = (signal, text) => spoken.push([signal, text]);
        return accessible;
    };
    return { take: () => spoken.splice(0).filter(([signal]) => signal === 'announcement').map(([, text]) => text),
        restore: () => { r.Actor.prototype.get_accessible = get; } };
}

test('the highlighted search result is announced while key focus stays in the field', () => {
    const { r, o } = start();
    const entries = ['Archive', 'Arcade', 'Architect'].map((name, i) => ({
        ...A.symbol(r, '_buildAppSearchMetadata')(name, '', '', i + '.desktop'), app: { get_name: () => name, get_windows: () => [], activate() {} } }));
    A.owner(r, 'getAppCatalog').getAppCatalog = () => entries;
    const heard = announcements(r), { Clutter } = r.imports.gi;
    o.show(); r.advance(1200); heard.take();
    const type = text => { o._focusSearchEntry(); o.searchEntry.set_text(text); r.advance(170); };
    const press = symbol => o._onSearchEntryKeyPress(o.searchEntry.clutter_text, { get_key_symbol: () => symbol, get_state: () => 0 });
    type('arc');
    const names = [...o.searchResultsPanel._resultButtons].map(button => button.accessible_name);
    assert.deepEqual(heard.take(), [names[0]], 'the result Enter would open');
    type('arch');
    const again = heard.take();
    assert.ok(again.length <= 1, 'typing on repeats nothing that did not change');
    press(Clutter.KEY_Down);
    assert.deepEqual(heard.take(), [o.searchResultsPanel._selectedResult.accessible_name]);
    press(Clutter.KEY_Up);
    assert.deepEqual(heard.take(), [o.searchResultsPanel._resultButtons[0].accessible_name]);
    // Real focus on a row is announced by the toolkit itself.
    o.searchResultsPanel.focusFirst();
    assert.deepEqual(heard.take(), []);
    type(''); r.advance(300); heard.take();
    type('arc');
    assert.equal(heard.take().length, 1, 'a new search starts over');
    heard.restore(); o.hide(); r.advance(1000); finish(r);
});

test('the longer label of the view switcher fits its half', () => {
    // German: Fenster / Anwendungen. Both halves have the same width.
    const r = createRuntime({ translations: { Windows: 'Fenster', Applications: 'Anwendungsprogramme' } });
    r.modules.extension.enable();
    const o = A.overview(r);
    o.show(); r.advance(1200);
    for (const button of [o._workspaceViewButton, o._appsViewButton]) {
        const text = button.get_first_child().get_preferred_width(-1)[1];
        assert.ok(button.width >= text + 30, `${button.accessible_name}: ${text} px and its padding in ${button.width}`);
    }
    assert.equal(o._workspaceViewButton.width, o._appsViewButton.width);
    o.hide(); r.advance(1000); finish(r);
});

test('a search that finds nothing is announced, not only shown', () => {
    const { r, o } = start();
    A.owner(r, 'getAppCatalog').getAppCatalog = () => [];
    r.extensionSettingsInstances.at(-1).changeValue('search-web', false);
    const heard = announcements(r);
    o.show(); r.advance(1200); heard.take();
    const type = text => { o._focusSearchEntry(); o.searchEntry.set_text(text); r.advance(1500);
        while (r.io.length) r.io.shift()(); r.advance(500); };
    type('zzqqzz');
    assert.deepEqual(heard.take(), ['No results found']);
    o.searchResultsPanel._syncEmptyState();
    assert.deepEqual(heard.take(), [], 'nothing changed');
    type('zzqqzzk');
    assert.deepEqual(heard.take(), ['No results found'], 'the message left while this text was searched');
    heard.restore(); o.hide(); r.advance(1000); finish(r);
});

test('changing workspace from the keyboard announces it, and the empty view has a name', () => {
    const r = createRuntime();
    configureWindows(r, 2, 2);
    r.windowActors.forEach(actor => { actor.meta_window.get_workspace = () => r.workspaceSet[0]; });
    r.main.getWorkspaceName = index => 'Workspace ' + (index + 1);
    r.modules.extension.enable();
    const o = A.overview(r), heard = announcements(r);
    o.show(); r.advance(1200);
    assert.equal(o.workspacesView.actor.accessible_name, 'Windows');
    heard.take();
    r.workspaceSet[1].activate(0); r.advance(600);
    assert.deepEqual(heard.take(), ['Workspace 2, No open windows']);
    r.workspaceSet[0].activate(0); r.advance(600);
    assert.deepEqual(heard.take(), ['Workspace 1']);
    heard.restore(); o.hide(); r.advance(1000); finish(r);
});

test('context menus and their items have names', () => {
    const r = createRuntime();
    const controller = new (A.symbol(r, 'AppContextMenuController'))(), source = new r.Actor();
    controller.open({ title: 'report.pdf', items: [{ label: 'Open', icon: 'x', action() {} }, null,
        { label: 'Open with', icon: 'x', submenu: [{ label: 'Viewer', icon: 'x', action() {} }] }] }, source);
    assert.equal(controller._menu.actor.accessible_name, 'report.pdf');
    const items = controller._menu.items.filter(item => item.label?.text);
    assert.deepEqual([...items].map(item => item.actor.accessible_name), ['report.pdf', 'Open', 'Open with']);
    assert.equal(items[2].menu.items[0].actor.accessible_name, 'Viewer');
    controller.destroy(); source.destroy(); A.symbol(r, 'release')(); r.advance(500);
    assert.deepEqual(r.errors, []);
});

console.log(`Accessibility/scale regressions: ${failed ? 'FAIL' : 'PASS'} (${passed} passed, ${failed} failed; simulated runtime)`);
if (failed) process.exitCode = 1;
