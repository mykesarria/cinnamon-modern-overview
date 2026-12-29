#!/usr/bin/env node
'use strict';
const assert = require('assert/strict');
const A = require('./access');
const { createRuntime } = require('./runtime-harness');
let passed = 0, failed = 0;
function test(name, run) {
    try { run(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.message.split('\n')[0]); }
}
function setup(description = 'Original description') {
    const r = createRuntime({ availableIcons: ['icon-original', 'icon-updated'] });
    r.name = 'Application Original'; r.description = description;
    r.app = { get_name: () => r.name, get_description: () => r.description, activate() {} };
    r.entry = () => ({ ...A.symbol(r, '_buildAppSearchMetadata')(
        r.name, r.description, '', 'application.desktop'), app: r.app });
    r.entries = [r.entry()];
    A.owner(r, 'getAppCatalog').getAppCatalog = () => r.entries;
    const grid = r.grid = new (A.symbol(r, 'AppGrid'))(null,
        () => r.panel.setApps(r.entries, true));
    grid.actor.set_size(720, 360); grid.setAvailWidth(720); grid.prepare();
    const panel = r.panel = new (A.symbol(r, 'SearchResults'))(r.entries, null, null);
    panel.search('application'); panel.focusFirst();
    r.row = panel._appRows.get(r.app);
    r.refresh = () => { r.entries = [r.entry()]; r.appSystem.emit('installed-changed'); r.advance(110); };
    r.finish = () => {
        panel.destroy(); grid.destroy(); A.symbol(r, 'releaseAppCatalog')();
        A.symbol(r, 'release')(); r.advance(1000);
        assert.equal(r.timers.size, 0); assert.equal(r.appSystem._handlers.size, 0);
        assert.equal(r.stage._handlers.size, 0); assert.equal(r.modalCount, 0);
        assert.equal(r.errors.length, 0);
    };
    return r;
}
function labels(actor) {
    return actor.get_children().flatMap(child =>
        child.style_class === 'cmo-result-label' || child.style_class === 'cmo-result-description'
            ? [child] : labels(child));
}
function assertText(r, name, description) {
    const row = r.panel._appRows.get(r.app), text = labels(row);
    assert.ok(row === r.row, 'metadata refresh should retain its result actor');
    assert.equal(text[0].text, name);
    assert.equal(text[1]?.visible ? text[1].text : '', description);
    assert.ok(r.stage.get_key_focus() === row, 'metadata refresh should retain keyboard focus');
    assert.ok(r.panel._selectedResult === row, 'metadata refresh should retain selection');
}

test('an installed desktop update refreshes Grid and Search labels without replacing Search focus', () => {
    const r = setup();
    try {
        r.name = 'Application Updated'; r.description = 'Updated description'; r.refresh();
        assertText(r, r.name, r.description);
        const button = r.grid._buttons.find(button => button?._overviewApp === r.app);
        assert.ok(button, 'updated app remains in the visible grid');
        assert.equal(button.get_first_child().get_children()[1].text, r.name);
    } finally { r.finish(); }
});

test('adding a desktop description reveals it in the retained Search result', () => {
    const r = setup('');
    try { r.description = 'New description'; r.refresh(); assertText(r, r.name, r.description); }
    finally { r.finish(); }
});

test('removing and restoring a desktop description updates visibility and theme bindings', () => {
    const r = setup();
    try {
        r.description = ''; r.refresh(); assertText(r, r.name, '');
        r.description = 'Restored description'; r.refresh(); assertText(r, r.name, r.description);
        const description = labels(r.row)[1];
        assert.ok(description.style.includes('color:'), 'restored description remains themed');
    } finally { r.finish(); }
});

test('several catalog changes publish only the latest desktop metadata to the open query', () => {
    const r = setup();
    try {
        r.name = 'Application Intermediate'; r.entries = [r.entry()]; r.appSystem.emit('installed-changed');
        r.name = 'Application Latest'; r.description = 'Latest description'; r.refresh();
        assertText(r, r.name, r.description);
        assert.equal(r.panel._appRows.size, 1);
    } finally { r.finish(); }
});

test('legacy metadata without a description field follows the current native App description', () => {
    const r = setup();
    try {
        r.description = 'Native updated description';
        const entry = r.entry(); delete entry.description; r.entries = [entry];
        r.appSystem.emit('installed-changed'); r.advance(110);
        assertText(r, r.name, r.description);
    } finally { r.finish(); }
});

test('a new App identity after reinstallation replaces the old cached Search row', () => {
    const r = setup();
    try {
        const previousApp = r.app;
        let activated = 0;
        r.app = { get_name: () => 'Application Reinstalled', activate() { activated++; } };
        r.name = 'Application Reinstalled'; r.description = 'Replacement'; r.refresh();
        r.row = r.panel._appRows.get(r.app);
        // Rows are pooled: the old row may come back bound to the new App.
        assert.ok(r.row, 'reinstalled app has a row');
        assert.ok(!r.panel._appRows.has(previousApp), 'the stale App identity is gone');
        assertText(r, r.name, r.description);
        r.row._overviewActivate();
        assert.equal(activated, 1, 'the row acts on the reinstalled App');
    } finally { r.finish(); }
});

test('a catalog refresh replaces a cached native icon while preserving row and keyboard focus', () => {
    const r = setup();
    try {
        let iconName = 'icon-original';
        r.app.create_icon_texture = size => {
            const snapshot = iconName;
            return new r.imports.gi.St.Icon({ gicon: { get_names: () => [snapshot] }, icon_size: size });
        };
        r.refresh();
        const iconBin = r.row.get_first_child().get_first_child();
        const previous = iconBin.get_first_child();
        assert.equal(previous.get_gicon().get_names()[0], 'icon-original');
        iconName = 'icon-updated'; r.refresh();
        const icon = iconBin.get_first_child();
        assert.equal(icon.get_gicon().get_names()[0], iconName);
        assert.ok(icon !== previous && previous.destroyed, 'old native icon must be released');
        assertText(r, r.name, r.description);
    } finally { r.finish(); }
});

test('normal typing reuses the same native icon for a stable catalog entry', () => {
    const r = setup();
    try {
        let creates = 0;
        r.app.create_icon_texture = size => {
            creates++;
            return new r.imports.gi.St.Icon({ icon_name: 'application-x-executable', icon_size: size });
        };
        r.refresh();
        const initialCreates = creates;
        assert.ok(initialCreates > 0, 'catalog refresh must exercise native icon creation');
        const icon = r.row.get_first_child().get_first_child().get_first_child();
        for (const query of ['app', 'appl', 'appli', 'application']) r.panel.search(query, true);
        assert.equal(creates, initialCreates, 'typing must not recreate application icons');
        assert.ok(r.row.get_first_child().get_first_child().get_first_child() === icon);
        assertText(r, r.name, r.description);
    } finally { r.finish(); }
});

console.log(`Grid/Search refresh regressions: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
