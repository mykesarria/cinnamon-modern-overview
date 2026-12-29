#!/usr/bin/env node
'use strict';
const assert = require('assert/strict');
const A = require('./access');
const { createRuntime } = require('./runtime-harness');
const { openCatalog } = require('./performance-fixture');

let passed = 0, failed = 0;
function test(name, callback) {
    try { callback(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}
function finish(r) {
    r.finish();
    assert.equal(r.timers.size, 0, 'pending callbacks after disable');
    assert.equal(r.modalCount, 0, 'modal grab leaked after disable');
    assert.equal(r.stage._handlers.size, 0, 'stage signals leaked after disable');
    assert.equal(r.appSystem._handlers.size, 0, 'app-system signals leaked after disable');
    assert.equal(r.shell.display._handlers.size, 0, 'display signals leaked after disable');
    assert.deepEqual(r.errors, []);
}
function assertViewState(overview, mode) {
    assert.equal(overview._viewMode, mode);
    assert.equal(overview.isAppGridVisible, mode === 'apps');
    assert.equal(overview.isSearchVisible, mode === 'search');
}

test('responsive native motion profile is pinned across the cleanup-only alpha', () => {
    const r = createRuntime();
    const m = A.symbol(r, 'MOTION');
    assert.deepEqual({
        overviewEnter: m.overviewEnter,
        overviewExit: m.overviewExit,
        overviewWindowEnter: m.overviewWindowEnter,
        overviewWindowExit: m.overviewWindowExit,
        overviewWindowMove: m.overviewWindowMove,
        overviewChromeDelay: m.overviewChromeDelay,
        overviewChromeEnter: m.overviewChromeEnter,
        viewEnter: m.viewEnter,
        viewExit: m.viewExit,
        windowMove: m.windowMove,
        workspace: m.workspace,
        workspaceDragFade: m.workspaceDragFade,
        swipeSettle: m.swipeSettle,
        feedbackIn: m.feedbackIn,
        feedbackOut: m.feedbackOut
    }, {
        overviewEnter: 260,
        overviewExit: 210,
        overviewWindowEnter: 300,
        overviewWindowExit: 260,
        overviewWindowMove: 280,
        overviewChromeDelay: 190,
        overviewChromeEnter: 100,
        viewEnter: 110,
        viewExit: 75,
        windowMove: 230,
        workspace: 160,
        workspaceDragFade: 160,
        swipeSettle: 120,
        feedbackIn: 75,
        feedbackOut: 85
    });
    assert.deepEqual(r.errors, []);
});

test('one authoritative view mode keeps public Apps/Search flags coherent through origin-aware Escape', () => {
    const r = openCatalog();
    const overview = r.overview;
    assertViewState(overview, 'workspaces');

    overview.showAppGrid(); r.advance(250);
    assertViewState(overview, 'apps');

    overview._focusSearchEntry();
    overview.searchEntry.set_text('firefox'); r.advance(180);
    assertViewState(overview, 'search');
    assert.equal(overview._viewBeforeSearch, 'apps');
    assert.equal(overview._escapeCurrentSurface(), true);
    r.advance(180);
    assertViewState(overview, 'apps');

    assert.equal(overview._escapeCurrentSurface(), true);
    r.advance(180);
    assertViewState(overview, 'workspaces');

    overview._focusSearchEntry();
    overview.searchEntry.set_text('firefox'); r.advance(180);
    assertViewState(overview, 'search');
    assert.equal(overview._viewBeforeSearch, 'workspaces');
    assert.equal(overview._escapeCurrentSurface(), true);
    r.advance(180);
    assertViewState(overview, 'workspaces');
    finish(r);
});

test('fifty complete close/reopen cycles keep launcher identity and signal ownership bounded', () => {
    const r = openCatalog();
    r.overview.showAppGrid(); r.advance(300);
    const overview = r.overview;
    const grid = overview.appGrid;
    const entry = overview.searchEntry;
    const results = overview.searchResultsPanel;
    const appHandlers = r.appSystem._handlers.size;
    // The pre-built Windows scene keeps a constant set of invalidation
    // listeners for the extension lifetime; they must never accumulate.
    let displayHandlers = -1;

    for (let i = 0; i < 50; i++) {
        overview.hide(); r.advance(450);
        assert.equal(overview.visible, false);
        assert.equal(r.modalCount, 0);
        assert.equal(overview.workspacesView, null);
        assert.equal(r.stage._handlers.size, 0);

        overview.showAppGrid(); r.advance(450);
        assert.equal(overview.appGrid, grid);
        assert.equal(overview.searchEntry, entry);
        assert.equal(overview.searchResultsPanel, results);
        assert.equal(r.modalCount, 1);
        assert.equal(r.appSystem._handlers.size, appHandlers);
        assert.equal(overview.workspacesView, null);
        if (displayHandlers < 0) displayHandlers = r.shell.display._handlers.size;
        assert.equal(r.shell.display._handlers.size, displayHandlers);
        // An open Overview never keeps a spare scene alive.
        assert.equal(A.scene(overview).view, null);
        assertViewState(overview, 'apps');
    }
    finish(r);
});

test('Cinnamon 6.8 reload: modules resolve each other through the importer Cinnamon clears', () => {
    // A reload must run the new code. Cinnamon 6.8 clears Extension.imports
    // on unload, but never imports.extensions[UUID], so a module read from
    // there would stay cached until the session restarts.
    const r = createRuntime({ xletImporter: true });
    r.modules.extension.enable();
    const overview = A.overview(r);
    overview.show(); r.advance(450);
    overview.showAppGrid(); r.advance(450);
    overview.searchEntry.set_text('fire'); r.advance(450);
    overview.hide(); r.advance(450);
    r.modules.extension.disable(); r.advance(1000);
    assert.deepEqual(r.staleExtensionReads, []);
    assert.deepEqual(r.errors, []);
});

test('Cinnamon 6.8: the copy that the test-spice script of Cinnamon Spices installs also works', () => {
    // That script puts "devtest-" before the UUID, in metadata.json and in
    // the folder name, so modules and settings are only found under that name.
    const uuid = 'devtest-modern-overview@mykesarria';
    const r = createRuntime({ xletImporter: true, xletUuid: uuid });
    r.modules.extension.init({ uuid, path: '/test-home/' + uuid });
    r.modules.extension.enable();
    const overview = A.overview(r);
    overview.show(); r.advance(450);
    overview.showAppGrid(); r.advance(450);
    overview.hide(); r.advance(450);
    assert.deepEqual(r.extensionSettingsInstances.map(settings => settings.uuid), [uuid]);
    r.modules.extension.disable(); r.advance(1000);
    assert.deepEqual(r.staleExtensionReads, []);
    assert.deepEqual(r.errors, []);
});

test('Cinnamon 6.6 reload: without an xlet importer modules keep the imports.extensions path', () => {
    // Cinnamon 6.6 has no getCurrentExtension; it deletes
    // imports.extensions[UUID] on unload, so that path reloads there.
    const r = createRuntime();
    assert.equal(r.imports.ui.extension, undefined);
    r.modules.extension.enable();
    const overview = A.overview(r);
    overview.show(); r.advance(450);
    overview.hide(); r.advance(450);
    r.modules.extension.disable(); r.advance(1000);
    assert.deepEqual(r.errors, []);
});

console.log(`Architecture/lifecycle regressions: ${failed ? 'FAIL' : 'PASS'} (${passed} passed, ${failed} failed; simulated runtime)`);
process.exitCode = failed ? 1 : 0;
