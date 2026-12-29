#!/usr/bin/env node
'use strict';

// Contract with the installed Cinnamon: every private member the runtime reads,
// patches or overrides must still exist with the shape the extension expects.
// A Cinnamon update that renames one of them fails here instead of silently
// degrading drag-and-drop, panel autohide or the panel launcher in a session.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const repo = path.resolve(__dirname, '..');
const runtimeRoot = process.env.CMO_RUNTIME_ROOT || path.join(repo, 'dist/modern-overview@mykesarria');
const ui = '/usr/share/cinnamon/js/ui/';
const misc = '/usr/share/cinnamon/js/misc/';

if (!fs.existsSync(ui + 'dnd.js')) {
    console.log('SKIP private Cinnamon API contract: installed Cinnamon sources unavailable');
    process.exit(0);
}

const runtime = fs.readdirSync(runtimeRoot)
    .filter(name => name.endsWith('.js'))
    .map(name => fs.readFileSync(path.join(runtimeRoot, name), 'utf8'))
    .join('\n');
const escape = name => name.replace(/[$]/g, '\\$');
const word = name => new RegExp('\\b' + escape(name) + '\\b');

// method: defined as `name(` / `name: function(`; field: assigned on `this`;
// global: a module-level var the extension reads through imports.
const contract = {
    'dnd.js': {
        method: ['_maybeStartDrag', '_updateDragPosition', 'startDrag', '_dragComplete'],
        field: ['_eventsGrabbed', '_dragInProgress', '_dragActor', '_animationInProgress',
            '_dragOrigParent', '_buttonDown', '_dragStartX', '_dragStartY']
    },
    'panel.js': {
        // enter/leaveOverviewMode are installed by panelBridge when absent (6.6).
        method: ['_updatePanelVisibility', '_queueShowHidePanel', '_setClipRegion',
            'getPanelsInMonitor'],
        field: ['_showHideTimer', '_autohideSettings', '_hidden', '_shouldShow', '_disabled']
    },
    'applet.js': {
        method: ['_onDragEnd', '_onDragCancelled', '_getPanelInfo'],
        field: ['_panelLocation']
    },
    'appletManager.js': {
        global: ['appletsLoaded', 'promises']
    }
};

let passed = 0;
function test(name, callback) {
    callback();
    passed++;
    console.log('PASS ' + name);
}

for (const [file, kinds] of Object.entries(contract)) {
    const source = fs.readFileSync(ui + file, 'utf8');
    test(`${file} still provides every private member the runtime uses`, () => {
        for (const name of kinds.method ?? []) {
            assert.ok(word(name).test(runtime), `${name} is no longer used; drop it from the contract`);
            assert.match(source, new RegExp('^\\s*' + escape(name) + '\\s*(\\(|:\\s*function)', 'm'),
                `${file}: method ${name} was removed or renamed`);
        }
        for (const name of kinds.field ?? []) {
            assert.ok(word(name).test(runtime), `${name} is no longer used; drop it from the contract`);
            assert.match(source, new RegExp('this\\.' + escape(name) + '\\s*=[^=]'),
                `${file}: field ${name} is no longer assigned`);
        }
        for (const name of kinds.global ?? []) {
            assert.ok(word(name).test(runtime), `${name} is no longer used; drop it from the contract`);
            assert.match(source, new RegExp('^var ' + escape(name) + '\\b', 'm'),
                `${file}: module variable ${name} is no longer exported`);
        }
    });
}

test('applet drag callbacks keep the argument-less signature the launcher overrides', () => {
    const source = fs.readFileSync(ui + 'applet.js', 'utf8');
    for (const name of ['_onDragEnd', '_onDragCancelled'])
        assert.match(source, new RegExp('^\\s*' + name + '\\s*\\(\\s*\\)', 'm'), `${name} gained parameters`);
});

test('restacking windows still resyncs the pointer through global.sync_pointer', () => {
    // workspacesView holds global.sync_pointer() back during a drag crossfade
    // because of Layout._windowsRestacked. If Cinnamon stops calling it there,
    // that wrapper has no reason to exist.
    const layout = fs.readFileSync(ui + 'layout.js', 'utf8');
    const body = /^\s*_windowsRestacked\s*(?::\s*function\s*)?\([^)]*\)\s*\{([\s\S]*?)^\s*\}/m.exec(layout);
    assert.ok(body, 'layout.js no longer defines _windowsRestacked');
    assert.match(body[1], /global\.sync_pointer\(\)/, '_windowsRestacked no longer calls global.sync_pointer()');
});

test('PlacesManager keeps the lists, ids and signal the places search uses', () => {
    const source = fs.readFileSync(ui + 'placesManager.js', 'utf8');
    for (const name of ['getBookmarks', 'getMounts'])
        assert.match(source, new RegExp('^\\s*' + name + '\\s*(?::\\s*function\\s*)?\\(\\s*\\)', 'm'), `${name} is gone`);
    assert.match(source, /'bookmark:' \+/, 'bookmark ids no longer hold the URI');
    assert.match(source, /'mount:' \+/, 'mount ids no longer hold the URI');
    assert.match(source, /emit\('places-updated'\)/);
    assert.match(source, /iconFactory/);
});

test('windowUtils.createWindowClone keeps the signature the clone fallback uses', () => {
    const source = fs.readFileSync(misc + 'windowUtils.js', 'utf8');
    assert.match(source, /^function createWindowClone\(metaWindow, width, height, withTransients\b/m);
});

console.log(`Private Cinnamon API contract: PASS (${passed} checks against installed Cinnamon)`);
