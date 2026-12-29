#!/usr/bin/env node
'use strict';

// Run Cinnamon's settings implementation with in-memory storage and isolated actors.
const assert = require('assert/strict');
const A = require('./access');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {createRuntime, Emitter} = require('./runtime-harness');
const {configureWindows} = require('./fluidity-fixture');
const nativePath = '/usr/share/cinnamon/js/ui/settings.js';
if (!fs.existsSync(nativePath)) {
    console.log('SKIP native settings regressions: installed Cinnamon sources unavailable');
    process.exit(0);
}
const nativeSource = fs.readFileSync(nativePath, 'utf8');
const root = process.env.CMO_RUNTIME_ROOT || path.resolve(__dirname, '..', 'dist/modern-overview@mykesarria');
const schema = JSON.parse(fs.readFileSync(path.join(root, 'settings-schema.json'), 'utf8'));
const clone = value => JSON.parse(JSON.stringify(value));
const uuid = 'modern-overview@mykesarria';
let passed = 0;
function test(name, callback) {
    callback();
    passed++;
    console.log('PASS ' + name);
}

function fixture(options = {}, persisted) {
    const r = createRuntime({...options, root});
    const errors = [];
    const main = {};
    const native = vm.createContext({
        global: {log() {}, logWarning: message => errors.push(message), logError: message => errors.push(message)},
        imports: {
            gi: {Gio: {}, GLib: {}, Cinnamon: {}}, lang: {},
            ui: {main, extension: {}},
            signals: {addSignalMethods(proto) {
                proto.connect = function(...args) {
                    this._handlers ||= new Map();
                    this._nextHandler ||= 1;
                    return Emitter.prototype.connect.apply(this, args);
                };
                proto.disconnect = Emitter.prototype.disconnect;
                proto.emit = function(...args) {
                    if (this._handlers) return Emitter.prototype.emit.apply(this, args);
                };
                proto.disconnectAll = function() { this._handlers?.clear(); };
            }}
        }
    });
    vm.runInContext(nativeSource, native, {filename: nativePath});
    main.settingsManager = new native.SettingsManager();
    let file = persisted === undefined ? Object.fromEntries(Object.entries(schema).map(([key, item]) =>
        [key, 'default' in item ? {...item, value: key in r.extensionSettingValues
            ? r.extensionSettingValues[key] : item.default} : clone(item)]))
        : clone(persisted);
    let writes = 0;
    class MemorySettings extends native.ExtensionSettings {
        constructor(...args) {
            super(...args);
            r.extensionSettingsInstances.push(this);
        }
        _ensureSettingsFiles() {
            if (file === null) this._doInstall(clone(schema));
            else {
                this.settingsData = clone(file);
                this._doUpgrade(clone(schema));
            }
            this._saveToFile();
            return true;
        }
        _loadFromFile() { return clone(file); }
        _saveToFile() {
            file = clone(this.settingsData);
            for (const [key, item] of Object.entries(file))
                if (item && 'value' in item) r.extensionSettingValues[key] = item.value;
            writes++;
        }
        externalUpdate(values) {
            for (const [key, value] of Object.entries(values)) file[key].value = clone(value);
            this.remoteUpdate('', '');
        }
        finalize() { super.finalize(); this.finalized = true; }
    }
    r.imports.ui.settings.ExtensionSettings = MemorySettings;
    return Object.assign(r, {nativeSettings: native, nativeErrors: errors, settingsManager: main.settingsManager,
        stored: () => clone(file), writes: () => writes});
}

function finish(r) {
    r.modules.extension.disable();
    r.advance(2000);
    while (r.io.length) r.io.shift()();
    assert.equal(r.modalCount, 0);
    assert.equal(r.timers.size, 0);
    assert.deepEqual(r.errors, []);
    assert.deepEqual(r.nativeErrors, []);
    assert.ok(r.extensionSettingsInstances.every(settings => settings.finalized));
    assert.ok(Object.values(r.settingsManager.uuids[uuid] || {}).every(settings => settings === null));
}

function launcher(r, ...panels) {
    const found = panels.flatMap(panel => [panel._leftBox, panel._centerBox, panel._rightBox])
        .flatMap(box => box.get_children()).map(actor => actor._delegate)
        .filter(item => item?.constructor.name === 'IntegratedAppsLauncher');
    assert.equal(found.length, 1);
    return found[0];
}

test('mock and native setValue save silently; external changes emit old/new values once', () => {
    for (const useNative of [false, true]) {
        const r = useNative ? fixture() : createRuntime({root});
        const settings = new r.imports.ui.settings.ExtensionSettings({}, uuid);
        const events = [];
        settings.connect('changed::overview-opening-time', (...args) => events.push(args.slice(1)));
        settings.connect('settings-changed', () => events.push('all'));
        settings.setValue('overview-opening-time', 300);
        assert.equal(settings.getValue('overview-opening-time'), 300);
        assert.deepEqual(events, []);
        if (useNative) settings.externalUpdate({'overview-opening-time': 400});
        else settings.changeValue('overview-opening-time', 400);
        assert.deepEqual(events, [['overview-opening-time', 300, 400], 'all']);
        if (useNative) settings.externalUpdate({'overview-opening-time': 400});
        else settings.changeValue('overview-opening-time', 400);
        assert.equal(events.length, 2);
        settings.finalize();
        if (useNative) finish(r);
    }
});

test('native install supplies every declared schema default without real file access', () => {
    const r = fixture({}, null);
    const settings = new r.imports.ui.settings.ExtensionSettings({}, uuid);
    assert.equal(settings.isReady, true);
    for (const [key, item] of Object.entries(schema))
        if ('default' in item) assert.deepEqual(settings.getValue(key), item.default, key);
    assert.equal(r.writes(), 1);
    settings.finalize();
    finish(r);
});

test('native import callbacks see the complete snapshot and emit settings-changed once', () => {
    const r = fixture();
    const settings = new r.imports.ui.settings.ExtensionSettings({}, uuid);
    const values = {'overview-opening-time': 500, 'overview-closing-time': 300, 'overview-privacy': true};
    const changed = [];
    let notifications = 0;
    for (const key of Object.keys(values)) settings.connect('changed::' + key, () => {
        changed.push(key);
        for (const [name, expected] of Object.entries(values)) assert.equal(settings.getValue(name), expected);
    });
    settings.connect('settings-changed', () => { notifications++; });
    const writes = r.writes();
    settings.externalUpdate(values);
    assert.deepEqual(changed.sort(), Object.keys(values).sort());
    assert.equal(notifications, 1);
    assert.equal(r.writes(), writes, 'remoteUpdate must not save the imported file again');
    settings.finalize();
    finish(r);
});

test('native upgrade preserves existing preferences and panel position while supplying missing defaults', () => {
    const saved = {'show-panel-apps-launcher': true, 'overview-opening-time': 400,
        'overview-privacy': true, 'panel-launcher-panel-id': 2, 'panel-launcher-zone': 'right',
        'panel-launcher-order': 7};
    const old = Object.fromEntries(Object.entries(saved).map(([key, value]) => [key, {value}]));
    old.obsolete = {value: 'removed'};
    const r = fixture({}, old);
    const settings = new r.imports.ui.settings.ExtensionSettings({}, uuid);
    for (const [key, value] of Object.entries(saved)) assert.equal(settings.getValue(key), value, key);
    for (const [key, item] of Object.entries(schema))
        if ('default' in item && !(key in saved)) assert.deepEqual(settings.getValue(key), item.default, key);
    assert.equal('obsolete' in r.stored(), false);
    settings.finalize();
    finish(r);
});

test('native upgrades retain both inclusive endpoints for every custom numeric preference', () => {
    const numeric = Object.entries(schema).filter(([, item]) => item.widget === 'InclusiveSpinButton');
    assert.ok(numeric.length >= 7);
    for (const [key, item] of numeric) {
        assert.equal(item.type, 'custom', key + ': native spinbutton upgrades reject inclusive endpoints');
        for (const value of [item.min, item.default, item.max]) {
            const r = fixture({}, {[key]: {value}});
            const settings = new r.imports.ui.settings.ExtensionSettings({}, uuid);
            assert.equal(settings.getValue(key), value, key);
            assert.equal(r.stored()[key].value, value, key);
            settings.finalize();
            finish(r);
        }
    }
});

test('external invalid numeric preferences are clamped or defaulted without rewriting stored choices', () => {
    const r = fixture();
    r.modules.extension.enable();
    const settings = r.extensionSettingsInstances.at(-1);
    settings.externalUpdate({'overview-opening-time': '555', 'overview-closing-time': null,
        'overview-empty-opening-time': -10, 'overview-empty-closing-time': 999,
        'overview-opening-delay': [], 'overview-blur-level': 999});
    const preferences = A.symbol(r, 'preferences');
    assert.equal(preferences.openingTime, 260);
    assert.equal(preferences.closingTime, 240);
    assert.equal(preferences.emptyOpeningTime, 100);
    assert.equal(preferences.emptyClosingTime, 600);
    assert.equal(preferences.openingDelay, 0);
    assert.equal(preferences.blurLevel, 10);
    assert.equal(r.stored()['overview-opening-time'].value, '555');
    assert.equal(r.stored()['overview-blur-level'].value, 999);
    finish(r);
});

test('native batched position import wins over a previously queued ordinal capture', () => {
    const r = fixture({extensionSettings: {'show-panel-apps-launcher': true}});
    const p1 = r.makePanel(1), p2 = r.makePanel(2);
    r.main.panelManager.panels = [p1, p2];
    r.modules.extension.enable();
    const actor = launcher(r, p1, p2).actor;
    r.cinnamonSettings.emit('changed::enabled-applets');
    r.extensionSettingsInstances.at(-1).externalUpdate({'panel-launcher-panel-id': 2,
        'panel-launcher-zone': 'right', 'panel-launcher-order': 0});
    r.advance(0);
    assert.ok(actor.get_parent() === p2._rightBox);
    assert.equal(r.stored()['panel-launcher-panel-id'].value, 2);
    assert.equal(r.stored()['panel-launcher-zone'].value, 'right');
    finish(r);
});

test('native panel settings survive fallback, visibility toggles and extension re-enable', () => {
    const r = fixture({extensionSettings: {'show-panel-apps-launcher': true,
        'panel-launcher-panel-id': 2, 'panel-launcher-zone': 'right', 'panel-launcher-order': 0}});
    const p1 = r.makePanel(1), p2 = r.makePanel(2);
    r.main.panelManager.panels = [p1, p2];
    r.modules.extension.enable();
    const actor = launcher(r, p1, p2).actor;
    r.main.panelManager.panels = [p1];
    r.cinnamonSettings.emit('changed::panels-enabled');
    r.advance(0);
    assert.ok(actor.get_parent() === p1._rightBox);
    assert.equal(r.stored()['panel-launcher-panel-id'].value, 2);
    r.main.panelManager.panels = [p1, p2];
    r.cinnamonSettings.emit('changed::panels-enabled');
    r.advance(0);
    assert.ok(actor.get_parent() === p2._rightBox);
    const settings = r.extensionSettingsInstances.at(-1);
    settings.externalUpdate({'show-panel-apps-launcher': false});
    assert.equal(actor.destroyed, true);
    settings.externalUpdate({'show-panel-apps-launcher': true});
    assert.ok(launcher(r, p1, p2).actor.get_parent() === p2._rightBox);
    finish(r);
    r.modules.extension.enable();
    assert.ok(launcher(r, p1, p2).actor.get_parent() === p2._rightBox);
    assert.equal(r.stored()['panel-launcher-zone'].value, 'right');
    finish(r);
});

for (const [name, values] of [
    ['animations', {'overview-animations': false}],
    ['timing', {'overview-opening-time': 600, 'overview-closing-time': 100}],
    ['privacy', {'overview-privacy': true, 'overview-blur-level': 10}]
]) test('native ' + name + ' callbacks during opening and closing settle without residual input or timers', () => {
    const r = fixture();
    configureWindows(r, 2);
    r.modules.extension.enable();
    const settings = r.extensionSettingsInstances.at(-1);
    r.main.overview.show();
    r.advance(70);
    settings.externalUpdate(values);
    const clones = A.overview(r).workspacesView._workspaces
        .flatMap(workspace => workspace._monitors).flatMap(monitor => monitor._windows);
    if (name === 'privacy') assert.ok(clones.length > 0 && clones.every(item => item._privacyEffects.length === 2));
    if (name === 'timing') assert.equal(A.symbol(r, 'preferences').openingTime, 600);
    if (name === 'animations') assert.equal(A.symbol(r, 'preferences').animations, false);
    r.advance(1200);
    assert.equal(r.main.overview.animationInProgress, false);
    r.main.overview.hide();
    r.advance(40);
    settings.externalUpdate({'overview-animations': true, 'overview-closing-time': 600,
        'overview-privacy': false});
    r.advance(1200);
    assert.equal(r.main.overview.visible, false);
    finish(r);
});

for (const failure of ['schema-not-ready', 'sync-overview', 'watcher'])
    test('failed native settings setup cleans up and permits retry: ' + failure, () => {
        const r = fixture({extensionSettings: {'show-panel-apps-launcher': true}});
        const panel = r.makePanel(1);
        r.main.panelManager.panels = [panel];
        const controller = new (A.symbol(r, 'PanelLauncherController'))();
        let restore;
        if (failure === 'schema-not-ready') {
            const Original = r.imports.ui.settings.ExtensionSettings;
            r.imports.ui.settings.ExtensionSettings = class extends Original {
                constructor(...args) { super(...args); this.isReady = false; }
            };
            restore = () => { r.imports.ui.settings.ExtensionSettings = Original; };
        } else if (failure === 'sync-overview') {
            const original = A.symbol(r, 'syncPrivacy');
            A.owner(r, 'syncPrivacy').syncPrivacy = () => { throw new Error('injected settings sync failure'); };
            restore = () => { A.owner(r, 'syncPrivacy').syncPrivacy = original; };
        } else {
            const original = r.cinnamonSettings.connect;
            r.cinnamonSettings.connect = () => { throw new Error('injected watcher failure'); };
            restore = () => { r.cinnamonSettings.connect = original; };
        }
        assert.throws(() => controller.enable());
        controller.disable();
        restore();
        assert.ok(r.extensionSettingsInstances.every(settings => settings.finalized));
        assert.equal(panel._leftBox.children.length, 0);
        controller.enable();
        launcher(r, panel);
        controller.disable();
        assert.equal(panel._leftBox.children.length, 0);
        finish(r);
    });

console.log('Native settings regressions: PASS (' + passed + ' cases; in-memory storage and shell stubs)');
