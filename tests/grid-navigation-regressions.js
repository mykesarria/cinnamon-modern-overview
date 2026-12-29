#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const { openCatalog } = require('./performance-fixture');
let passed = 0, failed = 0;
function test(name, run) {
    try { run(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}
function setup() {
    const r = openCatalog(100);
    r.overview.showAppGrid(); r.advance(300);
    r.grid = r.overview.appGrid;
    r.focus = index => { r.grid._focusButtonAt(index); r.advance(0); return r.stage.get_key_focus(); };
    r.refresh = () => { r.appSystem.emit('installed-changed'); r.advance(0); };
    r.openMenu = source => {
        assert.equal(r.grid.openAppContextMenu(source._overviewApp, source), true);
        r.advance(0);
        assert.ok(r.grid._contextMenu._menu.actor.contains(r.stage.get_key_focus()));
    };
    const finish = r.finish;
    r.finish = () => {
        finish();
        assert.equal(r.timers.size, 0);
        assert.equal(r.modalCount, 0);
        assert.equal(r.stage._handlers.size, 0);
        assert.deepEqual(r.errors, []);
    };
    return r;
}

test('catalog reordering preserves the focused app identity', () => {
    const r = setup(), source = r.focus(15), app = source._overviewApp;
    const [entry] = r.entries.splice(15, 1);
    r.entries.unshift(entry); r.refresh();
    assert.equal(source.destroyed, true);
    assert.ok(r.stage.get_key_focus() === r.grid._buttons[0]);
    assert.ok(r.stage.get_key_focus()._overviewApp === app);
    r.finish();
});

test('removing the focused app selects its successor or the final surviving app', () => {
    for (const index of [15, 99]) {
        const r = setup(), source = r.focus(index);
        r.entries.splice(index, 1); r.refresh();
        const target = Math.min(index, r.entries.length - 1);
        assert.equal(source.destroyed, true);
        assert.ok(r.stage.get_key_focus() === r.grid._buttons[target]);
        r.grid._onButtonKeyPress(r.stage.get_key_focus(), {
            get_key_symbol: () => r.imports.gi.Clutter.KEY_Home, get_state: () => 0
        });
        assert.ok(r.stage.get_key_focus() === r.grid._buttons[0]);
        r.finish();
    }
});

test('catalog refresh and width changes return menu focus to the surviving source app', () => {
    for (const rebuild of ['catalog', 'width']) {
        const r = setup(), source = r.focus(15), app = source._overviewApp;
        r.openMenu(source);
        if (rebuild === 'catalog') r.refresh();
        else { r.grid.setAvailWidth(640); r.advance(0); }
        assert.equal(source.destroyed, true);
        assert.equal(r.grid.isContextMenuOpen(), false);
        assert.ok(r.stage.get_key_focus() === r.grid._buttons[15]);
        assert.ok(r.stage.get_key_focus()._overviewApp === app);
        r.finish();
    }
});

test('removing a keyboard menu source selects the next app', () => {
    const r = setup(), source = r.focus(15);
    r.openMenu(source);
    r.entries.splice(15, 1); r.refresh();
    assert.equal(source.destroyed, true);
    assert.equal(r.grid.isContextMenuOpen(), false);
    assert.ok(r.stage.get_key_focus() === r.grid._buttons[15]);
    r.finish();
});

test('an empty catalog returns grid and menu keyboard ownership to search', () => {
    for (const menuOpen of [false, true]) {
        const r = setup(), source = r.focus(15);
        if (menuOpen) r.openMenu(source);
        r.entries.length = 0; r.refresh();
        assert.equal(r.grid._buttons.length, 0);
        assert.ok(r.stage.get_key_focus() === r.overview.searchEntry.clutter_text);
        r.finish();
    }
});

test('rebuilding while search owns focus keeps that ownership', () => {
    for (const empty of [false, true]) {
        const r = setup();
        r.overview._focusSearchEntry();
        const focused = r.stage.get_key_focus();
        if (empty) r.entries.length = 0;
        r.refresh();
        assert.ok(r.stage.get_key_focus() === focused);
        r.finish();
    }
});

console.log(`Grid navigation regressions: ${failed ? 'FAIL' : 'PASS'} (${passed} passed, ${failed} failed)`);
if (failed) process.exitCode = 1;
