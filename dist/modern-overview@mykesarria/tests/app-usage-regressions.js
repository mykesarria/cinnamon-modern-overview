#!/usr/bin/env node
'use strict';
// Apps you use rise among equally good search matches. The history is local,
// decays, is saved off the input path and is deleted when turned off.
const assert = require('assert/strict');
const A = require('./access');
const { createRuntime } = require('./runtime-harness');
let passed = 0, failed = 0;
function test(name, callback) {
    try { callback(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}

const USAGE_PATH = '/test-home/.cache/modern-overview@mykesarria/app-usage.json';
const DAY = 86400;

function setup({ stored = null, enabled = true, readError = false } = {}) {
    const r = createRuntime();
    const { GLib, Gio, Cinnamon } = r.imports.gi;
    let now = 1_800_000_000;
    GLib.get_real_time = () => now * 1e6;
    GLib.get_user_cache_dir = () => '/test-home/.cache';
    GLib.mkdir_with_parents = () => 0;
    const writes = [], deletes = [], asyncWrites = [];
    let onDisk = stored !== null;
    GLib.Bytes = class { constructor(data) { this.text = Buffer.from(data).toString('utf8'); } };
    Gio.IOErrorEnum = { NOT_FOUND: 1 };
    Gio.FileCreateFlags = { NONE: 0, REPLACE_DESTINATION: 2 };
    GLib.file_set_contents = (path, text) => { writes.push({ path, text: String(text) }); onDisk = true; return true; };
    const pendingLoads = [];
    const newForPath = Gio.File.new_for_path;
    Gio.File.new_for_path = value => {
        const file = newForPath(value);
        if (value === USAGE_PATH) {
            file.load_contents_async = (cancellable, callback) => pendingLoads.push(() => callback(file, {}));
            file.load_contents_finish = () => {
                if (readError) throw new Error('Input/output error');
                if (!onDisk || stored === null)
                    throw Object.assign(new Error('No such file'), { matches: (domain, code) => domain === Gio.IOErrorEnum && code === 1 });
                return [true, Buffer.from(stored, 'utf8'), ''];
            };
            file.query_exists = () => { throw new Error('synchronous existence check'); };
            file.delete = () => { deletes.push(value); onDisk = false; return true; };
            // An asynchronous save lands only when the test says so.
            file.replace_contents_bytes_async = (bytes, etag, backup, flags, cancellable, callback) =>
                asyncWrites.push(() => { writes.push({ path: value, text: bytes.text }); onDisk = true; callback(file, {}); });
            file.replace_contents_finish = () => true;
        }
        return file;
    };
    const tracker = { app: null, get_window_app: () => tracker.app, is_window_interesting: window => window.interesting !== false };
    Cinnamon.WindowTracker.get_default = () => tracker;
    Cinnamon.AppState = { STOPPED: 0, STARTING: 1, RUNNING: 2 };
    // The app modules this suite exercises, under the names they had before
    // the app grid was split into search, usage and catalog modules.
    const { appSearch, appUsage, appCatalog } = r.modules;
    const grid = {
        syncAppUsage: () => appUsage.syncAppUsage(),
        appUsageBonus: (...args) => appUsage.appUsageBonus(...args),
        releaseAppCatalog: () => appCatalog.releaseAppCatalog(),
        findAppMatches: (...args) => appSearch.findAppMatches(...args),
        _buildAppSearchMetadata: (...args) => appSearch._buildAppSearchMetadata(...args)
    };
    A.symbol(r, 'preferences').appUsage = enabled;
    grid.syncAppUsage();
    const app = id => ({ get_id: () => id, get_state: () => 2 });
    const entries = ['FigCraft', 'File Roller', 'Firefox ESR', 'Navegador Web Firefox'].map((name, index) => ({
        ...grid._buildAppSearchMetadata(name, '', name === 'Navegador Web Firefox' ? 'firefox' : '', 'app' + index + '.desktop'),
        app: app('app' + index + '.desktop')
    }));
    return Object.assign(r, { grid, entries, writes, deletes, tracker, asyncWrites,
        onDisk: () => onDisk,
        flushLoads() { while (pendingLoads.length) pendingLoads.shift()(); },
        landWrites() { while (asyncWrites.length) asyncWrites.shift()(); },
        launch(id) { r.appSystem.emit('app-state-changed', app(id)); },
        focus(id, window = {}) { tracker.app = app(id); r.shell.display.focus_window = window; r.shell.display.emit('notify::focus-window'); },
        later(seconds) { now += seconds; },
        names(query) { return [...grid.findAppMatches(entries, query, 6)].map(entry => entry.displayName); },
        finish() {
            grid.releaseAppCatalog(); r.advance(60_000); this.landWrites();
            assert.equal(r.timers.size, 0);
            assert.equal(r.appSystem._handlers.size, 0);
            assert.deepEqual(r.errors, []);
        }
    });
}

test('a launched app rises among equally good matches but never beats a better match tier', () => {
    const r = setup(); r.flushLoads();
    assert.deepEqual(r.names('fi'), ['FigCraft', 'File Roller', 'Firefox ESR', 'Navegador Web Firefox']);
    for (let i = 0; i < 2; i++) r.launch('app3.desktop');
    assert.equal(r.names('fi')[3], 'Navegador Web Firefox', 'occasional use does not reorder title prefixes');
    for (let i = 0; i < 6; i++) r.launch('app3.desktop');
    assert.equal(r.names('fi')[0], 'Navegador Web Firefox', 'the browser you use regularly comes first');
    r.launch('app1.desktop');
    const order = r.names('fi');
    assert.ok(order.indexOf('File Roller') < order.indexOf('FigCraft'), 'one launch reorders equal prefixes');
    for (let i = 0; i < 30; i++) r.launch('app0.desktop');
    assert.equal(r.names('firefox esr')[0], 'Firefox ESR', 'an exact name still wins over heavy use elsewhere');
    assert.ok(r.grid.appUsageBonus('app0.desktop') <= 400, 'the bonus is capped');
    r.finish();
});

test('focus counts a little, at most once per ten minutes, and use decays over weeks', () => {
    const r = setup(); r.flushLoads();
    r.focus('app2.desktop'); r.focus('app2.desktop'); r.focus('app2.desktop');
    const once = r.grid.appUsageBonus('app2.desktop');
    assert.ok(once > 0);
    r.later(60); r.focus('app2.desktop');
    assert.equal(r.grid.appUsageBonus('app2.desktop'), once, 'rapid refocus is not counted again');
    r.later(601); r.focus('app1.desktop'); r.focus('app2.desktop');
    assert.ok(r.grid.appUsageBonus('app2.desktop') > once);
    r.launch('app0.desktop');
    const fresh = r.grid.appUsageBonus('app0.desktop');
    r.later(14 * DAY);
    assert.ok(r.grid.appUsageBonus('app0.desktop') < fresh, 'two weeks later the launch weighs less');
    r.later(200 * DAY);
    assert.equal(r.grid.appUsageBonus('app0.desktop'), 0, 'old use fades out');
    r.finish();
});

test('the history is saved after a delay and on disable, and loaded back', () => {
    const r = setup(); r.flushLoads();
    r.launch('app3.desktop'); r.launch('app3.desktop');
    assert.equal(r.writes.length, 0, 'nothing is written on the launch itself');
    r.grid.releaseAppCatalog();
    assert.equal(r.writes.length, 1, 'disable flushes pending use synchronously');
    assert.equal(r.writes[0].path, USAGE_PATH);
    const saved = JSON.parse(r.writes[0].text);
    assert.equal(saved.version, 1);
    assert.equal(saved.apps['app3.desktop'][0], 2);

    const back = setup({ stored: r.writes[0].text });
    assert.equal(back.grid.appUsageBonus('app3.desktop'), 0, 'loading is asynchronous');
    back.launch('app1.desktop');
    back.flushLoads();
    assert.ok(back.grid.appUsageBonus('app3.desktop') > 0);
    assert.ok(back.grid.appUsageBonus('app1.desktop') > 0, 'use recorded while loading is merged');
    back.finish();
});

test('a corrupt or hostile file is ignored', () => {
    for (const stored of ['not json', '{"apps": 3}', '{"apps": {"a.desktop": ["x", 1]}, "x": 1}',
        JSON.stringify({ version: 1, apps: { 'b.desktop': [1e9, 9e15, 0] } })]) {
        const r = setup({ stored }); r.flushLoads();
        assert.equal(r.grid.appUsageBonus('a.desktop'), 0);
        assert.ok(r.grid.appUsageBonus('b.desktop') <= 400);
        r.finish();
    }
});

test('turning the setting off stops tracking, forgets the history and deletes the file', () => {
    const r = setup(); r.flushLoads();
    r.launch('app3.desktop');
    A.symbol(r, 'preferences').appUsage = false;
    r.grid.syncAppUsage();
    assert.deepEqual(r.deletes, [USAGE_PATH]);
    assert.equal(r.grid.appUsageBonus('app3.desktop'), 0);
    assert.equal(r.appSystem._handlers.size, 0, 'no tracking signals while off');
    r.launch('app3.desktop');
    r.grid.releaseAppCatalog();
    assert.equal(r.writes.length, 0, 'nothing is saved while off');
    A.symbol(r, 'preferences').appUsage = true;
    r.grid.syncAppUsage(); r.flushLoads();
    r.launch('app2.desktop');
    assert.ok(r.grid.appUsageBonus('app2.desktop') > 0, 'turning it back on starts fresh');
    r.finish();
});

test('turning off during an in-flight save leaves no file, and a quick re-enable starts empty', () => {
    const r = setup(); r.flushLoads();
    r.launch('app3.desktop');
    r.advance(5000);
    assert.equal(r.asyncWrites.length, 1, 'the 5 s save is running');
    A.symbol(r, 'preferences').appUsage = false;
    r.grid.syncAppUsage();
    assert.equal(r.onDisk(), false, 'deleted at once');
    r.landWrites();
    assert.equal(r.onDisk(), false, 'the late write is deleted again');
    A.symbol(r, 'preferences').appUsage = true;
    r.grid.syncAppUsage(); r.flushLoads();
    assert.equal(r.grid.appUsageBonus('app3.desktop'), 0);
    r.finish();
});

test('the desktop, panels and refocusing the same app are not usage', () => {
    const r = setup(); r.flushLoads();
    r.focus('nemo.desktop', { interesting: false });
    assert.equal(r.grid.appUsageBonus('nemo.desktop'), 0, 'desktop window ignored');
    r.focus('app2.desktop');
    const once = r.grid.appUsageBonus('app2.desktop');
    r.later(3600);
    r.focus('app2.desktop');  // e.g. the Overview closed and gave focus back
    assert.equal(r.grid.appUsageBonus('app2.desktop') > once, false);
    r.focus('app1.desktop'); r.focus('app2.desktop');
    assert.ok(r.grid.appUsageBonus('app2.desktop') > once, 'switching back from another app counts');
    r.finish();
});

test('nothing is saved before the stored history is merged, and a read error keeps the file', () => {
    const stored = JSON.stringify({ version: 1, apps: { 'old.desktop': [5, 1_800_000_000, 0] } });
    const early = setup({ stored });
    early.launch('app1.desktop');
    early.advance(6000);
    assert.equal(early.asyncWrites.length + early.writes.length, 0, 'waits for the load');
    early.flushLoads();
    early.advance(6000); early.landWrites();
    const saved = JSON.parse(early.writes.at(-1).text);
    assert.ok(saved.apps['old.desktop'] && saved.apps['app1.desktop'], 'saved file keeps the old history');
    early.finish();

    const broken = setup({ stored, readError: true });
    broken.flushLoads();
    broken.launch('app1.desktop');
    broken.advance(6000); broken.landWrites();
    broken.grid.releaseAppCatalog();
    assert.equal(broken.writes.length, 0, 'an unreadable existing file is not overwritten');
    broken.finish();
});

test('a future focus time in the file does not block focus counting', () => {
    const stored = JSON.stringify({ version: 1, apps: { 'app2.desktop': [1, 1_800_000_000, 1_900_000_000] } });
    const r = setup({ stored }); r.flushLoads();
    const before = r.grid.appUsageBonus('app2.desktop');
    r.later(601); r.focus('app2.desktop');
    assert.ok(r.grid.appUsageBonus('app2.desktop') > before);
    r.finish();
});

test('temporary window-backed apps are neither tracked nor kept from an old file', () => {
    const stored = JSON.stringify({ version: 1, apps: { 'window:8': [3, 1_800_000_000, 0], 'app1.desktop': [1, 1_800_000_000, 0] } });
    const r = setup({ stored }); r.flushLoads();
    r.launch('window:24'); r.focus('window:24');
    assert.equal(r.grid.appUsageBonus('window:24'), 0);
    assert.equal(r.grid.appUsageBonus('window:8'), 0);
    r.launch('app2.desktop');
    r.grid.releaseAppCatalog();
    assert.deepEqual(Object.keys(JSON.parse(r.writes.at(-1).text).apps).sort(), ['app1.desktop', 'app2.desktop']);
    r.finish();
});

if (failed) {
    console.error(`App usage regressions: FAIL (${failed} failed, ${passed} passed)`);
    process.exitCode = 1;
} else console.log(`App usage regressions: PASS (${passed} passed, 0 failed; simulated runtime)`);
