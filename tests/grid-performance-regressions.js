'use strict';
const assert = require('assert/strict');
const A = require('./access');
const {createRuntime} = require('./runtime-harness');
let passed = 0;
function test(name, run) { run(); passed++; console.log('PASS ' + name); }

// Showing the grid maps every mounted button at once: about 26 ms for 123
// apps when an accessibility client makes each mapped actor expensive.
function revealRuntime(costMs) {
    const r = createRuntime();
    const entries = Array.from({length: 120}, (_, i) => ({
        ...A.symbol(r, '_buildAppSearchMetadata')('Application ' + i, '', '', i + '.desktop'),
        app: {get_name: () => 'Application ' + i}
    }));
    A.owner(r, 'getAppCatalog').getAppCatalog = () => entries;
    let clock = 1000;
    r.imports.gi.GLib.get_monotonic_time = () => clock * 1000;
    const frames = [];
    let frame = null;
    const { Meta } = r.imports.gi, later = Meta.later_add, { mainloop } = r.imports, idle = mainloop.idle_add;
    const step = callback => () => {
        frames.push(frame = []);
        try { return callback(); } finally { frame = null; if (!frames.at(-1).length) frames.pop(); }
    };
    const laters = { count: 0 };
    Meta.later_add = (type, callback) => { laters.count++; return later(type, step(callback)); };
    mainloop.idle_add = (callback, priority) => idle(step(callback), priority);
    const grid = new (A.symbol(r, 'AppGrid'))();
    const map = mapped => { grid.actor.mapped = mapped; grid.actor.visible = mapped; grid.actor.emit('notify::mapped'); };
    map(false);
    grid.actor.set_size(800, 420);
    grid._scrollView.get_vscroll_bar().get_adjustment().page_size = 420;
    grid.setAvailWidth(800); grid.prepare();
    grid._gridRows.forEach((row, index) => {
        const show = row.box.show;
        row.box.show = function () {
            if (!this.visible && row.populated) { clock += costMs; frame?.push(index); }
            show.call(this);
        };
    });
    return { r, grid, map, frames, laters,
        shown: () => [...grid._populatedRowIndexes].filter(index => grid._gridRows[index].box.visible).sort((a, b) => a - b),
        mounted: () => [...grid._populatedRowIndexes].sort((a, b) => a - b),
        finish() {
            grid.destroy(); A.symbol(r, 'releaseAppCatalog')(); A.symbol(r, 'release')(); r.advance(1000);
            assert.equal(r.timers.size, 0); assert.deepEqual(r.errors, []);
        } };
}

test('a cheap grid still appears whole in its first frame', () => {
    const f = revealRuntime(0.1);
    assert.ok(f.mounted().length >= 3);
    assert.deepEqual(f.shown(), [], 'rows prepared while hidden wait for the reveal');
    f.map(true); f.r.advance(0);
    assert.ok(f.frames[0].length >= 3, 'one frame shows every mounted row');
    assert.deepEqual(f.shown(), f.mounted());
    f.finish();
});

test('an expensive grid is revealed a few rows per frame, the visible ones first', () => {
    const f = revealRuntime(3);
    f.map(true); f.r.advance(0);
    assert.deepEqual(f.shown(), f.mounted(), 'the reveal completes');
    const order = f.frames.flat();
    assert.ok(f.frames.filter(rows => rows.length).length >= 2, 'spread over frames: ' + JSON.stringify(f.frames));
    assert.ok(f.frames.every(rows => rows.length <= 2), 'within the frame budget: ' + JSON.stringify(f.frames));
    assert.deepEqual(order, [...order].sort((a, b) => a - b), 'top row first');
    // Leaving parks the rows again, so the next visit is spread as well.
    f.frames.length = 0;
    f.map(false);
    assert.deepEqual(f.shown(), []);
    f.map(true); f.r.advance(0);
    assert.ok(f.frames.every(rows => rows.length <= 2) && f.frames.flat().length === f.mounted().length);
    f.finish();
});

test('the reveal ends after a few frames however slow the computer is', () => {
    const f = revealRuntime(200);
    f.map(true); f.r.advance(0);
    assert.ok(f.mounted().length >= 4);
    assert.ok(f.frames.length <= 5, f.frames.length + ' frames');
    assert.deepEqual(f.shown(), f.mounted());
    f.finish();
});

test('only the first step waits for a frame, so a still screen cannot leave rows out', () => {
    // A callback before the redraw runs when something asks for a frame. With
    // animations off nothing does, and the last rows appeared up to 800 ms late.
    const f = revealRuntime(3);
    f.laters.count = 0;
    f.map(true); f.r.advance(0);
    assert.ok(f.frames.length >= 2);
    assert.equal(f.laters.count, 1);
    assert.deepEqual(f.shown(), f.mounted());
    f.finish();
});

test('leaving or focusing during the reveal keeps the grid consistent', () => {
    const f = revealRuntime(3);
    f.map(true);
    const last = f.mounted().at(-1);
    f.grid._focusButtonAt(f.grid._gridRows[last].start);
    assert.ok(f.shown().includes(last), 'a focused button is shown at once');
    assert.equal(f.r.stage.get_key_focus(), f.grid._buttons[f.grid._gridRows[last].start]);
    f.map(false); f.r.advance(0);
    assert.deepEqual(f.shown(), [], 'a pending reveal does not outlive the view');
    f.map(true);
    f.finish();
});

test('grid measurements read the first mounted button without scanning preceding apps', () => {
    const r = createRuntime();
    const entries = Array.from({length:600}, (_, i) => ({
        ...A.symbol(r, '_buildAppSearchMetadata')('Application ' + i, '', '', i + '.desktop'),
        app:{get_name: () => 'Application ' + i}
    }));
    A.owner(r, 'getAppCatalog').getAppCatalog = () => entries;
    const grid = new (A.symbol(r, 'AppGrid'))();
    try {
        grid.actor.set_size(800, 420);
        grid._scrollView.get_vscroll_bar().get_adjustment().page_size = 420;
        grid.setAvailWidth(800); grid.prepare(); r.advance(0);
        grid._viewportAdjustment.value = (grid._gridRows.length - 4) * (grid._rowHeight + grid._rowGap);
        grid._updateVisibleRows(); r.advance(0);
        const mounted = Array.from(grid._populatedRowIndexes).sort((a, b) => a - b);
        assert.ok(mounted[0] > 50, 'the viewport must be deep into the catalog');
        // Set insertion order can differ from visual row order after scrolling.
        grid._populatedRowIndexes = new Set(mounted.slice().reverse());
        const first = grid._gridRows[mounted[0]].start;
        const reads = [];
        grid._buttons = new Proxy(grid._buttons, {get(target, key, receiver) {
            if (typeof key === 'string' && /^\d+$/.test(key)) reads.push(Number(key));
            return Reflect.get(target, key, receiver);
        }});
        grid.setAvailWidth(800); grid._updateVisibleRows();
        assert.equal(reads.length, 2, 'each measurement should read one mounted button');
        assert.deepEqual(reads, [first, first], 'each measurement should read only its mounted sample');
    } finally {
        grid.destroy(); A.symbol(r, 'releaseAppCatalog')(); A.symbol(r, 'release')(); r.advance(1000);
    }
    assert.equal(r.timers.size, 0); assert.deepEqual(r.errors, []);
});

test('metadata normalizes each field once and preserves accented punctuation matches', () => {
    const r = createRuntime();
    const module = r.modules.appSearch;
    const normalize = module._normalizeSearchPhrase;
    let calls = 0;
    module._normalizeSearchPhrase = value => { calls++; return normalize(value); };
    const metadata = module._buildAppSearchMetadata(
        '  Éditeur.Code / Açúcar (Pro)  ', 'Cálculos científicos; Álgebra_2',
        'São-Paulo, ação:edição', 'org.exémplo.Éditeur_Code.DESKTOP');
    assert.equal(calls, 4);
    assert.deepEqual(JSON.parse(JSON.stringify(metadata)), {
        displayName:'Éditeur.Code / Açúcar (Pro)',
        description:'Cálculos científicos; Álgebra_2',
        keywords:'São-Paulo, ação:edição',
        desktopId:'org.exémplo.Éditeur_Code.DESKTOP',
        name:'editeur code acucar pro', descriptionSearch:'calculos cientificos algebra 2',
        keywordsSearch:'sao paulo acao edicao', idSearch:'org exemplo editeur code',
        nameWords:['editeur','code','acucar','pro'],
        descriptionWords:['calculos','cientificos','algebra','2'],
        keywordWords:['sao','paulo','acao','edicao'], idWords:['org','exemplo','editeur','code'],
        initials:'ecap', compactName:'editeurcodeacucarpro',
        searchText:'editeur code acucar pro calculos cientificos algebra 2 sao paulo acao edicao org exemplo editeur code'
    });
    for (const query of ['editeur acucar', 'cálculos', 'sao paulo', 'exemplo'])
        assert.equal(module.findAppMatches([metadata], query, 1).length, 1, query);
    assert.deepEqual(r.errors, []);
});

test('empty normalized fields keep empty word arrays and search text', () => {
    const r = createRuntime();
    const metadata = A.symbol(r, '_buildAppSearchMetadata')('\u0000 \t', ' / : ', ' [ ]; ', '.desktop');
    for (const key of ['nameWords','descriptionWords','keywordWords','idWords'])
        assert.deepEqual(Array.from(metadata[key]), [], key);
    assert.equal(metadata.initials, ''); assert.equal(metadata.compactName, '');
    assert.equal(metadata.searchText, ''); assert.deepEqual(r.errors, []);
});

console.log(passed + ' grid performance regression tests passed');
