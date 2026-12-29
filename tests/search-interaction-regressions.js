#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const A = require('./access');
const {createRuntime} = require('./runtime-harness');
const {configureWindows} = require('./fluidity-fixture');
let passed = 0;
function test(name, run) { run(); passed++; console.log('PASS ' + name); }

function panelRuntime({apps = [], recent = [], icons = false, missingIcons = []} = {}) {
    const iconName = name => name.toLowerCase().replace(/ /g, '-') + '-icon';
    const r = createRuntime(icons
        ? {availableIcons: apps.filter(name => !missingIcons.includes(name)).map(iconName)}
        : undefined), uris = [], activated = [];
    const themedIcon = name => ({get_names: () => [iconName(name)]});
    const entries = apps.map(name => ({
        ...A.symbol(r, '_buildAppSearchMetadata')(name, '', '', name + '.desktop'),
        app: {get_name: () => name, get_windows: () => [], activate: () => activated.push(name),
            ...(icons ? {
                get_app_info: () => ({get_icon: () => themedIcon(name)}),
                create_icon_texture: size => new r.imports.gi.St.Icon({gicon: themedIcon(name), icon_size: size})
            } : {})}
    }));
    A.owner(r, 'getAppCatalog').getAppCatalog = () => entries;
    r.imports.gi.Cinnamon.DocSystem.get_default = () => ({get_all: () => recent.map(name => ({
        get_uri: () => 'file:///test-home/' + name,
        get_display_name: () => name, get_modified: () => 1
    }))});
    r.imports.gi.Gio.app_info_launch_default_for_uri = uri => uris.push(uri);
    const entry = new r.Actor();
    const controller = new (A.symbol(r, 'AppContextMenuController'))();
    const panel = new (A.symbol(r, 'SearchResults'))(entries,
        () => entry.grab_key_focus(), (app, source) => controller.open(app, source));
    let closes = 0;
    r.main.overview.hide = () => { closes++; };
    entry.grab_key_focus();
    return Object.assign(r, {panel, entry, controller, uris, activated,
        getCloses: () => closes,
        flushFiles() { r.advance(240); while (r.io.length) r.io.shift()(); },
        finish() {
            controller.destroy(); panel.destroy(); entry.destroy();
            A.symbol(r, 'releaseAppCatalog')(); A.symbol(r, 'release')();
            r.advance(1000); while (r.io.length) r.io.shift()();
            assert.equal(r.timers.size, 0);
            assert.equal(r.modalCount, 0);
            assert.equal(r.stage._handlers.size, 0);
            assert.deepEqual(r.errors, []);
        }
    });
}

test('the text of a result starts beside its icon in either reading direction', () => {
    const r = panelRuntime({apps: ['Report']}), p = r.panel;
    p.search('re');
    const lines = [];
    const walk = actor => {
        if (actor.clutter_text && /cmo-result-(label|description)/.test(actor.style_class ?? '')) lines.push(actor);
        actor.get_children().forEach(walk);
    };
    p._resultButtons.forEach(walk);
    assert.ok(lines.length >= 3, 'an app and the Web row');
    // A filled line is as wide as the longest one, and Pango aligns a Latin
    // name to the left of it: away from the icon in a right-to-left session.
    for (const line of lines) {
        assert.equal(line.childParams?.x_fill, false, line.text);
        assert.equal(line.childParams?.x_align, r.imports.gi.St.Align.START, line.text);
    }
    r.finish();
});

test('a long address opens whole, or is not offered as an address', () => {
    const address = length => 'https://example.com/' + 'a'.repeat(length - 26) + '?end=1';
    for (const length of [100, 511, 512, 513, 2000, 4000]) {
        const r = panelRuntime(), p = r.panel;
        p.search(address(length));
        assert.equal(p.activateSelected(), true);
        assert.deepEqual(r.uris, [address(length)], length + ' characters');
        r.finish();
    }
    // Longer than the field takes, or cut by the page it was copied from.
    for (const text of [address(5000), 'https://example.com/article/2026/some-\u2026']) {
        const r = panelRuntime(), p = r.panel;
        p.search(text);
        assert.match(p._webUri, /^https:\/\/www\.google\.com\/search\?q=/, 'an incomplete address is searched, not opened');
        r.finish();
    }
});

test('cutting a long text never leaves half a character', () => {
    for (const lead of [508, 509, 510, 511, 512]) {
        const r = panelRuntime(), p = r.panel;
        p.search('b'.repeat(lead) + '\u{1F600}' + 'c'.repeat(9));
        assert.equal(encodeURIComponent(p._lastQuery).length > 0, true);
        assert.ok(p._webUri, 'the Web row is there');
        r.finish();
    }
});

test('rows prepared while idle serve the first keystroke and return when the search is cleared', () => {
    const r = panelRuntime({apps: ['Report', 'Reader', 'Recorder', 'Notes']}), p = r.panel;
    let built = 0, sections = 0;
    const createRow = p._createAppRow.bind(p), createSection = p._createSection.bind(p);
    p._createAppRow = () => { built++; return createRow(); };
    // Places, Files and Calculator sections are query-specific; only the
    // sections every session uses are prepared and kept.
    p._createSection = title => { if (title === 'Applications' || title === 'Web') sections++; return createSection(title); };
    p.scheduleWarmup();
    r.advance(2000);
    assert.equal(p._spareAppRows.length, 6, 'one row per possible app result is prepared');
    assert.ok(p._spareSections.has('Applications') && p._spareSections.has('Web'));
    assert.ok(p._spareAppRows.every(row => !row.get_parent()), 'prepared rows stay off screen');
    assert.equal(p._resultButtons.length, 0, 'prepared rows are not navigable results');
    const prepared = [built, sections];

    p.search('re');
    assert.deepEqual([built, sections], prepared, 'the first keystroke binds prepared rows and sections');
    // The row's label_actor is the source of its accessible name in St.
    const rowName = button => button.label_actor?.text ?? '';
    const names = Array.from(p._resultButtons, rowName);
    assert.deepEqual(names.slice(0, 3).sort(), ['Reader', 'Recorder', 'Report']);
    assert.ok(names.some(name => /Search for/.test(name)), 'the prepared Web row carries this query');
    p.focusFirst();
    p.activateSelected();
    assert.equal(r.activated.length, 1, 'a bound row activates its own app');
    assert.equal(r.activated[0], names[0]);

    p.clear();
    assert.equal(p._spareAppRows.length, 6, 'clearing returns rows to the pool');
    assert.equal(p._content.get_children().length, 0);
    p.search('notes');
    assert.deepEqual([built, sections], prepared, 'the next session builds nothing either');
    assert.deepEqual(Array.from(p._resultButtons, rowName).slice(0, 1), ['Notes']);
    p.focusFirst();
    p.activateSelected();
    assert.equal(r.activated[1], 'Notes', 'a rebound row activates the new app, not the old one');
    // Typing through matches that change completely still builds nothing.
    for (const query of ['re', 'notes', 'rec', 'n', 'rea'])
        p.search(query);
    assert.deepEqual([built, sections], prepared, 'changing matches rebind rows that left the results');
    r.finish();
});

test('the app catalog of a lazily loaded panel is read while idle, not by the first keystroke', () => {
    const r = panelRuntime({apps: ['Report']});
    let loads = 0;
    const catalog = A.symbol(r, 'getAppCatalog');
    A.owner(r, 'getAppCatalog').getAppCatalog = () => { loads++; return catalog(); };
    const p = new (A.symbol(r, 'SearchResults'))(null);
    p.scheduleWarmup();
    r.advance(2000);
    assert.equal(loads, 1, 'warmup reads the catalog once');
    p.search('report');
    assert.equal(loads, 1, 'the first keystroke reuses it');
    assert.equal(p._appRows.size, 1);
    p.destroy();
    r.finish();
});

test('typing between disjoint full result sets rebinds rows instead of building', () => {
    const names = [];
    for (let i = 1; i <= 6; i++) names.push('Red ' + i, 'Blue ' + i);
    const r = panelRuntime({apps: names}), p = r.panel;
    let built = 0;
    const createRow = p._createAppRow.bind(p);
    p._createAppRow = () => { built++; return createRow(); };
    p.scheduleWarmup();
    r.advance(2000);
    const prepared = built;
    p.search('red');
    const shown = new Set(p._appRows.values());
    const removals = [];
    for (const parent of new Set(Array.from(shown, row => row.get_parent()))) {
        const remove = parent.remove_actor.bind(parent);
        parent.remove_actor = actor => { removals.push(actor); return remove(actor); };
    }
    for (const query of ['blue', 'red', 'blue'])
        p.search(query);
    assert.equal(built, prepared, 'rows that leave the results are free before the new ones bind');
    assert.ok(p._appRows.size === 6 && p._spareAppRows.length <= 6);
    // A row whose app left binds the next app where it is: removing and
    // re-adding it would make St resolve its style again.
    assert.deepEqual(removals.length, 0, 'no row leaves the section while the result count holds');
    assert.ok([...p._appRows.values()].every(row => shown.has(row)), 'the same rows show the new apps');
    assert.deepEqual(Array.from(p._resultButtons.slice(0, 6), row => row.label_actor.text).sort(),
        ['Blue 1', 'Blue 2', 'Blue 3', 'Blue 4', 'Blue 5', 'Blue 6']);
    p.search('red 1');
    assert.equal(p._appRows.size, 1);
    assert.equal(removals.length, 5, 'rows beyond the new result count leave the section');
    assert.equal(p._spareAppRows.length, 5);
    r.finish();
});

test('a row bound to another app points its icon at that app instead of replacing the icon', () => {
    const names = [];
    for (let i = 1; i <= 6; i++) names.push('Red ' + i, 'Blue ' + i);
    const r = panelRuntime({apps: names, icons: true, missingIcons: ['Blue 6']}), p = r.panel;
    const iconOf = row => row.get_first_child().get_first_child().get_first_child();
    p.search('red');
    const before = new Map(Array.from(p._appRows.values(), row => [row, iconOf(row)]));
    assert.equal(before.size, 6);
    p.search('blue');
    const shown = Array.from(p._appRows, ([app, row]) => [app.get_name(), row]);
    assert.equal(shown.length, 6);
    for (const [name, row] of shown) {
        const icon = iconOf(row);
        assert.ok(before.has(row), name + ' is shown by a row that showed a red app');
        if (name === 'Blue 6') {
            // A themed icon the theme lacks still falls back to a new generic actor.
            assert.notEqual(icon, before.get(row));
            assert.equal(before.get(row).destroyed, true);
            assert.equal(icon.icon_name, 'application-x-executable');
        } else {
            assert.equal(icon, before.get(row), name + ' keeps the row\'s icon actor');
            assert.equal(icon.destroyed, false);
            assert.deepEqual(icon.get_gicon().get_names(), [name.toLowerCase().replace(' ', '-') + '-icon']);
            assert.equal(icon.icon_size, 30);
        }
    }
    r.finish();
});

test('preparing search rows waits for Overview motion and stops once a search starts', () => {
    const r = panelRuntime({apps: ['Report']}), p = r.panel;
    r.main.overview.animationInProgress = true;
    p.scheduleWarmup();
    r.advance(1000);
    assert.equal(p._spareAppRows.length, 0, 'nothing is built while the Overview animates');
    r.main.overview.animationInProgress = false;
    r.advance(200);
    p.search('report');
    const pooled = p._spareAppRows.length;
    r.advance(1000);
    assert.equal(p._spareAppRows.length, pooled, 'an active search owns the rows');
    r.finish();
});

for (const recent of [[], ['report.txt']]) {
    test('a pointer Web click replaces pending Enter before late local results: ' + recent.length + ' files', () => {
        const r = panelRuntime({recent}), p = r.panel;
        p.search('report');
        assert.equal(p.activateSelected(), true);
        assert.equal(p._pendingActivation, true);
        // Native St.Button does not transfer keyboard focus for a pointer click.
        p._webResult.emit('clicked');
        assert.ok(r.stage.get_key_focus() === r.entry, 'click must not need a focus change to cancel Enter');
        assert.equal(p._pendingActivation, false, 'the pointer action replaces the pending keyboard action');
        assert.deepEqual(r.uris, ['https://www.google.com/search?q=report']);
        r.flushFiles();
        assert.deepEqual(r.uris, ['https://www.google.com/search?q=report']);
        assert.equal(r.getCloses(), 1);
        r.finish();
    });
}

test('the direct row activation hook also replaces an earlier pending Enter', () => {
    const r = panelRuntime(), p = r.panel;
    p.search('report'); p.activateSelected();
    assert.equal(p._pendingActivation, true);
    p._webResult._overviewActivate();
    assert.equal(p._pendingActivation, false);
    r.flushFiles();
    assert.deepEqual(r.uris, ['https://www.google.com/search?q=report']);
    assert.equal(r.getCloses(), 1);
    r.finish();
});

test('explicit result navigation cancels pending Enter and keeps later manual activation working', () => {
    const r = panelRuntime({recent: ['report.txt']}), p = r.panel;
    p.search('report'); p.activateSelected();
    assert.equal(p.navigateFromSearchEntry(r.imports.gi.Clutter.KEY_End), true);
    assert.equal(p._pendingActivation, false);
    r.flushFiles();
    assert.deepEqual(r.uris, []);
    assert.ok(p._selectedResult === p._webResult, 'the explicitly selected Web row must survive file arrival');
    p.activateSelected();
    assert.deepEqual(r.uris, ['https://www.google.com/search?q=report']);
    r.finish();
});

test('losing a focused app on catalog refresh returns to the entry without selecting Web', () => {
    const r = panelRuntime({apps: ['Report']}), p = r.panel;
    p.search('report'); p.focusFirst();
    assert.ok(r.stage.get_key_focus() === p._resultButtons[0]);
    p.setApps([], true);
    r.advance(100);
    assert.equal(r.stage.get_key_focus(), r.entry);
    p.activateSelected();
    r.flushFiles();
    assert.deepEqual(r.uris, []);
    r.finish();
});

for (const rowFocus of [false, true]) {
    test('Home, End and five-position Page navigation retain the chosen focus owner: ' + rowFocus, () => {
        const r = panelRuntime({apps: Array.from({length: 8}, (_, i) => 'App ' + i)}), p = r.panel;
        p.search('app');
        const rows = p._resultButtons, c = r.imports.gi.Clutter;
        assert.ok(rows.length > 5);
        if (rowFocus) p.focusFirst();
        const press = key => rowFocus ? p.handleKey(c['KEY_' + key]) : p.navigateFromSearchEntry(c['KEY_' + key]);
        for (const [key, index] of [['Page_Down', 5], ['KP_Page_Up', 0],
            ['End', rows.length - 1], ['KP_Home', 0]]) {
            assert.equal(press(key), true);
            assert.ok(p._selectedResult === rows[index], key + ' must select the expected row');
            assert.ok(r.stage.get_key_focus() === (rowFocus ? rows[index] : r.entry),
                key + ' must retain the chosen focus owner');
        }
        r.finish();
    });
}

for (const rowFocus of [false, true]) {
    test('right-click and late files preserve a single selected result and popup keyboard ownership: ' + rowFocus, () => {
        const r = panelRuntime({apps: ['Report Alpha', 'Report Beta'], recent: ['report.txt']}), p = r.panel;
        p.search('report');
        const [first, second] = p._resultButtons;
        if (rowFocus) p.focusFirst();
        assert.equal(second.emit('button-press-event', {get_button: () => 3, get_coords: () => [40, 0]}), true);
        r.advance(0);
        const menu = r.controller._menu;
        assert.ok(p._selectedResult === second, 'right click must transfer the result selection');
        assert.ok(!first.pseudoClasses.has('active'), 'the previous result must lose its active state');
        assert.ok(second.pseudoClasses.has('active'), 'the clicked result must remain selected');
        assert.ok(menu.actor.contains(r.stage.get_key_focus()), 'the popup must own keyboard focus');
        r.flushFiles();
        assert.ok(p._selectedResult === second, 'late files must preserve the explicit selection');
        assert.ok(menu.isOpen, 'late files must not dismiss the popup');
        assert.ok(menu.actor.contains(r.stage.get_key_focus()), 'late files must not steal popup focus');
        r.controller.close(false);
        assert.equal(p.navigateFromSearchEntry(r.imports.gi.Clutter.KEY_End), true);
        assert.ok(p._selectedResult === p._webResult, 'navigation must resume after popup dismissal');
        r.finish();
    });
}

for (const fromSearch of [false, true]) {
    test('whitespace-only input leaves window previews available without a pending search: ' + fromSearch, () => {
        const r = createRuntime();
        configureWindows(r, 1);
        r.modules.extension.enable(); r.main.overview.toggle(); r.advance(600);
        const overview = A.overview(r);
        const view = overview.workspacesView;
        const monitor = view._workspaces[0]._monitors[0];
        overview._focusSearchEntry();
        if (fromSearch) {
            overview.searchEntry.set_text('report'); r.advance(170);
            assert.equal(overview._viewMode, 'search');
        }
        overview.searchEntry.set_text('   '); r.advance(500);
        assert.equal(overview.searchEntry.get_text(), '   ', 'the native text buffer must preserve user input');
        assert.equal(overview._searchViewPending, false);
        assert.equal(overview._viewMode, 'workspaces');
        assert.equal(view._windowOverlaysSuppressed, false);
        assert.equal(monitor._windowOverlaysGroup.visible, true);
        assert.equal(monitor._windows[0].actor.reactive, true);
        assert.ok(r.stage.get_key_focus() === (fromSearch ? view.actor : overview.searchEntry.clutter_text),
            'focus must remain on the entry or return to the restored workspace surface');
        assert.equal(overview.searchResultsPanel._lastQuery, '');
        assert.equal(overview.searchResultsPanel.actor.visible, false);
        assert.equal(overview.searchResultsPanel._fileSearchPending, false);
        r.modules.extension.disable(); r.advance(1000);
        while (r.io.length) r.io.shift()();
        assert.equal(r.timers.size, 0); assert.equal(r.modalCount, 0);
        assert.equal(r.stage._handlers.size, 0); assert.deepEqual(r.errors, []);
    });
}

for (const temporarilyShown of [false, true]) {
test('closing Overview cancels pending Enter, temporary visibility=' + temporarilyShown, () => {
    const r = createRuntime(), uris = [];
    A.owner(r, 'getAppCatalog').getAppCatalog = () => [];
    r.imports.gi.Gio.app_info_launch_default_for_uri = uri => uris.push(uri);
    r.modules.extension.enable(); r.main.overview.toggle(); r.advance(600);
    const overview = A.overview(r);
    const panel = overview.searchResultsPanel;
    overview._focusSearchEntry(); overview.searchEntry.set_text('report'); r.advance(170);
    overview.searchEntry.clutter_text.emit('activate');
    assert.equal(panel._pendingActivation, true);
    const results = panel._resultButtons.slice();
    if (temporarilyShown) overview.showTemporarily();
    overview.hide();
    assert.equal(panel._pendingActivation, false, 'closing abandons a pending activation immediately');
    assert.equal(panel._fileSearchPending, false, 'closing cancels provider work immediately');
    assert.ok(panel._resultButtons.every((row, index) => row === results[index]),
        'the closing surface must retain its rows until the fade completes');
    r.advance(240); while (r.io.length) r.io.shift()();
    assert.deepEqual(uris, []);
    if (temporarilyShown) overview.hideTemporarily();
    r.modules.extension.disable(); r.advance(1000);
    while (r.io.length) r.io.shift()();
    assert.equal(r.timers.size, 0); assert.equal(r.modalCount, 0);
    assert.equal(r.stage._handlers.size, 0); assert.deepEqual(r.errors, []);
});
}

console.log(`Search interaction regressions: PASS (${passed} scenarios; simulated Cinnamon runtime)`);
