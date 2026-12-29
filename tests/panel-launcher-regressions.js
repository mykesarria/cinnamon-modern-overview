#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const A = require('./access');
const fs = require('fs');
const path = require('path');
const { createRuntime } = require('./runtime-harness');

let passed = 0, failed = 0;
const pending = [];
function test(name, callback) {
    const pass = () => { passed++; console.log('PASS ' + name); };
    const fail = error => { failed++; console.error('FAIL ' + name + ': ' + error.stack); };
    try {
        const result = callback();
        if (result?.then) pending.push(result.then(pass, fail));
        else pass();
    } catch (error) { fail(error); }
}

function finish(r) {
    r.modules.extension.disable();
    r.advance(1000);
    while (r.io.length) r.io.shift()();
    assert.equal(r.timers.size, 0);
    assert.equal(r.modalCount, 0);
    assert.deepEqual(r.errors, []);
}

function installPanels(r, ...panels) {
    r.main.panelManager.panels = panels;
    return panels;
}

function zones(panel) {
    return [panel._leftBox, panel._centerBox, panel._rightBox];
}

function integratedDelegates(r, panel) {
    return zones(panel).flatMap(box => box.get_children())
        .map(actor => actor._delegate)
        .filter(delegate => delegate instanceof r.appletModule.Applet && delegate.constructor.name === 'IntegratedAppsLauncher');
}

function onlyLauncher(r, ...panels) {
    const launchers = panels.flatMap(panel => integratedDelegates(r, panel));
    assert.equal(launchers.length, 1);
    return launchers[0];
}

function addNativeApplet(r, panel, zone, order, instanceId) {
    const applet = new r.appletModule.IconApplet(panel.panelPosition, panel.height, instanceId);
    applet.panel = panel;
    applet.locationLabel = zone;
    applet._order = order;
    const box = zone === 'right' ? panel._rightBox : zone === 'center' ? panel._centerBox : panel._leftBox;
    applet._panelLocation = box;
    box.add_actor(applet.actor);
    return applet;
}

function deferAppletStartup(r) {
    const manager = r.imports.ui.appletManager;
    manager.appletsLoaded = false;
    let resolve;
    manager.promises = [new Promise(done => { resolve = done; })];
    const ready = Promise.all(manager.promises)
        .then(() => { manager.promises = []; })
        .then(() => { manager.appletsLoaded = true; });
    return async () => {
        resolve(); await ready;
        await new Promise(setImmediate);
        r.advance(0);
    };
}

test('startup waits for native applets before restoring a saved position or choosing its first position', async () => {
    for (const savedOrder of [3, -1]) {
        const r = createRuntime({extensionSettings:{'show-panel-apps-launcher':true,
            'panel-launcher-panel-id':1,'panel-launcher-zone':'left','panel-launcher-order':savedOrder}});
        const [panel] = installPanels(r, r.makePanel(1));
        const completeStartup = deferAppletStartup(r);
        r.modules.extension.enable(); r.advance(10000);
        assert.equal(integratedDelegates(r, panel).length, 0);
        assert.equal(r.extensionSettingValues['panel-launcher-order'], savedOrder);
        for (let i=0;i<4;i++) addNativeApplet(r, panel, 'left', i, i+1);
        await completeStartup();
        const launcher = onlyLauncher(r, panel);
        const expectedOrder = savedOrder >= 0 ? savedOrder : 4;
        assert.equal(panel._leftBox.get_children().indexOf(launcher.actor), expectedOrder);
        assert.equal(r.extensionSettingValues['panel-launcher-order'], expectedOrder);
        finish(r);
    }
});

test('a position imported during startup wins and a temporary panel fallback preserves it', async () => {
    const r = createRuntime({extensionSettings:{'show-panel-apps-launcher':true,
        'panel-launcher-panel-id':1,'panel-launcher-zone':'left','panel-launcher-order':3}});
    const [panel1] = installPanels(r, r.makePanel(1));
    const completeStartup = deferAppletStartup(r);
    r.modules.extension.enable();
    const settings = r.extensionSettingsInstances.at(-1);
    settings.changeValue('panel-launcher-panel-id', 2);
    settings.changeValue('panel-launcher-zone', 'right');
    settings.changeValue('panel-launcher-order', 1);
    r.cinnamonSettings.emit('changed::enabled-applets'); r.advance(0);
    for (let i=0;i<2;i++) addNativeApplet(r, panel1, 'right', i, i+1);
    await completeStartup();
    const launcher = onlyLauncher(r, panel1);
    assert.equal(launcher.actor.get_parent(), panel1._rightBox);
    assert.equal(r.extensionSettingValues['panel-launcher-panel-id'], 2);
    assert.equal(r.extensionSettingValues['panel-launcher-zone'], 'right');
    assert.equal(r.extensionSettingValues['panel-launcher-order'], 1);
    const panel2 = r.makePanel(2);
    for (let i=0;i<3;i++) addNativeApplet(r, panel2, 'right', i, i+10);
    installPanels(r, panel1, panel2);
    r.cinnamonSettings.emit('changed::panels-enabled'); r.advance(0);
    assert.equal(launcher.actor.get_parent(), panel2._rightBox);
    assert.equal(panel2._rightBox.get_children().indexOf(launcher.actor), 1);
    assert.equal(r.extensionSettingValues['panel-launcher-order'], 1);
    finish(r);
});

test('disabling and re-enabling during startup ignores the old settings waiter', async () => {
    const r = createRuntime({extensionSettings:{'show-panel-apps-launcher':true,
        'panel-launcher-panel-id':1,'panel-launcher-zone':'left','panel-launcher-order':2}});
    const [panel] = installPanels(r, r.makePanel(1));
    const completeStartup = deferAppletStartup(r);
    r.modules.extension.enable();
    const oldSettings = r.extensionSettingsInstances.at(-1);
    let oldReconciles = 0;
    oldSettings.bindObject._scheduleReconcile = () => { oldReconciles++; };
    r.modules.extension.disable(); r.modules.extension.enable();
    assert.equal(oldSettings.finalized, true);
    assert.equal(oldSettings._handlers.size, 0);
    for (let i=0;i<3;i++) addNativeApplet(r, panel, 'left', i, i+1);
    await completeStartup();
    assert.equal(oldReconciles, 0);
    const launcher = onlyLauncher(r, panel);
    assert.equal(panel._leftBox.get_children().indexOf(launcher.actor), 2);
    assert.equal(r.extensionSettingValues['panel-launcher-order'], 2);
    finish(r);
});

test('an empty startup promise list with a false readiness flag does not poll or rewrite preferences', async () => {
    const r = createRuntime({extensionSettings:{'show-panel-apps-launcher':true,
        'panel-launcher-panel-id':1,'panel-launcher-zone':'left','panel-launcher-order':3}});
    const [panel] = installPanels(r, r.makePanel(1));
    r.imports.ui.appletManager.appletsLoaded = false;
    r.modules.extension.enable(); await new Promise(setImmediate); r.advance(10000);
    assert.equal(integratedDelegates(r, panel).length, 0);
    assert.equal(r.extensionSettingValues['panel-launcher-order'], 3);
    assert.equal(r.timers.size, 0);
    finish(r);
    await new Promise(setImmediate); r.advance(0);
    assert.equal(r.timers.size, 0);
});

test('panel launcher preference defaults off and adds no panel actor or second Spice definition', () => {
    const r = createRuntime();
    const [panel] = installPanels(r, r.makePanel(1));
    const before = r.cinnamonSettings.get_strv('enabled-applets');
    r.modules.extension.enable();
    assert.equal(integratedDelegates(r, panel).length, 0);
    assert.deepEqual(r.cinnamonSettings.get_strv('enabled-applets'), before);
    assert.equal(r.cinnamonSettings.get_int('next-applet-id'), 10);
    finish(r);
});

test('enabling creates one native IconApplet actor on panel1 left without touching enabled-applets', () => {
    const r = createRuntime();
    const [panel] = installPanels(r, r.makePanel(1));
    const before = r.cinnamonSettings.get_strv('enabled-applets');
    r.modules.extension.enable();
    const settings = r.extensionSettingsInstances.at(-1);
    settings.changeValue('show-panel-apps-launcher', true);
    const launcher = onlyLauncher(r, panel);
    assert.ok(launcher instanceof r.appletModule.IconApplet);
    assert.equal(launcher.actor.get_parent(), panel._leftBox);
    assert.equal(launcher._applet_icon.icon_name, 'view-app-grid-symbolic');
    assert.equal(r.extensionSettingValues['panel-launcher-panel-id'], 1);
    assert.equal(r.extensionSettingValues['panel-launcher-zone'], 'left');
    assert.equal(r.extensionSettingValues['panel-launcher-order'], 0);
    assert.deepEqual(r.cinnamonSettings.get_strv('enabled-applets'), before);
    assert.equal(r.cinnamonSettings.get_int('next-applet-id'), 10);
    settings.changeValue('show-panel-apps-launcher', true);
    assert.equal(integratedDelegates(r, panel).length, 1);
    finish(r);
});

test('Cinnamon panel edit mode directly controls the integrated launcher draggable', () => {
    const r = createRuntime({ extensionSettings: { 'show-panel-apps-launcher': true } });
    const [panel] = installPanels(r, r.makePanel(1));
    r.modules.extension.enable();
    const launcher = onlyLauncher(r, panel);
    assert.equal(launcher._draggable.inhibit, true);
    r.cinnamonSettings.set_boolean('panel-edit-mode', true);
    assert.equal(launcher._draggable.inhibit, false);
    r.cinnamonSettings.set_boolean('panel-edit-mode', false);
    assert.equal(launcher._draggable.inhibit, true);
    finish(r);
});

test('native drag-end metadata moves the integrated launcher across panel zones and persists it', () => {
    const r = createRuntime({ extensionSettings: { 'show-panel-apps-launcher': true } });
    const [panel1, panel2] = installPanels(r, r.makePanel(1), r.makePanel(2));
    r.modules.extension.enable();
    const launcher = onlyLauncher(r, panel1, panel2);
    launcher._newPanelId = 2;
    launcher._newPanelLocation = panel2._rightBox;
    launcher._zoneString = 'right';
    launcher._newOrder = 0;
    launcher._draggable.emit('drag-end', 1234, true);
    r.advance(0);
    assert.equal(launcher.actor.get_parent(), panel2._rightBox);
    assert.equal(launcher.panel, panel2);
    assert.equal(launcher.locationLabel, 'right');
    assert.equal(r.extensionSettingValues['panel-launcher-panel-id'], 2);
    assert.equal(r.extensionSettingValues['panel-launcher-zone'], 'right');
    assert.equal(r.extensionSettingValues['panel-launcher-order'], 0);
    assert.equal(launcher._newPanelId, null);
    finish(r);
});

test('settings that cannot be written neither stop the extension nor lose the position of the shortcut', () => {
    const r = createRuntime({ extensionSettings: { 'show-panel-apps-launcher': true } });
    const [panel] = installPanels(r, r.makePanel(1));
    // Cinnamon 6.6 keeps the value in memory and then throws when the file cannot be saved.
    const settings = r.imports.ui.settings.ExtensionSettings.prototype;
    settings.setValue = (key, value) => {
        r.extensionSettingValues[key] = value;
        throw new Error('Gio.IOErrorEnum: Permission denied');
    };
    r.modules.extension.enable();
    const launcher = onlyLauncher(r, panel);
    assert.equal(launcher.actor.get_parent(), panel._leftBox);
    launcher._newPanelId = 1;
    launcher._zoneString = 'right';
    launcher._newOrder = 0;
    launcher._draggable.emit('drag-end', 1234, true);
    r.advance(0);
    assert.equal(launcher.actor.get_parent(), panel._rightBox, 'the drop stays where it was made');
    assert.equal(launcher._newPanelId, null);
    assert.equal(r.errors.length, 1, 'said once: ' + r.errors.join('\n'));
    assert.match(r.errors.pop(), /position of the panel shortcut/);
    finish(r);
});

test('disabling removes only the integrated actor and re-enabling restores the Cinnamon-chosen location', () => {
    const enabled = ['panel1:left:0:menu@cinnamon.org:0', 'panel2:right:2:calendar@cinnamon.org:2'];
    const r = createRuntime({ extensionSettings: { 'show-panel-apps-launcher': true }, enabledApplets: enabled });
    const [panel1, panel2] = installPanels(r, r.makePanel(1), r.makePanel(2));
    r.modules.extension.enable();
    let launcher = onlyLauncher(r, panel1, panel2);
    launcher._newPanelId = 2; launcher._newPanelLocation = panel2._rightBox; launcher._zoneString = 'right'; launcher._newOrder = 0;
    launcher._draggable.emit('drag-end', 10, true);
    r.advance(0);
    const settings = r.extensionSettingsInstances.at(-1);
    settings.changeValue('show-panel-apps-launcher', false);
    assert.equal(integratedDelegates(r, panel1).length + integratedDelegates(r, panel2).length, 0);
    assert.deepEqual(r.cinnamonSettings.get_strv('enabled-applets'), enabled);
    settings.changeValue('show-panel-apps-launcher', true);
    launcher = onlyLauncher(r, panel1, panel2);
    assert.equal(launcher.actor.get_parent(), panel2._rightBox);
    assert.deepEqual(r.cinnamonSettings.get_strv('enabled-applets'), enabled);
    finish(r);
});

test('moving another Cinnamon applet around the launcher updates its saved ordinal without snapping it back', () => {
    const r = createRuntime();
    const [panel] = installPanels(r, r.makePanel(1));
    const native = addNativeApplet(r, panel, 'left', 0, 31);
    r.modules.extension.enable();
    const settings = r.extensionSettingsInstances.at(-1);
    settings.changeValue('show-panel-apps-launcher', true);
    const launcher = onlyLauncher(r, panel);
    assert.equal(r.extensionSettingValues['panel-launcher-order'], 1);
    panel._leftBox.set_child_below_sibling(launcher.actor, native.actor);
    r.cinnamonSettings.set_strv('enabled-applets', r.cinnamonSettings.get_strv('enabled-applets'));
    r.advance(0);
    assert.equal(panel._leftBox.get_children()[0], launcher.actor);
    assert.equal(r.extensionSettingValues['panel-launcher-order'], 0);
    finish(r);
});

test("Cinnamon's own applet list is never written, not even an entry with a similar name", () => {
    const enabled = ['panel1:left:0:menu@cinnamon.org:0', 'panel1:right:7:modern-overview-apps@lhosty:10'];
    const r = createRuntime({ extensionSettings: { 'show-panel-apps-launcher': true }, enabledApplets: enabled });
    const [panel1, panel2] = installPanels(r, r.makePanel(1), r.makePanel(2));
    const writes = [];
    for (const name of ['set_strv', 'set_int', 'set_boolean', 'set_string']) {
        const native = r.cinnamonSettings[name];
        if (native) r.cinnamonSettings[name] = function(key, ...rest) { writes.push(key); return native.call(this, key, ...rest); };
    }
    r.modules.extension.enable();
    const settings = r.extensionSettingsInstances.at(-1);
    settings.changeValue('panel-launcher-panel-id', 2);
    settings.changeValue('panel-launcher-zone', 'right');
    r.advance(0);
    assert.equal(onlyLauncher(r, panel1, panel2).actor.get_parent(), panel2._rightBox);
    settings.changeValue('show-panel-apps-launcher', false);
    finish(r);
    assert.deepEqual(writes, []);
    assert.deepEqual(r.cinnamonSettings.get_strv('enabled-applets'), enabled);
});

test('initial insertion falls back to the first live panel when panel1 does not exist', () => {
    const r = createRuntime({ extensionSettings: { 'show-panel-apps-launcher': true }, enabledApplets: [] });
    const [panel] = installPanels(r, r.makePanel(3));
    r.modules.extension.enable();
    const launcher = onlyLauncher(r, panel);
    assert.equal(launcher.actor.get_parent(), panel._leftBox);
    assert.equal(r.extensionSettingValues['panel-launcher-panel-id'], 3);
    finish(r);
});

test('temporary panel loss uses a live fallback but returns to the stored Cinnamon panel when it comes back', () => {
    const r = createRuntime({ extensionSettings: {
        'show-panel-apps-launcher': true,
        'panel-launcher-panel-id': 2,
        'panel-launcher-zone': 'right',
        'panel-launcher-order': 0
    }});
    const panel1 = r.makePanel(1), panel2 = r.makePanel(2);
    installPanels(r, panel1, panel2);
    r.modules.extension.enable();
    let launcher = onlyLauncher(r, panel1, panel2);
    assert.equal(launcher.actor.get_parent(), panel2._rightBox);
    r.main.panelManager.panels = [panel1];
    r.cinnamonSettings.set_strv('panels-enabled', ['1:0:bottom']);
    r.advance(0);
    launcher = onlyLauncher(r, panel1);
    assert.equal(launcher.actor.get_parent(), panel1._rightBox);
    assert.equal(r.extensionSettingValues['panel-launcher-panel-id'], 2);
    r.main.panelManager.panels = [panel1, panel2];
    r.cinnamonSettings.set_strv('panels-enabled', ['1:0:bottom', '2:0:bottom']);
    r.advance(0);
    launcher = onlyLauncher(r, panel1, panel2);
    assert.equal(launcher.actor.get_parent(), panel2._rightBox);
    assert.equal(r.extensionSettingValues['panel-launcher-panel-id'], 2);
    finish(r);
});

test('destroying the panel-owned actor releases native support state and recreates one clean launcher', () => {
    const r = createRuntime({ extensionSettings: { 'show-panel-apps-launcher': true } });
    const [panel] = installPanels(r, r.makePanel(1));
    r.modules.extension.enable();
    const first = onlyLauncher(r, panel);
    first.actor.destroy();
    r.advance(0);
    const second = onlyLauncher(r, panel);
    assert.notEqual(second, first);
    assert.equal(first._owner, null);
    assert.equal(first._applet_tooltip.destroyed, true);
    finish(r);
});

test('panel launcher follows native panel icon sizing until custom appearance is enabled', () => {
    const r = createRuntime({ extensionSettings: { 'show-panel-apps-launcher': true } });
    const [panel] = installPanels(r, r.makePanel(1));
    r.modules.extension.enable();
    const launcher = onlyLauncher(r, panel);
    assert.equal(launcher._applet_icon.icon_name, 'view-app-grid-symbolic');
    assert.equal(launcher._applet_icon.icon_size, 22);
    assert.equal(launcher._applet_icon.style_class, 'system-status-icon');
    finish(r);
});

test('custom launcher icon and size update live with Cinnamon-menu semantics and panel-height clamping', () => {
    const r = createRuntime({
        availableIcons: ['cinnamon-symbolic', 'folder'],
        extensionSettings: {
            'show-panel-apps-launcher': true,
            'panel-launcher-custom-icon': true,
            'panel-launcher-icon': 'cinnamon-symbolic',
            'panel-launcher-icon-size': 31
        }
    });
    const [panel] = installPanels(r, r.makePanel(1));
    Object.defineProperty(panel, 'height', {
        get() { throw new Error('Cinnamon 6.8 deprecated panel.height'); }
    });
    r.modules.extension.enable();
    const settings = r.extensionSettingsInstances.at(-1);
    const launcher = onlyLauncher(r, panel);
    assert.equal(launcher._applet_icon.icon_name, 'cinnamon-symbolic');
    assert.equal(launcher._applet_icon.get_icon_type(), 0);
    assert.equal(launcher._applet_icon.icon_size, 31);
    assert.equal(launcher._applet_icon.style_class, 'system-status-icon');

    settings.changeValue('panel-launcher-icon', 'folder');
    assert.equal(launcher._applet_icon.icon_name, 'folder');
    assert.equal(launcher._applet_icon.get_icon_type(), 1);
    assert.equal(launcher._applet_icon.icon_size, 31);
    assert.equal(launcher._applet_icon.style_class, 'applet-icon');

    settings.changeValue('panel-launcher-icon-size', 80);
    assert.equal(launcher._applet_icon.icon_size, 40);
    panel.heightForZones = 28;
    panel.emit('size-changed');
    assert.equal(launcher._applet_icon.icon_size, 28);

    settings.changeValue('panel-launcher-custom-icon', false);
    assert.equal(launcher._applet_icon.icon_name, 'view-app-grid-symbolic');
    assert.equal(launcher._applet_icon.get_icon_type(), 0);
    assert.equal(launcher._applet_icon.icon_size, 22);
    finish(r);
});

test('icon chooser accepts existing files and falls back safely from invalid theme icons', () => {
    const customPath = '/tmp/custom-grid.svg';
    const r = createRuntime({
        existingFiles: [customPath],
        extensionSettings: {
            'show-panel-apps-launcher': true,
            'panel-launcher-custom-icon': true,
            'panel-launcher-icon': customPath,
            'panel-launcher-icon-size': 24
        }
    });
    const [panel] = installPanels(r, r.makePanel(1));
    delete panel.heightForZones;
    r.modules.extension.enable();
    const settings = r.extensionSettingsInstances.at(-1);
    const launcher = onlyLauncher(r, panel);
    assert.equal(launcher._applet_icon.icon_path, customPath);
    assert.equal(launcher._applet_icon.get_icon_type(), 1);
    assert.equal(launcher._applet_icon.icon_size, 24);
    settings.changeValue('panel-launcher-icon-size', 80);
    assert.equal(launcher._applet_icon.icon_size, 40);
    settings.changeValue('panel-launcher-icon', 'definitely-not-installed');
    assert.equal(launcher._applet_icon.icon_name, 'view-app-grid-symbolic');
    assert.equal(launcher._applet_icon.get_icon_type(), 0);
    finish(r);
});

test('panel shortcut tooltip and right-click action use the extension gettext domain', () => {
    const r = createRuntime({
        translations: { 'Applications': 'Aplicativos', 'Configure...': 'Configurar...' },
        coreTranslations: { 'Applications': 'GLOBAL-APPS', 'Configure...': 'GLOBAL-CONFIG' },
        extensionSettings: { 'show-panel-apps-launcher': true }
    });
    const [panel] = installPanels(r, r.makePanel(1));
    r.modules.extension.enable();
    const launcher = onlyLauncher(r, panel);
    launcher.finalizeContextMenu();
    launcher.finalizeContextMenu();
    assert.equal(launcher._applet_tooltip.text, 'Aplicativos');
    assert.equal(launcher._applet_context_menu.items.length, 1);
    const item = launcher._applet_context_menu.items[0];
    assert.equal(item.label.text, 'Configurar...');
    assert.notEqual(item.label.text, 'GLOBAL-CONFIG');
    item.emit('activate');
    assert.deepEqual(r.spawnCalls, [['xlet-settings', 'extension', 'modern-overview@mykesarria']]);
    finish(r);
});

test('panel launcher opens Apps directly, switches Workspaces to Apps and closes repeated Apps', () => {
    for (const startOpen of [false, true]) {
        const r = createRuntime();
        const [panel] = installPanels(r, r.makePanel(1));
        r.modules.extension.enable();
        const settings = r.extensionSettingsInstances.at(-1);
        settings.changeValue('show-panel-apps-launcher', true);
        const launcher = onlyLauncher(r, panel);
        if (startOpen) { r.main.overview.toggle(); r.advance(600); }
        launcher.on_applet_clicked();
        r.advance(600);
        const overview = A.overview(r);
        assert.equal(overview._shown, true);
        assert.equal(overview._viewMode, 'apps');
        assert.equal(overview._activationController._sequence, null);
        launcher.on_applet_clicked();
        r.advance(700);
        assert.equal(overview._shown, false);
        assert.equal(overview._activationController._sequence, null);
        finish(r);
    }
});

test('runtime is a single Extension Spice and never packages or copies a companion applet', () => {
    const root = process.env.CMO_RUNTIME_ROOT || path.resolve(__dirname, '..', 'dist', 'modern-overview@mykesarria');
    assert.equal(fs.existsSync(path.join(root, 'panel-applet')), false);
    const install = fs.readFileSync(path.join(root, 'install.sh'), 'utf8');
    assert.doesNotMatch(install, /cp\s+-a\s+[^\n]*panel-applet/);
    const source = fs.readFileSync(path.join(root, 'panelLauncher.js'), 'utf8');
    assert.match(source, /extends Applet\.IconApplet/);
    assert.doesNotMatch(source, /next-applet-id/);
    const schema = JSON.parse(fs.readFileSync(path.join(root, 'settings-schema.json'), 'utf8'));
    assert.equal(schema['panel-launcher-custom-icon'].widget, 'ScrollableSwitch');
    assert.equal(schema['panel-launcher-icon'].widget, 'ValidatedIconChooser');
    assert.equal(schema['panel-launcher-icon-size'].type, 'custom');
    assert.equal(schema['panel-launcher-icon-size'].widget, 'InclusiveSpinButton');
    assert.ok(fs.existsSync(path.join(root, schema['panel-launcher-icon-size'].file)));
    assert.equal(schema['panel-launcher-icon-size'].min, 16);
    assert.equal(schema['panel-launcher-icon-size'].max, 96);
});

test('debug logging defaults off, updates immediately and releases its settings listener', () => {
    const { openWindows } = require('./fluidity-fixture');
    const r = openWindows(1), logs = [];
    r.shell.log = message => logs.push(message);
    const settings = r.extensionSettingsInstances.at(-1);
    const clone = r.overview.workspacesView.getActiveWorkspace()._monitors[0]._windows[0];
    const drag = () => { clone._onDragBegin(clone._draggable, 1); clone._onDragEnd(clone._draggable, 2, false); };
    assert.equal(settings.getValue('debug-logging'), false);
    assert.equal(A.symbol(r, 'isDebugEnabled')(), false);
    drag(); assert.deepEqual(logs, []);
    settings.changeValue('debug-logging', true);
    assert.equal(A.symbol(r, 'isDebugEnabled')(), true);
    drag();
    assert.ok(logs.some(line => line.includes('[CMO][DND] begin')));
    assert.ok(logs.some(line => line.includes('[CMO][DND] end')));
    logs.length = 0;
    settings.changeValue('debug-logging', false);
    drag(); A.symbol(r, 'debugLog')('should not be written');
    assert.deepEqual(logs, []);
    finish(r);
    assert.equal(settings._handlers.size, 0);
    assert.equal(A.symbol(r, 'isDebugEnabled')(), false);
});

test('persisted debug preference controls lifecycle and action traces independently of panel launcher', () => {
    const r = createRuntime({ extensionSettings: { 'debug-logging': true } });
    const logs = []; r.shell.log = message => logs.push(message);
    r.modules.extension.enable(); r.main.overview.toggle(); r.advance(600);
    assert.ok(logs.some(line => line.includes('[CMO][Extension] enabled')));
    assert.ok(logs.some(line => line.includes('[CMO][Activation]')));
    assert.ok(logs.some(line => line.includes('[CMO][Overview] toggle')));
    finish(r);
    assert.ok(logs.some(line => line.includes('[CMO][Extension] disabled')));
    assert.equal(A.symbol(r, 'isDebugEnabled')(), false);
    const count = logs.length;
    A.symbol(r, 'debugLog')('disabled');
    assert.equal(logs.length, count);
});

test('debug off preserves application launch errors', () => {
    const r = createRuntime();
    const errors = [], logs = [];
    r.shell.logError = (message, error) => errors.push({message, error});
    r.shell.log = message => logs.push(message);
    r.modules.extension.enable();
    assert.equal(A.symbol(r, 'isDebugEnabled')(), false);
    assert.equal(A.symbol(r, 'activateApp')({ activate() { throw Error('launch failure probe'); } }), false);
    assert.equal(errors.length, 1);
    assert.equal(errors[0].message, 'AppGrid activate app failed');
    assert.match(String(errors[0].error), /launch failure probe/);
    assert.match(errors[0].error.stack, /launch failure probe/);
    assert.deepEqual(logs, []);
    finish(r);
});

Promise.all(pending).then(() => {
    if (failed) process.exitCode = 1;
    else console.log(`Panel launcher regressions: PASS (${passed} scenarios; simulated Cinnamon runtime)`);
});
