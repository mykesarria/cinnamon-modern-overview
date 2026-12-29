#!/usr/bin/env node
'use strict';
// Search offers named places (home, XDG folders, Trash, Computer, Network,
// GTK bookmarks, mounts) from an in-memory list, without scanning the disk.
const assert = require('assert/strict');
const A = require('./access');
const { createRuntime } = require('./runtime-harness');
let passed = 0, failed = 0;
function test(name, callback) {
    try { callback(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}

const HOME = '/test-home';
const DIRS = {
    DIRECTORY_DESKTOP: HOME + '/Área de trabalho', DIRECTORY_DOCUMENTS: HOME + '/Documentos',
    DIRECTORY_DOWNLOAD: HOME + '/Downloads', DIRECTORY_MUSIC: HOME + '/Músicas',
    DIRECTORY_PICTURES: HOME + '/Imagens', DIRECTORY_VIDEOS: HOME
};


function setup({ bookmarks = [], mounts = [], translations = {} } = {}) {
    const r = createRuntime({ translations });
    const { GLib, Gio, St } = r.imports.gi;
    GLib.UserDirectory = Object.fromEntries(Object.keys(DIRS).map((key, index) => [key, index]));
    GLib.get_user_special_dir = index => Object.values(DIRS)[index] ?? null;
    const counters = { listings: 0 };
    // Cinnamon's PlacesManager lists an id with the kind and the URI, a name
    // and a factory of icons.
    const native = (kind, list) => list.map(([uri, name]) => ({ id: kind + ':' + uri, name,
        iconFactory: size => new St.Icon({ gicon: { native: name }, icon_size: size }) }));
    r.main.placesManager.getBookmarks = () => { counters.listings++; return native('bookmark', bookmarks); };
    r.main.placesManager.getMounts = () => native('mount', mounts);
    const newForPath = Gio.File.new_for_path;
    Gio.File.new_for_path = value => {
        const file = newForPath(value);
        file.get_basename = () => value.split('/').pop();
        if (value.endsWith('/bookmarks'))
            file.load_contents_async = () => { throw new Error('Cinnamon already reads the bookmarks'); };
        return file;
    };
    const newForUri = Gio.File.new_for_uri;
    Gio.File.new_for_uri = value => {
        if (!value.startsWith('file://'))
            return { get_path: () => null, get_uri: () => value, get_basename: () => value.replace(/\/+$/, '').split('/').pop() };
        const file = newForUri(value);
        file.get_basename = () => file.get_path().split('/').pop();
        return file;
    };
    Gio.VolumeMonitor = { get: () => { throw new Error('Cinnamon already watches the mounts'); } };
    const uris = [];
    Gio.app_info_launch_default_for_uri = uri => uris.push(uri);
    r.modules.extension.enable();
    r.main.overview.toggle(); r.advance(600);
    const o = A.overview(r);
    const panel = o.searchResultsPanel;
    return Object.assign(r, { o, panel, uris, counters,
        query(value) { o._focusSearchEntry(); o.searchEntry.set_text(value); r.advance(170); },
        places() {
            const section = panel._sections.get('Places');
            return section ? section.rows.get_children().map(row => labels(row)) : [];
        },
        finish() {
            r.modules.extension.disable(); r.advance(1000);
            while (r.io.length) r.io.shift()();
            assert.equal(r.timers.size, 0);
            assert.deepEqual(r.errors, []);
        }
    });
}
function labels(actor) {
    // A label's text is read once (not again from its inner Clutter.Text).
    if (actor.text) return actor.text;
    return actor.children.map(labels).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

test('Trash, Downloads and Documents are found by name, accents and aliases', () => {
    const r = setup({ translations: { 'Trash': 'Lixeira', 'Home Folder': 'Pasta pessoal', 'Pictures': 'Imagens', 'Places': 'Places' } });
    r.query('lixeira');
    assert.match(r.places()[0], /^Lixeira/);
    r.query('trash');
    assert.match(r.places()[0], /^Lixeira/, 'English name works in any language');
    r.query('down');
    assert.match(r.places()[0], /^Downloads ~\/Downloads$/);
    r.query('docu');
    assert.match(r.places()[0], /^Documentos/);
    r.query('area de');
    assert.match(r.places()[0], /^Área de trabalho/, 'accents are optional');
    r.query('pictures');
    assert.match(r.places()[0], /^Imagens/, 'English folder name finds the localized folder');
    r.query('pasta pes');
    assert.match(r.places()[0], /^Pasta pessoal ~$/);
    r.finish();
});

test('short queries stay quiet and aliases need three characters', () => {
    const r = setup();
    r.query('d');
    assert.deepEqual(r.places(), [], 'one letter offers no places');
    r.query('re');
    assert.deepEqual(r.places(), [], '"re" does not reach Trash through "recycle bin"');
    r.query('do');
    assert.ok(r.places().some(text => /^Documentos/.test(text)), 'a shown name matches from two letters');
    r.query('xyzzy');
    assert.equal(r.panel._sections.has('Places'), false);
    r.finish();
});

test('activating a place opens its URI and closes the Overview; Enter takes the first result', () => {
    const r = setup();
    r.query('trash');
    const row = r.panel._sections.get('Places').rows.get_children()[0];
    row._overviewActivate();
    assert.deepEqual(r.uris, ['trash:///']);
    r.advance(1000);
    r.main.overview.toggle(); r.advance(600);
    r.query('downloads');
    r.o.searchEntry.clutter_text.emit('activate');
    assert.deepEqual(r.uris, ['trash:///', 'file:///test-home/Downloads']);
    r.finish();
});

test('the bookmarks and mounts of Cinnamon are listed, and read again only after they change', () => {
    const bookmarks = [['', 'Início'], ['#', 'junk'],
        ['file:///test-home/Projetos', 'Projetos'], ['file:///test-home/Faculdade/TCC%202026', 'Meu TCC'],
        ['file:///test-home/Downloads', 'Repetido'], ['sftp://server/share', 'Servidor']];
    const mounts = [['file:///media/u/Pendrive', 'Pendrive']];
    const r = setup({ bookmarks, mounts });
    const icon = () => r.panel._sections.get('Places').rows.get_children()[0].get_first_child().get_first_child().get_first_child();
    r.query('proj');
    assert.match(r.places()[0], /^Projetos ~\/Projetos$/);
    r.query('meu tcc');
    assert.match(r.places()[0], /^Meu TCC/);
    r.query('tcc 2026');
    assert.match(r.places()[0], /^Meu TCC/, 'the folder name still finds a renamed bookmark');
    r.query('servidor');
    assert.match(r.places()[0], /^Servidor sftp:\/\/server\/share$/);
    r.query('pendrive');
    assert.match(r.places()[0], /^Pendrive \/media\/u\/Pendrive$/);
    assert.deepEqual([icon().gicon.native, icon().icon_size], ['Pendrive', 26], 'the icon Cinnamon chose for the drive');
    for (const absent of ['junk', 'inicio', 'repetido']) {
        r.query(absent);
        assert.deepEqual(r.places(), [], absent + ' is not a place of its own');
    }
    r.query(''); r.query('pen');
    assert.equal(r.counters.listings, 1, 'typing and new searches reuse the list');
    mounts.length = 0;
    r.main.placesManager.emit('places-updated');
    r.query(''); r.query('pen');
    assert.deepEqual(r.places(), [], 'an unplugged drive leaves');
    assert.equal(r.counters.listings, 2);
    r.finish();
    assert.equal(r.main.placesManager._handlers.size, 0, 'nothing keeps listening after disable');
});

test('a folder shown under Places is not repeated under Files', () => {
    const r = setup();
    r.query('downloads');
    assert.ok(r.panel._placePaths.has(HOME + '/Downloads'));
    const files = [{ path: HOME + '/Downloads', name: 'Downloads', score: 999 }, { path: HOME + '/downloads.txt', name: 'downloads.txt', score: 10 }];
    const kept = files.filter(candidate => !r.panel._placePaths.has(candidate.path));
    assert.deepEqual(kept.map(file => file.name), ['downloads.txt']);
    r.finish();
});

test('findPlaceMatches orders exact, prefix and inner-word matches', () => {
    const r = createRuntime();
    const find = A.symbol(r, 'findPlaceMatches');
    const place = (name, words = [name.toLowerCase()]) => ({ name, words, uri: name, path: null, description: '', icon: '', createIcon: null });
    const list = [place('Meus Downloads', ['meus downloads']), place('Downloads'), place('Down Under', ['down under'])];
    assert.deepEqual(find(list, 'downloads').map(p => p.name), ['Downloads', 'Meus Downloads']);
    assert.deepEqual(find(list, 'down').map(p => p.name), ['Downloads', 'Down Under', 'Meus Downloads']);
    assert.equal(find(list, 'd').length, 0);
});

test('an own catalog keeps translations equal to English instead of borrowing Cinnamon\'s', () => {
    for (const shipped of [true, false]) {
        const r = createRuntime({ coreTranslations: { Downloads: 'Transferências' } });
        const { GLib } = r.imports.gi;
        GLib.file_test = () => { throw new Error('no disk access'); };
        const { gettext } = r.imports, bound = [], dgettext = gettext.dgettext;
        gettext.bindtextdomain = (...args) => bound.push(args);
        // gettext gives the header of the catalog for the empty message.
        gettext.dgettext = (domain, message) => message ? dgettext(domain, message) : shipped ? 'Language: pt_BR' : '';
        A.symbol(r, 'initTranslations')();
        assert.deepEqual(bound.map(args => [...args]), [['modern-overview@mykesarria', '/test-home/.local/share/locale']]);
        assert.equal(A.symbol(r, 'translate')('Downloads'), shipped ? 'Downloads' : 'Transferências',
            shipped ? 'pt_BR "Downloads" stays' : 'no catalog: reuse Cinnamon');
    }
});

test('places and files use the theme\'s full-colour icons with symbolic fallbacks', () => {
    const r = setup();
    const { Gio } = r.imports.gi;
    const made = [];
    Gio.ThemedIcon = { new_from_names: names => { const icon = { names: [...names] }; made.push(icon); return icon; } };
    Gio.content_type_guess = name => [name.endsWith('.pdf') ? 'application/pdf' : 'text/plain', false];
    Gio.content_type_get_icon = type => ({ names: [type.replace('/', '-'), 'x-office-document'] });
    r.query('lixo'); r.query('trash');
    const icon = r.panel._sections.get('Places').rows.get_children()[0].get_first_child().get_first_child().get_first_child();
    assert.deepEqual(icon.gicon.names, ['user-trash', 'user-trash-symbolic']);
    const pdf = r.panel._makeFileRow({ path: HOME + '/a.pdf', name: 'a.pdf', isDirectory: false, icon: null });
    assert.deepEqual(pdf.get_first_child().get_first_child().get_first_child().gicon.names, ['application-pdf', 'x-office-document']);
    const folder = r.panel._makeFileRow({ path: HOME + '/x', name: 'x', isDirectory: true, icon: null });
    assert.deepEqual(folder.get_first_child().get_first_child().get_first_child().gicon.names, ['folder', 'folder-symbolic']);
    r.panel._makeFileRow({ path: HOME + '/y', name: 'y', isDirectory: true, icon: null });
    assert.equal(made.filter(icon => icon.names[0] === 'folder').length, 1, 'icons are shared, not rebuilt per row');
    r.finish();
});

function stubActions(r) {
    const { Gio, GLib, St } = r.imports.gi;
    const calls = { dbus: [], spawn: [], clip: [], launch: [], dbusFails: false };
    GLib.Variant = class { constructor(sig, value) { this.sig = sig; this.value = value; } };
    Gio.DBusCallFlags = { NONE: 0 };
    Gio.DBus = { session: { call(name, path, iface, method, params, reply, flags, timeout, cancellable, callback) {
        calls.dbus.push({ method, uris: [...params.value[0]] });
        callback({ call_finish() { if (calls.dbusFails) throw new Error('no file manager'); } }, {});
    } } };
    GLib.SpawnFlags = { SEARCH_PATH: 4 };
    GLib.spawn_async = (dir, argv) => { calls.spawn.push({ dir, argv }); return [true, 1]; };
    GLib.path_get_dirname = value => value.replace(/\/[^/]*$/, '') || '/';
    St.Clipboard = { get_default: () => ({ set_text: (type, text) => calls.clip.push(text) }) };
    Gio.content_type_guess = name => [name.endsWith('.pdf') ? 'application/pdf' : 'text/plain', false];
    const app = name => ({ get_id: () => name + '.desktop', get_name: () => name,
        launch: files => calls.launch.push(name + ':' + files[0].get_path()) });
    Gio.AppInfo = { get_default_for_type: () => app('Papers'), get_recommended_for_type: () => [app('Papers'), app('Okular'), app('Firefox')] };
    const uris = [];
    Gio.app_info_launch_default_for_uri = uri => uris.push(uri);
    calls.uris = uris;
    return calls;
}
function captureMenu(r) {
    const specs = [];
    r.panel._onOpenAppContextMenu = spec => specs.push(spec);
    return specs;
}
const entryLabels = spec => Array.from(spec.items, item => item ? item.label : '|');
const find = (spec, label) => spec.items.find(item => item && item.label === label);

test('right-clicking a file offers open, open with, show in folder, terminal, copy path and properties', () => {
    const r = setup();
    const calls = stubActions(r);
    const specs = captureMenu(r);
    const row = r.panel._makeFileRow({ path: HOME + '/Docs/report.pdf', name: 'report.pdf', isDirectory: false, icon: null });
    row._overviewOpenContext();
    const spec = specs[0];
    assert.equal(spec.title, 'report.pdf');
    assert.deepEqual(entryLabels(spec), ['Open', 'Open with', '|', 'Show in folder', 'Open in terminal', '|', 'Copy path', 'Properties']);
    assert.deepEqual(Array.from(find(spec, 'Open with').submenu, item => item.label), ['Papers', 'Okular', 'Firefox'], 'default first, no duplicates');
    find(spec, 'Open with').submenu[1].action();
    assert.deepEqual(calls.launch, ['Okular:' + HOME + '/Docs/report.pdf']);
    find(spec, 'Copy path').action();
    assert.deepEqual(calls.clip, [HOME + '/Docs/report.pdf']);
    find(spec, 'Show in folder').action();
    assert.deepEqual(calls.dbus.at(-1), { method: 'ShowItems', uris: ['file://' + HOME + '/Docs/report.pdf'] });
    calls.dbusFails = true;
    find(spec, 'Show in folder').action();
    assert.deepEqual(calls.uris.at(-1), 'file://' + HOME + '/Docs', 'without a file manager service, open the folder');
    find(spec, 'Open in terminal').action();
    assert.deepEqual(calls.spawn.at(-1).dir, HOME + '/Docs', 'a file opens the terminal in its folder');
    find(spec, 'Properties').action();
    assert.equal(calls.dbus.at(-1).method, 'ShowItemProperties');
    r.finish();
});

test('a folder opens the terminal inside it and has no Open with; places get fitting actions', () => {
    const r = setup();
    const calls = stubActions(r);
    const specs = captureMenu(r);
    r.panel._makeFileRow({ path: HOME + '/Projetos', name: 'Projetos', isDirectory: true, icon: null })._overviewOpenContext();
    assert.equal(find(specs[0], 'Open with'), undefined);
    find(specs[0], 'Open in terminal').action();
    assert.equal(calls.spawn.at(-1).dir, HOME + '/Projetos');
    r.advance(1000); r.main.overview.toggle(); r.advance(600);  // the action closed the Overview
    r.query('downloads');
    r.panel._sections.get('Places').rows.get_children()[0]._overviewOpenContext();
    assert.deepEqual(entryLabels(specs[1]), ['Open', '|', 'Open in terminal', '|', 'Copy path', 'Properties'], 'no "show in folder" for a place');
    r.query('trash');
    r.panel._sections.get('Places').rows.get_children()[0]._overviewOpenContext();
    assert.deepEqual(entryLabels(specs[2]), ['Open', '|', 'Copy address']);
    find(specs[2], 'Copy address').action();
    assert.deepEqual(calls.clip, ['trash:///']);
    r.finish();
});

test('the context menu renders a data menu with separators and a submenu', () => {
    const r = setup();
    const controller = new (A.symbol(r, 'AppContextMenuController'))();
    const source = new r.Actor();
    r.shell.stage.add_actor?.(source);
    let ran = 0;
    assert.equal(controller.open({ title: 'report.pdf', items: [
        { label: 'Open', icon: 'xsi-document-open', action: () => ran++ },
        { label: 'Open with', icon: 'xsi-view-more', submenu: [{ label: 'Okular', icon: '', action: () => ran++ }] },
        null, null,
        { label: 'Copy path', icon: 'xsi-edit-copy', action: () => ran++ },
        { label: 'Empty', icon: 'x' }
    ] }, source), true);
    const items = controller._menu.items;
    const kinds = Array.from(items, item => item.label?.text || (item.menu ? 'submenu' : 'separator'));
    assert.deepEqual(kinds, ['report.pdf', 'separator', 'Open', 'Open with', 'separator', 'Copy path']);
    items[2].emit('activate');
    items[3].menu.items[0].emit('activate');
    assert.equal(ran, 2);
    controller.destroy();
    r.finish();
});

test('typing on keeps place rows and their selection instead of rebuilding them', () => {
    const r = setup();
    const rowsOf = () => r.panel._sections.get('Places')?.rows.get_children() ?? [];
    r.query('do');
    const before = rowsOf();
    const downloads = before.find(row => labels(row).includes('Downloads'));
    assert.ok(downloads, 'Downloads matches "do"');
    r.panel._selectResult(downloads, true);
    const created = r.stats.created;
    r.query('dow');
    assert.equal(rowsOf()[0], downloads, 'the same row, now first');
    assert.equal(r.panel._selectedResult, downloads, 'the selection stays on it');
    assert.ok(r.panel._resultButtons.includes(downloads), 'still a keyboard result');
    assert.equal(r.stats.created, created, 'no actor built for a kept place');
    for (const row of before.filter(row => row !== downloads))
        assert.equal(row.is_finalized(), true, 'places that left the results are destroyed');
    r.query('zzzz');
    assert.equal(r.panel._sections.get('Places'), undefined, 'no Places section without matches');
    assert.equal(downloads.is_finalized(), true);
    r.query('down');
    assert.notEqual(rowsOf()[0], downloads, 'a fresh row after the place left');
    assert.equal(rowsOf().length, 1, 'the kept section holds no rows from before');
    r.finish();
});

test('a search result menu opens at the right-click pointer, or ends at the row edge from the keyboard', () => {
    const r = setup();
    r.query('downloads');
    const row = r.panel._sections.get('Places').rows.get_children()[0];
    row.set_position(200, 100); row.set_size(700, 56);
    const menu = () => r.o._searchAppMenu._menu;
    // A right click: the press handler passes the pointer's stage position.
    const press = { get_button: () => 3, get_coords: () => [320, 120] };
    assert.equal(row.emit('button-press-event', press), true);
    assert.equal(menu().isOpen, true);
    assert.equal(menu().actor.x, 320, 'the menu starts at the pointer, not at the row center');
    assert.equal(menu().actor.y, 122, 'at the pointer (2px off it), not below the row');
    r.o._searchAppMenu.close(false);
    // Menu key / Shift+F10: no pointer, the menu ends at the row's right edge.
    row._overviewOpenContext();
    assert.equal(menu().actor.x + menu().actor.width, 900);
    assert.equal(menu().actor.y, 156, 'below the row');
    r.o._searchAppMenu.close(false);
    // Near the monitor's right edge the native clamp still keeps it on screen.
    row._overviewOpenContext([r.main.layoutManager.primaryMonitor.width - 10, 120]);
    assert.equal(menu().actor.x + menu().actor.width, r.main.layoutManager.primaryMonitor.width);
    r.o._searchAppMenu.close(false);
    // Without room below, the menu ends at the pointer instead, above a panel.
    r.main.panelManager.getPanelsInMonitor = () => [{ panelPosition: 1, actor: { height: 40 }, getIsVisible: () => true }];
    const height = 260, bottom = r.main.layoutManager.primaryMonitor.height - 40;
    row._overviewOpenContext([320, bottom - height - 2]);
    assert.equal(menu().actor.y, bottom - height, 'exactly fits below');
    r.o._searchAppMenu.close(false);
    row._overviewOpenContext([320, 600]);
    assert.equal(menu().actor.y, 600 - 2 - height, 'flips above the pointer');
    assert.equal(menu().sideFlipped, true);
    r.o._searchAppMenu.close(false);
    r.finish();
});

test('the menu key opens the highlighted result menu and typing on goes to the search field', () => {
    const r = setup(), { Clutter } = r.imports.gi;
    r.query('downloads');
    const entry = r.o.searchEntry, text = entry.clutter_text;
    const key = (symbol, character = '', state = 0) => ({ type: () => Clutter.EventType.KEY_PRESS,
        get_key_symbol: () => symbol, get_key_code: () => 0, get_state: () => state, get_key_unicode: () => character });
    const menu = () => r.o._searchAppMenu?._menu;
    r.o._focusSearchEntry();
    for (const event of [key(Clutter.KEY_Menu), key(Clutter.KEY_F10, '', Clutter.ModifierType.SHIFT_MASK)]) {
        assert.equal(r.o._onSearchEntryKeyPress(text, event), true);
        assert.equal(menu().isOpen, true, 'the result menu, not Copy/Paste');
        assert.equal(entry._menu.isOpen, false);
        r.o._searchAppMenu.close(false);
    }
    const typed = [];
    text.insert_unichar = character => typed.push(character);
    r.o._onSearchEntryKeyPress(text, key(Clutter.KEY_Menu));
    // The menu keeps its own keys and shortcuts.
    for (const event of [key(Clutter.KEY_Down), key(Clutter.KEY_space, ' '), key(Clutter.KEY_Return, '\r'),
        key(113, 'q', Clutter.ModifierType.CONTROL_MASK)])
        assert.equal(menu().actor.emit('key-press-event', event), false);
    assert.equal(menu().isOpen, true);
    assert.equal(menu().actor.emit('key-press-event', key(113, 'q')), true);
    assert.deepEqual(typed, ['q']);
    assert.equal(r.o._searchAppMenu.isOpen(), false);
    assert.equal(r.stage.get_key_focus(), text);
    // BackSpace edits the query in the same way.
    r.o._onSearchEntryKeyPress(text, key(Clutter.KEY_Menu));
    assert.equal(menu().actor.emit('key-press-event', key(Clutter.KEY_BackSpace, '\b')), true);
    assert.equal(entry.get_text(), 'download');
    assert.equal(r.o._searchAppMenu.isOpen(), false);
    // Selected text keeps the native Copy/Paste menu.
    r.query('downloads');
    text.get_selection = () => 'down';
    r.o._onSearchEntryKeyPress(text, key(Clutter.KEY_Menu));
    assert.equal(entry._menu.isOpen, true);
    entry._menu.close(false);
    r.finish();
});

test('search and app menus have one width and cap long labels inside it', () => {
    const fs = require('fs'), path = require('path');
    const root = process.env.CMO_RUNTIME_ROOT || path.resolve(__dirname, '..', 'dist', 'modern-overview@mykesarria');
    const css = fs.readFileSync(path.join(root, 'stylesheet.css'), 'utf8');
    const rule = selector => (css.match(new RegExp(selector.replace(/[.]/g, '\\.') + '\\s*\\{([^}]*)\\}')) || [])[1] || '';
    const surface = rule('.overview-app-context-surface');
    // Desktop themes style the same rows with up to three classes; a tie goes
    // to the theme (Mint-X painted its own row image, Mint-Y its box padding).
    for (const line of css.split('\n').filter(line => /^\.(overview-app-context-menu |cmo-menu|popup-combo-menu).*\{/.test(line) && !/StLabel/.test(line)))
        for (const selector of line.slice(0, line.indexOf('{')).split(','))
            if (selector.trim() !== '.overview-app-context-menu')
                assert.ok((selector.match(/[.:]/g) || []).length >= (/:/.test(selector) ? 4 : 3), 'a theme can override: ' + selector.trim());
    const min = /min-width:\s*([0-9.]+)em/.exec(surface)?.[1], max = /max-width:\s*([0-9.]+)em/.exec(surface)?.[1];
    assert.ok(min && min === max, 'one width: min-width equals max-width');
    // Native rows take their longest label's natural width; uncapped, a long
    // file name widened them past the menu (seen on Mint 27, 2026-12-18).
    const label = /max-width:\s*([0-9.]+)em/.exec(rule('.overview-app-context-menu .popup-menu-item StLabel'))?.[1];
    assert.ok(Number(label) >= 14.3, 'the longest translated action (dedicated GPU) fits');
    assert.match(rule('.overview-app-context-menu .popup-subtitle-menu-item StLabel'), /max-width:\s*[0-9.]+em/);
    assert.match(rule('.overview-app-context-surface .popup-subtitle-menu-item:insensitive'), /font-size:\s*[0-9.]+em/,
        'the title scales with the menu font so its cap stays inside the width');
});

test('app grid menus keep the native placement centered on the icon', () => {
    const r = setup();
    const controller = new (A.symbol(r, 'AppContextMenuController'))();
    const source = new r.Actor();
    source.set_position(400, 200); source.set_size(96, 96);
    controller.open({ title: 'Files', items: [{ label: 'Open', icon: 'x', action: () => {} }] }, source);
    const menu = controller._menu;
    assert.equal(menu.actor.x + menu.actor.width / 2, 448);
    controller.destroy();
    r.finish();
});

test('the Trash icon shows full or empty from one asynchronous count per search session', () => {
    const r = setup();
    const { Gio } = r.imports.gi;
    Gio.ThemedIcon = { new_from_names: names => ({ names: [...names] }) };
    let count = 3, queries = 0;
    const pending = [];
    const newForUri = Gio.File.new_for_uri;
    Gio.File.new_for_uri = value => {
        if (value !== 'trash:///') return newForUri(value);
        return { get_uri: () => value, get_path: () => null, get_basename: () => 'trash',
            query_info_async(attributes, flags, priority, cancellable, callback) {
                assert.equal(attributes, 'trash::item-count');
                queries++;
                pending.push(() => callback(this, {}));
            },
            query_info_finish: () => ({ get_attribute_uint32: () => count }) };
    };
    r.query('trash');
    const icon = () => r.panel._sections.get('Places').rows.get_children()[0].get_first_child().get_first_child().get_first_child();
    assert.deepEqual(icon().gicon.names.slice(0, 1), ['user-trash'], 'empty until the count arrives');
    while (pending.length) pending.shift()();
    assert.deepEqual(icon().gicon.names.slice(0, 1), ['user-trash-full'], 'the visible icon updates in place');
    r.query('tras');
    assert.equal(queries, 1, 'typing does not query again');
    assert.deepEqual(icon().gicon.names.slice(0, 1), ['user-trash-full']);
    count = 0;
    r.query(''); r.query('trash');
    while (pending.length) pending.shift()();
    assert.equal(queries, 2);
    assert.deepEqual(icon().gicon.names.slice(0, 1), ['user-trash']);
    r.finish();
});

test('Properties falls back to the folder, and Open with reads the type of an extensionless file', () => {
    const r = setup();
    const calls = stubActions(r);
    const specs = captureMenu(r);
    const { Gio } = r.imports.gi;
    calls.dbusFails = true;
    r.panel._makeFileRow({ path: HOME + '/Docs/report.pdf', name: 'report.pdf', isDirectory: false, icon: null })._overviewOpenContext();
    find(specs[0], 'Properties').action();
    assert.equal(calls.uris.at(-1), 'file://' + HOME + '/Docs', 'no file manager service: open the folder');
    r.advance(1000); r.main.overview.toggle(); r.advance(600);
    const types = [];
    Gio.content_type_guess = () => ['application/octet-stream', true];
    const newForPath = Gio.File.new_for_path;
    Gio.File.new_for_path = value => Object.assign(newForPath(value), {
        query_info() { throw new Error('a right click must not read the disk on the main thread'); },
        query_info_async(_attributes, _flags, _priority, _cancellable, callback) {
            r.io.push(() => callback(this, { get_content_type: () => 'text/x-shellscript' }));
        },
        query_info_finish: result => result
    });
    Gio.AppInfo.get_recommended_for_type = type => { types.push(type); return [{ get_id: () => 'xed', get_name: () => 'Xed', launch() {} }, { get_id: () => 'vim', get_name: () => 'Vim', launch() {} }]; };
    Gio.AppInfo.get_default_for_type = type => { types.push(type); return null; };
    const row = r.panel._makeFileRow({ path: HOME + '/deploy', name: 'deploy', isDirectory: false, icon: null });
    while (r.io.length) r.io.shift()();
    row._overviewOpenContext();
    assert.deepEqual([...new Set(types)], ['text/x-shellscript']);
    assert.deepEqual(Array.from(find(specs[1], 'Open with').submenu, item => item.label), ['Xed', 'Vim']);
    r.finish();
});

test('files and web results open without holding the compositor, and a failure is only logged', () => {
    const r = setup();
    const { Gio } = r.imports.gi;
    const started = [], spawned = [];
    let fails = false;
    Gio.AppInfo = {
        launch_default_for_uri_async: (uri, _context, _cancellable, callback) => { started.push(uri); r.io.push(() => callback(null, {})); },
        launch_default_for_uri_finish: () => { if (fails) throw new Error('no application'); return true; }
    };
    r.imports.misc.util.spawn = argv => { spawned.push([...argv]); return 1; };
    const open = row => { r.advance(1000); r.main.overview.show(); r.advance(600); row._overviewActivate(); while (r.io.length) r.io.shift()(); };
    const file = () => r.panel._makeFileRow({ path: HOME + '/-odd name.txt', name: '-odd name.txt', isDirectory: false, icon: null });
    open(file());
    assert.equal(started.length, 1);
    assert.equal(r.uris.length, 0, 'the synchronous launcher is not used');
    assert.deepEqual(spawned, []);
    fails = true;
    open(file());
    assert.equal(started.length, 2);
    assert.deepEqual(spawned, [], 'xdg-open would ask Gio again');
    assert.equal(r.errors.length, 1);
    assert.match(r.errors.pop(), /could not open file address: Error: no application/);
    r.finish();
});

test('with web search off an address typed again is offered once', () => {
    const r = setup();
    r.extensionSettingsInstances.at(-1).changeValue('search-web', false);
    const web = () => r.panel._sections.get('Web')?.rows.get_children().map(labels) ?? [];
    for (const address of ['example.org/one', 'example.org/two', 'example.org/three']) {
        r.query(address);
        assert.deepEqual(web().map(text => text.includes(address)), [true], web().join(' | '));
        r.query('');
        r.main.overview.hide(); r.advance(700);
        r.main.overview.toggle(); r.advance(700);
        r.query('downloads');
        assert.deepEqual(web(), []);
    }
    r.finish();
});

test('a query without any result says so, once the file search has ended', () => {
    const r = setup();
    r.extensionSettingsInstances.at(-1).changeValue('search-web', false);
    r.o._focusSearchEntry();
    r.o.searchEntry.set_text('zzqqzz'); r.advance(110);
    const label = () => r.panel._emptyLabel;
    assert.ok(!label()?.visible, 'files may still match');
    r.advance(1000); while (r.io.length) r.io.shift()(); r.advance(1000);
    assert.equal(label().visible, true);
    assert.equal(label().text, 'No results found');
    assert.equal(r.panel._scrollView.visible, false, 'the message has the card to itself');
    r.query('downloads');
    assert.equal(label().visible, false, 'a result replaces the message');
    assert.equal(r.panel._scrollView.visible, true);
    r.query('zzqqzz'); r.advance(1500); while (r.io.length) r.io.shift()(); r.advance(500);
    assert.equal(label().visible, true);
    r.query('');
    assert.equal(label().visible, false);
    r.finish();
});

if (failed) {
    console.error(`Places search regressions: FAIL (${failed} failed, ${passed} passed)`);
    process.exitCode = 1;
} else console.log(`Places search regressions: PASS (${passed} passed, 0 failed; simulated runtime)`);
