#!/usr/bin/env node
'use strict';
const assert = require('assert/strict');
const {createRuntime} = require('./runtime-harness');
const r = createRuntime({availableIcons: ['folder', 'true', '1', '[object Object]'],
    extensionSettings: {'show-panel-apps-launcher': true, 'panel-launcher-custom-icon': true}});
const panel = r.makePanel(1);
panel.heightForZones = 200;
r.main.panelManager.panels = [panel];
r.modules.extension.enable();
const settings = r.extensionSettingsInstances.at(-1);
const launcher = panel._leftBox.get_children().map(actor => actor._delegate)
    .find(item => item?.constructor.name === 'IntegratedAppsLauncher');
assert.ok(launcher);
try {
    for (const value of [null, true, false, 1, [], {}, '', '   ']) {
        settings.changeValue('panel-launcher-icon', value);
        assert.equal(launcher._applet_icon.icon_name, 'view-app-grid-symbolic');
        assert.ok(Object.is(settings.getValue('panel-launcher-icon'), value), 'loading must retain stored input');
    }
    settings.changeValue('panel-launcher-icon', 'folder');
    assert.equal(launcher._applet_icon.icon_name, 'folder');
    console.log('PASS panel icon values require a nonempty string without rewriting stored choices');

    for (const [value, expected] of [[null,32], [true,32], [false,32], ['64',32], ['',32],
        [[],32], [{},32], [NaN,32], [Infinity,32], [16,16], [96,96], [-1,16], [999,96], [31.6,32]]) {
        settings.changeValue('panel-launcher-icon-size', value);
        assert.equal(launcher._applet_icon.icon_size, expected, String(value));
        assert.ok(Object.is(settings.getValue('panel-launcher-icon-size'), value), 'loading must retain stored input');
    }
    console.log('PASS panel icon sizes use the same numeric fallback and bounds as preferences');
} finally {
    r.modules.extension.disable(); r.advance(1000);
    assert.equal(r.timers.size, 0); assert.equal(r.stage._handlers.size, 0);
    assert.equal(r.modalCount, 0); assert.equal(r.errors.length, 0);
}
