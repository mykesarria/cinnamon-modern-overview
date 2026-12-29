#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const A = require('./access');
const { createRuntime } = require('./runtime-harness');
let passed = 0, failed = 0;
function test(name, callback) {
    try { callback(); passed++; console.log('PASS ' + name); }
    catch (error) {
        failed++;
        console.error('FAIL ' + name + ': ' + error.message.split('\n')[0]);
        console.error(error.stack.split('\n').filter(line => /^    at /.test(line)).slice(0, 2).join('\n'));
    }
}

function setup({ apps = ['Firefox', 'Files'], windows = 0, opening = false } = {}) {
    const r = createRuntime();
    const launched = [], uris = [], commands = [];
    const entries = apps.map(name => ({
        ...A.symbol(r, '_buildAppSearchMetadata')(name, '', '', name.toLowerCase() + '.desktop'),
        app: { get_name: () => name, get_n_windows: () => 0, activate: () => launched.push(name) }
    }));
    A.owner(r, 'getAppCatalog').getAppCatalog = () => entries;
    r.imports.gi.Gio.app_info_launch_default_for_uri = uri => uris.push(uri);
    r.imports.misc.util.trySpawn = argv => { commands.push(Array.from(argv)); return 123; };
    const liveWindows = [];
    r.imports.misc.windowUtils.createWindowClone = () => [{ actor: new r.Actor(), x: 0, y: 0 }];
    r.imports.ui.dnd.makeDraggable = actor => {
        const drag = new r.Emitter();
        actor.connect('destroy', () => drag.disconnectAll());
        return drag;
    };
    for (let index = 0; index < windows; index++) {
        let real = new r.Actor();
        const win = Object.assign(new r.Emitter(), {
            title: 'Window ' + index, minimized: false,
            get_frame_rect: () => ({ x: 0, y: 0, width: 600, height: 400 }),
            get_monitor: () => 0, get_workspace: () => r.workspace,
            get_stable_sequence: () => index, showing_on_its_workspace: () => true,
            is_on_all_workspaces: () => false, get_compositor_private: () => real,
            delete() {
                liveWindows.splice(liveWindows.indexOf(real), 1);
                real = null;
                r.workspace.emit('window-removed', win);
            }
        });
        real.meta_window = win; real.get_meta_window = () => win;
        liveWindows.push(real);
    }
    r.shell.get_window_actors = () => liveWindows;
    r.modules.extension.enable(); r.main.overview.toggle();
    if (!opening) r.advance(600);
    const overview = A.overview(r);
    const text = overview.searchEntry.clutter_text;
    const panel = overview.searchResultsPanel;
    const clutter = r.imports.gi.Clutter;
    return Object.assign(r, { overview, text, panel, launched, uris, commands,
        tab(reverse = false) {
            return r.stage.emit('captured-event', {
                type: () => clutter.EventType.KEY_PRESS,
                get_key_symbol: () => reverse ? clutter.KEY_ISO_Left_Tab : clutter.KEY_Tab, get_flags: () => 0,
                get_state: () => reverse ? clutter.ModifierType.SHIFT_MASK : 0
            });
        },
        query(value) { overview._focusSearchEntry(); overview.searchEntry.set_text(value); r.advance(170); },
        enter() { text.emit('activate'); },
        flushFiles() { r.advance(240); while (r.io.length) r.io.shift()(); },
        finish() {
            r.modules.extension.disable(); r.advance(1000);
            while (r.io.length) r.io.shift()();
            assert.equal(r.timers.size, 0);
            assert.equal(r.modalCount, 0);
            assert.equal(r.stage._handlers.size, 0);
            assert.deepEqual(r.errors, []);
        }
    });
}

function labels(actor) {
    return [actor.text || '', ...actor.children.flatMap(labels)].join(' ');
}

test('Tab focuses Apps directly and survives the opening animation completion', () => {
    const r = setup({ opening: true });
    r.focusHistory.length = 0;
    assert.equal(r.tab(true), true);
    r.advance(1000);
    const buttons = r.overview.appGrid._buttons;
    assert.ok(buttons.length > 1);
    assert.equal(r.overview._viewMode, 'apps');
    assert.equal(r.stage.get_key_focus(), buttons[buttons.length - 1]);
    assert.equal(r.focusHistory.includes(r.text), false, 'Tab temporarily focused search');
    r.finish();
});

test('rapid Tab switches settle on the last view without stale focus or activation timers', () => {
    const r = setup();
    assert.equal(r.overview._activationController._timeoutId, 0,
        'a stably open Overview should have no pending close timer');
    r.focusHistory.length = 0;
    for (let i = 0; i < 7; i++) { assert.equal(r.tab(), true); r.advance(20); }
    r.advance(1000);
    assert.equal(r.overview._shown, true);
    assert.equal(r.overview._viewMode, 'apps');
    assert.equal(r.overview.appGrid.actor.visible, true);
    assert.equal(r.overview.workspacesView.actor.visible, false);
    assert.equal(r.stage.get_key_focus(), r.overview.appGrid._buttons[0]);
    assert.equal(r.focusHistory.includes(r.text), false);
    r.finish();
});

test('Tab into an empty app catalog focuses the grid and still permits typing', () => {
    const r = setup({ apps: [] });
    r.tab(); r.advance(500);
    assert.equal(r.stage.get_key_focus(), r.overview.appGrid.actor);
    assert.equal(r.stage.emit('key-press-event', {
        get_key_symbol: () => 0, get_key_unicode: () => 'a', get_state: () => 0, get_flags: () => 0
    }), true);
    assert.equal(r.text.get_text(), 'a');
    r.finish();
});

test('Tab retries focus after layout and cancels the retry if typing changes the view', () => {
    for (const typeBeforeLayout of [false, true]) {
        const r = setup();
        r.overview._prepareViewMode('apps');
        const last = r.overview.appGrid._buttons.at(-1);
        const focus = last.grab_key_focus.bind(last);
        let attempts = 0;
        last.grab_key_focus = () => { if (attempts++ > 0) focus(); };
        r.tab(true);
        assert.notEqual(r.overview._focusIdleId, 0);
        if (typeBeforeLayout) r.query('firefox');
        r.advance(500);
        assert.equal(r.stage.get_key_focus(), typeBeforeLayout ? r.text : last);
        assert.equal(r.overview._viewMode, typeBeforeLayout ? 'search' : 'apps');
        r.finish();
    }
});

test('closing all previews leaves Overview open with the empty workspace available', () => {
    const r = setup({ windows: 2 });
    const monitor = r.overview.workspacesView._workspaces[0]._monitors[0];
    monitor._windows[0].closeWindow();
    assert.equal(monitor._windows.length, 1);
    monitor._windows[0].closeWindow();
    r.advance(600);
    assert.equal(monitor._windows.length, 0);
    assert.equal(monitor._emptyPlaceHolder.visible, true);
    assert.equal(r.overview._shown, true);
    assert.equal(r.modalCount, 1);
    assert.equal(r.tab(), true); r.advance(300);
    r.query('firefox'); r.enter();
    assert.deepEqual(r.launched, ['Firefox']);
    assert.deepEqual(r.uris, []);
    r.finish();
});

test('typing highlights the first app without taking editing focus and Enter launches it', () => {
    const r = setup();
    r.query('firefox');
    const first = r.panel._resultButtons[0];
    assert.match(labels(first), /Firefox/);
    assert.equal(r.panel._selectedResult, first);
    assert.equal(r.stage.get_key_focus(), r.text);
    assert.ok(first.pseudoClasses.has('active'));
    r.enter();
    assert.deepEqual(r.launched, ['Firefox']);
    assert.deepEqual(r.uris, []);
    r.finish();
});

test('a search result opens its app menu without mounting Apps', () => {
    const r = setup();
    r.query('firefox');
    assert.equal(r.overview.appGrid, null);
    assert.equal(r.panel.openSelectedContextMenu(), true);
    r.advance(0);
    assert.equal(r.overview._searchAppMenu.isOpen(), true);
    assert.equal(r.overview.appGrid, null);
    r.overview.showWorkspaces(); r.advance(300);
    assert.equal(r.overview._searchAppMenu.isOpen(), false);
    assert.equal(r.modalCount, 1);
    r.finish();
});

test('Search Home and End select list boundaries while preserving editing focus', () => {
    const r = setup({ apps: Array.from({ length: 8 }, (_, index) => 'App ' + index) });
    r.query('app');
    const event = (name, modifiers = 0) => ({
        get_key_symbol: () => r.imports.gi.Clutter['KEY_' + name],
        get_state: () => modifiers, get_flags: () => 0
    });
    for (const [key, index] of [['End', r.panel._resultButtons.length - 1], ['Home', 0],
        ['KP_End', r.panel._resultButtons.length - 1], ['KP_Home', 0]]) {
        assert.equal(r.text.emit('key-press-event', event(key)), true);
        assert.equal(r.panel._selectedResult, r.panel._resultButtons[index]);
        assert.equal(r.stage.get_key_focus(), r.text);
        assert.equal(r.text.get_text(), 'app');
    }
    for (const mask of [r.imports.gi.Clutter.ModifierType.CONTROL_MASK,
        r.imports.gi.Clutter.ModifierType.MOD1_MASK, r.imports.gi.Clutter.ModifierType.SUPER_MASK]) {
        assert.equal(r.text.emit('key-press-event', event('End', mask)), false);
        assert.equal(r.panel._selectedResult, r.panel._resultButtons[0]);
    }
    // The same boundary keys also work when a result row owns keyboard focus.
    r.panel.focusFirst();
    assert.equal(r.panel._onResultKeyPress(r.panel._resultButtons[0], event('End')), true);
    assert.equal(r.stage.get_key_focus(), r.panel._resultButtons.at(-1));
    assert.equal(r.panel._onResultKeyPress(r.panel._resultButtons.at(-1), event('Home')), true);
    assert.equal(r.stage.get_key_focus(), r.panel._resultButtons[0]);
    r.finish();
});

test('Search Page keys retain selection and entry Menu or Shift+F10 opens the highlighted result menu', () => {
    const apps = Array.from({ length: 8 }, (_, index) => 'App ' + index);
    const r = setup({ apps });
    let contextSource = null, contextApp = null;
    r.panel._onOpenAppContextMenu = (app, source) => {
        contextApp = app; contextSource = source;
    };
    r.query('app');
    r.panel._scrollView.height = 200;
    r.panel._scrollView.get_vscroll_bar().get_adjustment().page_size = 200;
    r.panel._resultButtons.forEach((button, index) => { button.y = index * 40; });
    const event = (name, modifiers = 0) => ({
        get_key_symbol: () => r.imports.gi.Clutter['KEY_' + name],
        get_state: () => modifiers, get_flags: () => 0
    });
    assert.equal(r.text.emit('key-press-event', event('Page_Down')), true);
    assert.equal(r.panel._selectedResult, r.panel._resultButtons[5]);
    assert.equal(r.stage.get_key_focus(), r.text);
    assert.equal(r.text.emit('key-press-event', event('Menu')), true);
    assert.equal(contextSource, r.panel._resultButtons[5]);
    assert.equal(r.overview.searchEntry._menu.isOpen, false);
    contextSource = null;
    assert.equal(r.text.emit('key-press-event', event('KP_Page_Up')), true);
    assert.equal(r.panel._selectedResult, r.panel._resultButtons[0]);
    assert.equal(r.text.emit('key-press-event', event('F10',
        r.imports.gi.Clutter.ModifierType.SHIFT_MASK)), true);
    assert.equal(contextSource, r.panel._resultButtons[0]);
    contextSource = null;
    // A highlighted result without actions opens nothing, never Copy/Paste.
    const open = r.panel._resultButtons[0]._overviewOpenContext;
    delete r.panel._resultButtons[0]._overviewOpenContext;
    assert.equal(r.text.emit('key-press-event', event('Menu')), true);
    assert.equal(contextSource, null);
    assert.equal(r.overview.searchEntry._menu.isOpen, false);
    r.panel._resultButtons[0]._overviewOpenContext = open;
    assert.equal(r.panel.openSelectedContextMenu(), true);
    assert.equal(contextSource, r.panel._resultButtons[0]);
    assert.equal(contextApp.get_name(), 'App 0');
    assert.equal(r.stage.get_key_focus(), r.text);
    r.finish();
});

test('Search Page keys move five positions regardless of viewport or focus owner', () => {
    const r = setup({ apps: Array.from({ length: 8 }, (_, index) => 'App ' + index) });
    r.query('app');
    const panel = r.panel, rows = panel._resultButtons;
    const event = name => ({ get_key_symbol: () => r.imports.gi.Clutter['KEY_' + name], get_state: () => 0, get_flags: () => 0 });
    const press = name => r.text.emit('key-press-event', event(name));
    for (const height of [90, 160, 1000]) {
        panel._scrollView.height = height;
        panel._scrollView.get_vscroll_bar().get_adjustment().page_size = height;
        panel._selectResultAt(0, false);
        assert.equal(press('Page_Down'), true);
        assert.equal(panel._selectedResult, rows[5]);
        assert.equal(r.stage.get_key_focus(), r.text);
        assert.equal(press('KP_Page_Down'), true);
        assert.equal(panel._selectedResult, rows.at(-1));
        assert.equal(press('Page_Up'), true);
        assert.equal(panel._selectedResult, rows[rows.length - 6]);
        assert.equal(press('KP_Page_Up'), true);
        assert.equal(panel._selectedResult, rows[0]);
    }
    panel._focusResultAt(0);
    assert.equal(panel._onResultKeyPress(rows[0], event('KP_Page_Down')), true);
    assert.equal(r.stage.get_key_focus(), rows[5]);
    assert.equal(panel._onResultKeyPress(rows[5], event('Page_Up')), true);
    assert.equal(r.stage.get_key_focus(), rows[0]);
    r.finish();
});

test('Apps Home, End, Page and keyboard context-menu keys keep their grid navigation', () => {
    const apps = Array.from({ length: 16 }, (_, index) => 'App ' + index);
    const r = setup({ apps });
    r.tab(); r.advance(200);
    const grid = r.overview.appGrid, clutter = r.imports.gi.Clutter;
    let menuSource = null;
    grid.openAppContextMenu = (_app, source) => { menuSource = source; return true; };
    const press = (button, name, modifiers = 0) => grid._onButtonKeyPress(button, {
        get_key_symbol: () => clutter['KEY_' + name], get_state: () => modifiers, get_flags: () => 0
    });
    assert.equal(press(grid._buttons[0], 'Page_Down'), true);
    const paged = r.stage.get_key_focus();
    assert.ok(paged._overviewGridIndex > 0);
    assert.equal(press(paged, 'KP_End'), true);
    assert.equal(r.stage.get_key_focus(), grid._buttons.at(-1));
    assert.equal(press(grid._buttons.at(-1), 'KP_Home'), true);
    assert.equal(r.stage.get_key_focus(), grid._buttons[0]);
    assert.equal(press(grid._buttons[0], 'Menu'), true);
    assert.equal(menuSource, grid._buttons[0]);
    assert.equal(press(grid._buttons[0], 'F10', clutter.ModifierType.SHIFT_MASK), true);
    assert.equal(menuSource, grid._buttons[0]);
    r.finish();
});

test('Enter evaluates a math result and opens the calculator instead of the web', () => {
    const r = setup();
    r.query('2+2');
    assert.match(labels(r.panel._resultButtons[0]), /= 4/);
    assert.equal(r.panel._selectedResult, r.panel._resultButtons[0]);
    r.enter();
    assert.deepEqual(r.commands, [['gnome-calculator', '--equation', '2+2\\n']]);
    assert.deepEqual(r.uris, []);
    r.finish();
});

test('a failed calculator spawn falls through to the next installed calculator', () => {
    const r = setup();
    r.imports.misc.util.trySpawn = argv => {
        r.commands.push(Array.from(argv));
        if (argv[0] !== 'qalculate-gtk') throw new Error('No such file or directory');
        return 123;
    };
    r.query('2+2'); r.enter();
    assert.deepEqual(r.commands, [
        ['gnome-calculator', '--equation', '2+2\\n'],
        ['qalculate-gtk', '2+2']
    ]);
    // A leading minus would be read as an option of the program.
    r.commands.length = 0; r.main.overview.toggle(); r.advance(600);
    r.query('-2+5'); r.enter();
    assert.deepEqual(r.commands.at(-1), ['qalculate-gtk', ' -2+5']);
    assert.equal(r.overview._shown, false);
    assert.deepEqual(r.uris, []);
    r.finish();
});

test('failed calculator launches preserve the copied result and leave Overview open', () => {
    const r = setup(), copied = [];
    // Util.spawn would show an error for every calculator that is not installed.
    r.imports.misc.util.spawn = () => { throw new Error('a missing calculator must stay silent'); };
    r.imports.misc.util.trySpawn = argv => { r.commands.push(Array.from(argv)); throw new Error('No such file or directory'); };
    r.imports.gi.St.Clipboard.get_default = () => ({ set_text(_selection, text) { copied.push(text); } });
    r.query('2+2'); r.enter();
    assert.deepEqual(r.commands.map(([program]) => program), ['gnome-calculator', 'qalculate-gtk', 'mate-calc', 'galculator', 'kcalc']);
    assert.deepEqual(copied, ['4']);
    assert.equal(r.overview._shown, true);
    assert.deepEqual(r.uris, []);
    r.finish();
});

test('files arriving after the web row become the first local result and handle pending Enter', () => {
    const r = setup();
    r.imports.gi.Cinnamon.DocSystem.get_default = () => ({ get_all: () => [{
        get_uri: () => 'file:///test-home/report.txt', get_display_name: () => 'report.txt', get_modified: () => 1
    }] });
    r.query('report'); r.enter();
    assert.deepEqual(r.uris, [], 'web launched before local file search finished');
    r.flushFiles();
    assert.deepEqual(r.uris, ['file:///test-home/report.txt']);
    assert.deepEqual(r.launched, []);
    r.finish();
});

test('file scoring still matches accents and filename separators', () => {
    const r = setup();
    r.imports.gi.Cinnamon.DocSystem.get_default = () => ({ get_all: () => [{
        get_uri: () => 'file:///test-home/Relatorio-final.pdf',
        get_display_name: () => 'Relatório-final.pdf',
        get_modified: () => 1
    }] });
    r.query('relatorio final');
    r.flushFiles();
    assert.ok(r.panel._resultButtons.some(button =>
        labels(button).includes('Relatório-final.pdf')));
    r.finish();
});

test('an arriving local file takes default selection while the entry keeps typing focus', () => {
    const r = setup();
    r.imports.gi.Cinnamon.DocSystem.get_default = () => ({ get_all: () => [{
        get_uri: () => 'file:///test-home/report.txt', get_display_name: () => 'report.txt', get_modified: () => 1
    }] });
    r.query('report'); r.flushFiles();
    assert.match(labels(r.panel._resultButtons[0]), /report.txt/);
    assert.equal(r.panel._selectedResult, r.panel._resultButtons[0]);
    assert.equal(r.stage.get_key_focus(), r.text);
    assert.deepEqual(r.uris, []);
    r.finish();
});

test('async file insertion preserves explicit selection and puts the web section last', () => {
    const r = setup();
    r.imports.gi.Cinnamon.DocSystem.get_default = () => ({ get_all: () => [{
        get_uri: () => 'file:///test-home/firefox.txt', get_display_name: () => 'firefox.txt', get_modified: () => 1
    }] });
    r.query('firefox');
    const app = r.panel._resultButtons[0];
    r.panel.focusFirst();
    r.flushFiles();
    assert.equal(r.panel._selectedResult, app);
    assert.equal(r.stage.get_key_focus(), app);
    assert.match(labels(r.panel._resultButtons[1]), /firefox.txt/);
    assert.match(labels(r.panel._resultButtons[2]), /Google/);
    const visibleText = labels(r.panel._content);
    assert.ok(visibleText.indexOf('Files') < visibleText.indexOf('Web'));
    r.finish();
});

test('Enter only opens a direct web address or an explicitly selected Web action', () => {
    const r = setup({apps: []});
    for (const query of ['x', 'report.pdf', 'unmatched query']) {
        r.query(query); r.enter(); r.enter();
        assert.deepEqual(r.uris, []);
        r.flushFiles(); r.enter();
        assert.deepEqual(r.uris, []);
        assert.equal(r.overview._shown, true);
    }
    r.panel.navigateFromSearchEntry(r.imports.gi.Clutter.KEY_End);
    r.enter();
    assert.deepEqual(r.uris, ['https://www.google.com/search?q=unmatched%20query']);
    r.finish();
    const url = setup();
    url.query('https://linuxmint.com/download.php'); url.enter();
    assert.deepEqual(url.uris, ['https://linuxmint.com/download.php']);
    url.finish();
});

test('a stalled filesystem callback cannot hold a pending Enter indefinitely', () => {
    const r = setup();
    r.query('unmatched query'); r.enter();
    r.advance(240);
    assert.equal(r.panel._fileSearchPending, true);
    assert.ok(r.io.length > 0, 'the filesystem request should be in flight');
    const deadline = r.timers.get(r.panel._fileSearchDeadlineId).at;
    const now = r.imports.gi.GLib.get_monotonic_time() / 1000;
    r.advance(deadline - now - 1);
    assert.deepEqual(r.uris, [], 'the search budget has not expired yet');
    r.advance(1);
    assert.deepEqual(r.uris, []);
    assert.equal(r.panel._fileSearchPending, false);
    assert.equal(r.panel._pendingActivation, false);
    while (r.io.length) r.io.shift()();
    assert.deepEqual(r.uris, [], 'a late backend callback must not send the query');
    r.finish();
});

test('changing query or disabling cancels a pending Enter and late file callbacks', () => {
    const r = setup();
    r.query('report'); r.enter(); r.advance(240);
    r.query('firefox');
    while (r.io.length) r.io.shift()();
    assert.deepEqual(r.uris, []);
    assert.deepEqual(r.launched, []);
    assert.equal(r.panel._selectedResult, r.panel._resultButtons[0]);
    r.query('notes'); r.enter(); r.advance(240);
    r.finish();
    assert.deepEqual(r.uris, []);
});

test('explicit navigation cancels pending Enter and keeps the chosen web action available', () => {
    const r = setup();
    r.query('report'); r.enter();
    r.panel.focusLast();
    r.flushFiles();
    assert.deepEqual(r.uris, [], 'navigation must cancel the earlier pending launch');
    r.panel.handleKey(r.imports.gi.Clutter.KEY_Return);
    assert.deepEqual(r.uris, ['https://www.google.com/search?q=report']);
    r.finish();
});

test('search settings: engine choice, web result off and file search off', () => {
    const r = setup({apps: []});
    const settings = r.extensionSettingsInstances.at(-1);
    settings.changeValue('search-engine', 'duckduckgo');
    r.query('unmatched query');
    assert.match(labels(r.panel._content), /DuckDuckGo/);
    r.panel.navigateFromSearchEntry(r.imports.gi.Clutter.KEY_End); r.enter();
    assert.deepEqual(r.uris, ['https://duckduckgo.com/?q=unmatched%20query']);
    r.uris.length = 0;
    r.advance(1000); r.main.overview.toggle(); r.advance(600);   // activation closed Overview
    settings.changeValue('search-engine', 'not-an-engine');
    assert.equal(A.symbol(r, 'preferences').searchEngine, 'google');

    settings.changeValue('search-web', false);
    r.query('another query');
    assert.ok(!/Web/.test(labels(r.panel._content)), 'no web section for plain text');
    assert.equal(r.panel._webResult, null);
    r.panel.navigateFromSearchEntry(r.imports.gi.Clutter.KEY_End); r.enter();
    assert.deepEqual(r.uris, [], 'nothing is sent to a search engine');
    r.query('https://linuxmint.com/');
    assert.ok(r.panel._webResult, 'typed addresses still open');
    r.enter();
    assert.deepEqual(r.uris, ['https://linuxmint.com/']);
    r.finish();

    const f = setup({apps: []});
    let scans = 0;
    f.imports.gi.Cinnamon.DocSystem.get_default = () => ({ get_all: () => { scans++; return []; } });
    f.extensionSettingsInstances.at(-1).changeValue('search-files', false);
    f.query('report');
    f.flushFiles();
    assert.equal(f.panel._fileSearchPending, false);
    assert.equal(f.io.length, 0, 'no home-folder enumeration was queued');
    assert.equal(scans, 0);
    f.finish();
});

test('Tab and Shift+Tab walk the results, also right after typing', () => {
    const r = setup();
    const clutter = r.imports.gi.Clutter;
    // Key focus stays in the field: what capture lets through reaches the entry.
    const tab = reverse => {
        const event = { type: () => clutter.EventType.KEY_PRESS, get_flags: () => 0,
            get_key_symbol: () => reverse ? clutter.KEY_ISO_Left_Tab : clutter.KEY_Tab,
            get_state: () => reverse ? clutter.ModifierType.SHIFT_MASK : 0 };
        return r.overview._onStageCapturedKeyEvent(r.stage, event) || r.text.emit('key-press-event', event);
    };
    const selected = () => r.panel._resultButtons.indexOf(r.panel._selectedResult);
    r.query('fi');
    assert.equal(selected(), 0);
    assert.equal(tab(false), true);
    assert.equal(selected(), 1);
    assert.equal(tab(true), true);
    assert.equal(selected(), 0);
    assert.equal(r.overview._viewMode, 'search');

    // Before the results are on screen the key belongs to what was typed.
    r.query('');
    r.advance(300);
    r.overview._focusSearchEntry();
    r.overview.searchEntry.set_text('fi');
    assert.notEqual(r.overview._viewMode, 'search', 'the results are still pending');
    tab(false);
    r.advance(300);
    assert.equal(r.overview.searchEntry.get_text(), 'fi', 'the text is not thrown away');
    assert.equal(r.overview._viewMode, 'search');
    r.finish();
});

test('entry popup owns Escape and Tab, closes on hide and destroys on disable', () => {
    const r = setup();
    r.query('fire');
    const entry = r.overview.searchEntry, menu = entry._menu;
    entry.clutter_text.emit('button-press-event', {get_button: () => 3});
    assert.equal(menu.isOpen, true);
    const key = symbol => ({type: () => r.imports.gi.Clutter.EventType.KEY_PRESS,
        get_key_symbol: () => symbol, get_state: () => 0, get_flags: () => 0});
    const {KEY_Tab, KEY_ISO_Left_Tab, KEY_Down, KEY_Up, KEY_Return, KEY_space} = r.imports.gi.Clutter;
    const selected = r.panel._selectedResult, activated = r.apps?.launched?.length;
    // Nothing is chosen in the menu yet: these keys must not reach the
    // result that is highlighted behind it.
    for (const symbol of [KEY_Return, KEY_space]) {
        assert.equal(r.overview._onStageCapturedKeyEvent(r.stage, key(symbol)), true);
        assert.equal(menu.isOpen, true);
        assert.equal(entry.get_text(), 'fire');
    }
    for (const symbol of [KEY_Tab, KEY_ISO_Left_Tab, KEY_Down, KEY_Up]) {
        r.stage.set_key_focus(entry.clutter_text);
        assert.equal(r.overview._onStageCapturedKeyEvent(r.stage, key(symbol)), true);
        assert.equal(menu.actor.contains(r.stage.get_key_focus()), true, 'the arrows and Tab enter the menu');
        // From there on the menu's own items handle the keys.
        assert.equal(r.overview._onStageCapturedKeyEvent(r.stage, key(symbol)), false);
        assert.equal(r.overview._onStageCapturedKeyEvent(r.stage, key(KEY_Return)), false);
        assert.equal(menu.isOpen, true);
    }
    assert.equal(r.panel._selectedResult, selected);
    assert.equal(r.apps?.launched?.length, activated);
    // Typing goes on in the field, without the menu.
    r.stage.set_key_focus(entry.clutter_text);
    assert.equal(r.overview._onStageCapturedKeyEvent(r.stage, key(97)), false);
    assert.equal(menu.isOpen, false);
    entry.emit('popup-menu');
    assert.equal(menu.isOpen, true);
    // Key focus stays in the entry, so Escape must close the menu from here.
    assert.equal(r.overview._onStageCapturedKeyEvent(r.stage, key(r.imports.gi.Clutter.KEY_Escape)), true);
    assert.equal(menu.isOpen, false);
    assert.equal(r.overview._viewMode, 'search', 'only the menu closes');
    // Whatever closes it (Escape, Copy, Paste), typing goes on in the field.
    r.stage.set_key_focus(null);
    entry.emit('popup-menu');
    r.overview._onStageCapturedKeyEvent(r.stage, key(KEY_Down));
    menu.close(false);
    assert.ok(r.stage.get_key_focus() === entry.clutter_text, 'the field has the keyboard again');
    assert.equal(r.overview._shown, true);
    entry.emit('popup-menu');
    r.overview.hide();
    assert.equal(menu.isOpen, false);
    r.advance(500);
    r.overview.show();
    r.advance(400);
    assert.equal(r.overview.searchEntry, entry, 'cached entry must retain exactly one native menu');
    entry.emit('popup-menu');
    r.finish();
    assert.equal(menu.actor.destroyed, true);
    assert.equal(r.main.uiGroup.children.includes(menu.actor), false);
    assert.equal(entry._menu, undefined);
});

test('typing or pasting over the selected search text stays in Search', () => {
    const r = setup();
    r.query('fire');
    const { overview, stage } = r, entry = overview.searchEntry, text = entry.clutter_text;
    const change = value => { entry.text = value; text.text = value; text.emit('text-changed'); };
    stage.set_key_focus(text);
    const seen = new Set();
    const watch = () => { seen.add(overview._viewMode); seen.add(stage.get_key_focus() === text ? 'field' : 'elsewhere'); };
    // ClutterText deletes the selection and then inserts, in one dispatch.
    change(''); watch(); change('f'); watch();
    r.advance(400); watch();
    assert.equal([...seen].join(), 'search,field');
    // Emptied for good, Search is left before the next frame.
    change(''); r.advance(20);
    assert.equal(overview._viewMode, 'workspaces');
    assert.ok(stage.get_key_focus() !== text);
    // A close in between leaves nothing behind.
    r.query('fire'); stage.set_key_focus(text);
    change(''); overview.hide(); r.advance(600);
    assert.equal(overview.visible, false);
    r.finish();
});

test('native layout signal manager connects once and releases persistent listeners', () => {
    const r = setup();
    const emitters = [r.themeContext, r.gtkSettings, r.main.layoutManager];
    const counts = emitters.map(emitter => emitter._handlers.size);
    r.overview.init();
    assert.deepEqual(emitters.map(emitter => emitter._handlers.size), counts);
    r.finish();
    assert.equal(r.overview._layoutSignals, null);
    for (let index = 0; index < emitters.length; index++)
        assert.ok(emitters[index]._handlers.size <= counts[index] - 1);
});

// Exercise the installed entry implementation too, using only shell API stubs.
const fs = require('fs'), vm = require('vm');
const nativeEntryPath = '/usr/share/cinnamon/js/ui/cinnamonEntry.js';
if (fs.existsSync(nativeEntryPath)) test('installed Cinnamon entry copies and pastes and native signals clean up', () => {
    const r = createRuntime();
    let clipboardText = 'pasted';
    r.imports.gi.St.Clipboard.get_default = () => ({
        get_text(_type, callback) { callback(null, clipboardText); },
        set_text(_type, text) { clipboardText = text; }
    });
    r.imports.gi.Clutter.get_current_event = () => ({get_coords: () => [0, 0],
        type: () => r.imports.gi.Clutter.EventType.BUTTON_RELEASE});
    r.imports.misc.params = {parse: (params, defaults) => ({...defaults, ...params})};
    r.imports.gi.GObject.Object = class {};
    r.Emitter.prototype.signalHandlerIsConnected = function(id) { return this._handlers.has(id); };
    const signals = vm.createContext({imports: r.imports, global: r.shell});
    vm.runInContext(fs.readFileSync('/usr/share/cinnamon/js/misc/signalManager.js', 'utf8'), signals);
    r.imports.misc.signalManager = {SignalManager: signals.SignalManager};
    const entryModule = vm.createContext({imports: r.imports, _: text => text});
    const source = fs.readFileSync(nativeEntryPath, 'utf8');
    vm.runInContext(source.slice(0, source.indexOf('var CapsLockWarning')), entryModule);
    r.imports.ui.cinnamonEntry = {addContextMenu: entryModule.addContextMenu};
    r.modules.extension.enable(); r.main.overview.toggle(); r.advance(600);
    const overview = A.overview(r);
    const entry = overview.searchEntry, text = entry.clutter_text, menu = entry._menu;
    text.position_to_coords = () => [false, 0, 0, 0];
    entry.transform_stage_point = () => [false, 0, 0];
    text.get_selection = () => text.get_text();
    text.delete_selection = () => text.set_text('');
    text.insert_text = value => text.set_text(value);
    entry.set_text('selected');
    entry.emit('popup-menu');
    assert.equal(menu.isOpen, true);
    menu._copyItem.emit('activate');
    assert.equal(clipboardText, 'selected');
    clipboardText = 'pasted';
    menu._pasteItem.emit('activate');
    assert.equal(entry.get_text(), 'pasted');
    overview.hide(); r.advance(500);
    overview.show(); r.advance(400);
    assert.equal(overview.searchEntry._menu, menu);
    entry.clutter_text.emit('button-press-event', {get_button: () => 3, get_coords: () => [0, 0]});
    assert.equal(menu.isOpen, true);
    r.modules.extension.disable(); r.advance(1000);
    while (r.io.length) r.io.shift()();
    assert.equal(r.modalCount, 0);
    assert.equal(r.stage._handlers.size, 0);
    assert.equal(r.timers.size, 0);
    assert.equal(menu.actor.destroyed, true);
    assert.equal(overview._layoutSignals, null);
    assert.deepEqual(r.errors, []);
});

test('Cinnamon 6.8 followed swipes open and close Modern Overview without the stock gesture path', () => {
    const r = createRuntime();
    const stockCalls = [];
    // Cinnamon 6.8's stock Overview owns a gesture API that pushes its own
    // modal and builds its own scene. It must stay dormant under the bridge.
    for (const name of ['gestureBegin', 'gestureUpdate', 'gestureEnd'])
        r.main.overview[name] = (...args) => { stockCalls.push(name); return name === 'gestureBegin'; };
    r.modules.extension.enable();
    const stock = r.main.overview;
    // ui/gestures/actions.js TrackedViewAction: begin, updates, one end.
    const swipe = (updates, target) => {
        assert.equal(stock.gestureBegin(), true, 'gestureBegin accepts an idle overview');
        for (const progress of updates) stock.gestureUpdate(progress);
        stock.gestureEnd(target, 200);
        r.advance(700);
    };
    const overview = () => A.overview(r);

    swipe([0.2, 0.3], 0);
    assert.equal(stock.visible, false, 'a cancelled opening swipe leaves the overview closed');
    swipe([0.4, 0.7, 0.9], 1);
    assert.equal(stock.visible, true, 'a committed opening swipe shows Modern Overview');
    assert.equal(overview()._shown, true);
    assert.equal(stock.animationInProgress, false);
    swipe([0.8, 0.6], 1);
    assert.equal(stock.visible, true, 'a cancelled closing swipe keeps it open');
    swipe([0.6, 0.2], 0);
    assert.equal(stock.visible, false, 'a committed closing swipe hides it');
    assert.equal(overview()?._shown ?? false, false);
    assert.equal(r.main.modalCount, 0, 'no modal grab survives the swipes');
    assert.deepEqual(stockCalls, [], 'the stock gesture path never runs');

    // One swipe at a time: a second begin during a swipe is refused.
    assert.equal(stock.gestureBegin(), true);
    assert.equal(stock.gestureBegin(), false, 'an overlapping swipe is refused');
    stock.gestureEnd(0, 0); r.advance(700);

    r.modules.extension.disable();
    stock.gestureBegin();
    assert.deepEqual(stockCalls, ['gestureBegin'], 'disable restores the stock gesture API');
});

if (failed) {
    console.error(`Overview workflow regressions: FAIL (${failed} failed, ${passed} passed)`);
    process.exitCode = 1;
} else console.log(`Overview workflow regressions: PASS (${passed} scenarios; simulated Cinnamon runtime)`);
