#!/usr/bin/env node
'use strict';
// Long mixed use must not accumulate anything: after every round of
// opening, Apps, search, workspace switching, desktop changes and closing,
// the live actor count, pending callbacks, signal handlers on shell objects
// and the modal grab return to the same values. A slow leak in one path
// shows up here as monotonic growth long before it is visible natively.
const assert = require('assert/strict');
const A = require('./access');
const { configureWindows } = require('./fluidity-fixture');
const { createRuntime } = require('./runtime-harness');
let passed = 0, failed = 0;
function test(name, callback) {
    try { callback(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}

const SETTLE = 2500;   // longer than the spare rebuild debounce and every animation
const ROUNDS = 40;

function start() {
    const r = createRuntime();
    configureWindows(r, 6, 3);
    r.modules.extension.enable();
    r.advance(5000);   // startup spare and launcher warm-up
    return r;
}
const overviewOf = r => A.overview(r);

function emitters(r) {
    return [r.shell.display, r.stage, r.shell.window_manager, r.shell.workspace_manager, r.appSystem,
        r.themeContext, r.iconTheme, r.gtkSettings, r.main.layoutManager, r.main.overview, ...r.workspaceSet]
        .filter(emitter => emitter && emitter._handlers);
}
function sample(r) {
    return {
        actors: r.stats.created - r.stats.destroyed,
        timers: r.timers.size,
        handlers: emitters(r).reduce((sum, emitter) => sum + emitter._handlers.size, 0),
        modal: r.modalCount
    };
}

function type(o, r, text) {
    o._focusSearchEntry();
    for (let i = 1; i <= text.length; i++) { o.searchEntry.set_text(text.slice(0, i)); r.advance(60); }
    r.advance(400);
}

// One round touches every surface a session uses.
function round(r, index) {
    const o = overviewOf(r);
    o.show(); r.advance(800);
    assert.equal(o.visible && o._viewMode, 'workspaces');
    o.hide(); r.advance(SETTLE);
    assert.equal(o.visible, false);

    o.toggleAppGrid(); r.advance(800);
    assert.equal(o._viewMode, 'apps');
    o.appGrid?._scrollView?.vscroll?.adjustment && (o.appGrid._scrollView.vscroll.adjustment.value = 200);
    r.advance(300); o.hide(); r.advance(SETTLE);

    o.show(); r.advance(800);
    type(o, r, index % 2 ? 'fire' : 'term');
    assert.equal(o._viewMode, 'search');
    o.searchEntry.set_text(''); r.advance(400);
    o._setBaseView('apps', true); r.advance(500);
    o._setBaseView('workspaces', true); r.advance(500);
    o.hide(); r.advance(SETTLE);

    o.show(); r.advance(800);
    const target = (index + 1) % r.workspaceSet.length;
    r.workspaceSet[target].activate(); r.advance(800);
    assert.equal(r.shell.workspace_manager.get_active_workspace_index(), target);
    o.hide(); r.advance(SETTLE);

    // A desktop change while closed dirties the pre-built scene.
    r.shell.display.emit('window-created', null);
    r.advance(SETTLE);

    // Reversals: close during the opening, reopen during the close.
    o.show(); r.advance(120); o.hide(); r.advance(80); o.show(); r.advance(900); o.hide(); r.advance(SETTLE);
}

test(`${ROUNDS} mixed rounds leave no actors, callbacks, handlers or grabs behind`, () => {
    const r = start();
    round(r, 0); round(r, 1);   // warm-up: lazily built views and caches
    const base = sample(r);
    const history = [base];
    for (let index = 2; index < ROUNDS; index++) {
        round(r, index);
        history.push(sample(r));
    }
    const last = history.at(-1);
    assert.deepEqual(r.errors, []);
    assert.equal(last.modal, 0, 'every close releases the modal grab');
    for (const key of ['actors', 'timers', 'handlers'])
        assert.ok(history.every(entry => entry[key] === base[key]),
            `${key} changed over the soak: ${history.map(entry => entry[key]).join(' ')}`);
    r.modules.extension.disable(); r.advance(1000);
    assert.equal(r.timers.size, 0, 'pending callbacks after disable');
    assert.equal(r.shell.display._handlers.size, 0);
});

test('disable/enable cycles between rounds return to the same footprint', () => {
    const r = start();
    round(r, 0);
    const base = sample(r);
    for (let cycle = 0; cycle < 10; cycle++) {
        r.modules.extension.disable(); r.advance(1000);
        assert.equal(r.timers.size, 0, 'pending callbacks after disable');
        r.modules.extension.enable(); r.advance(5000);
        round(r, cycle);
        const now = sample(r);
        assert.deepEqual(now, base, `cycle ${cycle}: ${JSON.stringify(now)} vs ${JSON.stringify(base)}`);
    }
    assert.deepEqual(r.errors, []);
    r.modules.extension.disable(); r.advance(1000);
});

console.log(`Soak regressions: ${failed ? 'FAIL' : 'PASS'} (${passed} passed, ${failed} failed; simulated runtime)`);
if (failed) process.exitCode = 1;
