'use strict';
const assert = require('assert/strict');
const A = require('./access');
const {createRuntime} = require('./runtime-harness');
let passed = 0;
function test(name, run) { run(); passed++; console.log('PASS ' + name); }

function fixture() {
    const r = createRuntime();
    // The installed CMenu typelib uses DIRECTORY=1 and ENTRY=2.
    const kinds = r.imports.gi.CMenu.TreeItemType;
    assert.equal(kinds.DIRECTORY, 1); assert.equal(kinds.ENTRY, 2);
    const apps = new Map();
    let root = directory([]);
    let treeReads = 0;
    r.appSystem.get_tree = () => { treeReads++; return {get_root_directory: () => root}; };
    r.appSystem.lookup_app = id => apps.get(id) || null;
    function directory(items, hidden = false) {
        return {
            get_is_nodisplay: () => hidden,
            iter() {
                let index = -1;
                return {
                    next() { index++; return index < items.length ? items[index].type : kinds.INVALID; },
                    get_directory: () => items[index].directory,
                    get_entry: () => ({get_desktop_file_id: () => items[index].id})
                };
            }
        };
    }
    function app(id, name, options = {}) {
        const values = {name, description:options.description || '', keywords:options.keywords || '', hidden:!!options.hidden};
        const value = {
            get_id: () => id,
            get_name: () => values.name,
            get_description: () => values.description,
            get_keywords: () => values.keywords,
            get_nodisplay: () => values.hidden
        };
        apps.set(id, value);
        return {app:value, values};
    }
    return {
        r, apps, app, directory,
        entry: id => ({type:kinds.ENTRY, id}),
        child: value => ({type:kinds.DIRECTORY, directory:value}),
        setRoot(value) { root = value; },
        catalog: () => A.symbol(r, 'getAppCatalog')(),
        ids: () => Array.from(A.symbol(r, 'getAppCatalog')(), entry => entry.desktopId),
        get treeReads() { return treeReads; },
        finish() {
            A.symbol(r, 'releaseAppCatalog')();
            assert.equal(r.appSystem._handlers.size, 0);
            assert.equal(r.timers.size, 0);
            assert.deepEqual(r.errors, []);
        }
    };
}

test('catalog skips hidden directories and still deduplicates apps in visible categories', () => {
    const f = fixture();
    f.app('hidden.desktop', 'Hidden only');
    f.app('duplicate.desktop', 'Alpha');
    f.app('nested.desktop', 'Zulu');
    f.setRoot(f.directory([
        f.child(f.directory([f.entry('hidden.desktop'), f.entry('duplicate.desktop')], true)),
        f.child(f.directory([
            f.entry('duplicate.desktop'),
            f.child(f.directory([f.entry('nested.desktop'), f.entry('duplicate.desktop')]))
        ])),
        f.entry('duplicate.desktop')
    ]));
    assert.deepEqual(f.ids(), ['duplicate.desktop', 'nested.desktop']);
    f.finish();
});

test('catalog skips a hidden nested category without hiding its visible sibling', () => {
    const f = fixture();
    f.app('hidden.desktop', 'Hidden');
    f.app('visible.desktop', 'Visible');
    f.setRoot(f.directory([f.child(f.directory([
        f.child(f.directory([f.entry('hidden.desktop')], true)),
        f.child(f.directory([f.entry('visible.desktop')]))
    ]))]));
    assert.deepEqual(f.ids(), ['visible.desktop']);
    f.finish();
});

test('catalog filters NoDisplay and unresolved entries supplied by the menu tree', () => {
    const f = fixture();
    f.app('nodisplay.desktop', 'NoDisplay', {hidden:true});
    f.app('visible.desktop', 'Visible');
    // CMenu already removes Hidden/OnlyShowIn/NotShowIn entries; NoDisplay
    // remains because Cinnamon uses INCLUDE_NODISPLAY for its shared tree.
    f.setRoot(f.directory([
        f.entry('nodisplay.desktop'), f.entry('missing.desktop'), f.entry('visible.desktop')
    ]));
    assert.deepEqual(f.ids(), ['visible.desktop']);
    f.finish();
});

test('installed-changed refreshes installation, removal and metadata on the same app object', () => {
    const f = fixture();
    const first = f.app('first.desktop', 'Before', {description:'Before comment'});
    f.setRoot(f.directory([f.entry('first.desktop')]));
    assert.deepEqual(f.ids(), ['first.desktop']);
    const grid = new (A.symbol(f.r, 'AppGrid'))();
    assert.equal(f.r.appSystem._handlers.size, 1);
    const second = f.app('second.desktop', 'Second');
    first.values.name = 'After'; first.values.description = 'After comment';
    f.setRoot(f.directory([f.entry('first.desktop'), f.entry('second.desktop')]));
    f.r.appSystem.emit('installed-changed');
    const refreshed = f.catalog();
    assert.deepEqual(Array.from(refreshed, entry => entry.desktopId), ['first.desktop', 'second.desktop']);
    assert.ok(refreshed[0].app === first.app);
    assert.equal(refreshed[0].displayName, 'After');
    assert.equal(refreshed[0].description, 'After comment');
    f.apps.delete('first.desktop');
    f.setRoot(f.directory([f.entry('second.desktop')]));
    f.r.appSystem.emit('installed-changed');
    assert.deepEqual(Array.from(f.catalog(), entry => entry.desktopId), ['second.desktop']);
    assert.ok(f.catalog()[0].app === second.app);
    grid.destroy();
    f.finish();
});

test('Apps defers search-only metadata and shares the refreshed catalog with Search', () => {
    const f = fixture();
    const { app, values } = f.app('first.desktop', 'First', {description: 'Before'});
    let descriptions = 0;
    app.get_description = () => { descriptions++; return values.description; };
    f.setRoot(f.directory([f.entry('first.desktop')]));
    const grid = new (A.symbol(f.r, 'AppGrid'))();
    grid.setAvailWidth(800); grid.prepare();
    assert.equal(descriptions, 0, 'opening Apps needs only the tile data');
    assert.equal(grid._buttons[0]._overviewApp, app);
    assert.equal(f.catalog()[0].description, 'Before');
    assert.equal(descriptions, 1);
    values.description = 'After';
    f.r.appSystem.emit('installed-changed');
    assert.equal(descriptions, 1, 'refreshing Apps does not rebuild the search index');
    assert.equal(f.catalog()[0].description, 'After');
    assert.equal(descriptions, 2);
    assert.equal(f.treeReads, 2, 'Apps and Search share each catalog walk');
    grid.destroy(); f.finish();
});

test('catalog cache is copied for callers and invalidated without an open grid', () => {
    const f = fixture();
    f.app('first.desktop', 'First');
    f.setRoot(f.directory([f.entry('first.desktop')]));
    const copy = f.catalog(); copy.length = 0;
    assert.deepEqual(f.ids(), ['first.desktop']);
    assert.equal(f.treeReads, 1);
    f.app('second.desktop', 'Second');
    f.setRoot(f.directory([f.entry('second.desktop')]));
    f.r.appSystem.emit('installed-changed');
    assert.deepEqual(f.ids(), ['second.desktop']);
    assert.equal(f.treeReads, 2);
    f.finish();
});

console.log(passed + ' grid catalog regression tests passed');
