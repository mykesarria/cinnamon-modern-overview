#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const vm = require('vm');
const { createRuntime } = require('./runtime-harness');
const nativePopupPath = '/usr/share/cinnamon/js/ui/popupMenu.js';
const nativeMainPath = '/usr/share/cinnamon/js/ui/main.js';

if (!fs.existsSync(nativePopupPath) || !fs.existsSync(nativeMainPath)) {
    console.log('SKIP native panel menu lifecycle: Cinnamon sources are unavailable');
    process.exit(0);
}

function between(source, startMarker, endMarker) {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start + startMarker.length);
    assert.ok(start >= 0 && end > start, 'installed Cinnamon contract could not be extracted');
    return source.slice(start, end);
}

const nativePopup = fs.readFileSync(nativePopupPath, 'utf8');
const closeSource = between(nativePopup, '\n    close(animate) {', '\n    /**').trim();
const destroyOffset = nativePopup.indexOf('Destroys the popup menu completely.');
assert.ok(destroyOffset >= 0, 'installed PopupMenuBase.destroy contract is unavailable');
const destroySource = between(nativePopup.slice(destroyOffset), '\n    destroy() {', '\n};').trim();
const nativeMain = between(fs.readFileSync(nativeMainPath, 'utf8'),
    'function _findModal(actor) {', '\n/**\n * createLookingGlass:');

process.env.CMO_NATIVE_POPUP_MENU = nativePopupPath;
for (const focusSource of [false, true]) {
    for (const removePreference of [false, true]) {
        const r = createRuntime({extensionSettings: {'show-panel-apps-launcher': true}});
        Object.assign(r.shell, {
            begin_modal: () => true, end_modal() {},
            set_stage_input_mode(mode) { this.stage_input_mode = mode; }
        });
        const modal = vm.createContext({global: r.shell, Meta: r.imports.gi.Meta,
            Cinnamon: r.imports.gi.Cinnamon, layoutManager: r.main.layoutManager,
            log() {}, modalCount: 0, modalActorFocusStack: []});
        vm.runInContext(nativeMain, modal);
        r.main.pushModal = modal.pushModal;
        r.main.popModal = modal.popModal;

        const panel = r.makePanel(1);
        r.main.panelManager.panels = [panel];
        r.modules.extension.enable();
        const launcher = panel._leftBox.get_children().map(actor => actor._delegate)
            .find(delegate => delegate?.constructor.name === 'IntegratedAppsLauncher');
        assert.ok(launcher, 'launcher did not enable');
        const menu = launcher._applet_context_menu;
        // The normal Popup mock closes before destroy; Cinnamon destroys first.
        menu.close = vm.runInNewContext('({' + closeSource + '}).close', {
            Main: r.main, Clutter: r.imports.gi.Clutter, St: r.imports.gi.St, global: r.shell
        });
        menu.destroy = vm.runInNewContext('({' + destroySource + '}).destroy');
        menu._signals = {disconnectAllSignals() {}};
        menu.removeAll = () => {};
        r.shell.menuStack = [menu];
        r.main.wm.desktop_effects_menus = false;
        r.main.panelManager.updatePanelsVisibility = () => {};
        const manager = new r.imports.ui.popupMenu.PopupMenuManager(launcher);
        manager.addMenu(menu);
        if (focusSource) launcher.actor.grab_key_focus();
        menu.open(false);
        r.main.popup_rendering_actor = menu.actor;
        assert.equal(modal.modalCount, 1);
        assert.equal(manager.grabbed, true);

        if (removePreference)
            r.extensionSettingsInstances.at(-1).changeValue('show-panel-apps-launcher', false);
        else
            r.modules.extension.disable();
        r.advance(1000);

        assert.equal(modal.modalCount, 0, 'native modal was not released');
        assert.equal(manager.grabbed, false, 'menu manager retained a stale grab');
        assert.equal(r.stage._handlers.size, 0, 'menu manager retained stage listeners');
        assert.equal(menu.actor.destroyed, true);
        assert.equal(r.main.popup_rendering_actor, null);
        assert.equal(launcher.actor.destroyed, true);
        assert.deepEqual(r.errors, []);
        if (removePreference) r.modules.extension.disable();
        assert.equal(r.timers.size, 0);
        console.log('PASS native panel menu cleanup: focus=' + (focusSource ? 'source' : 'menu') +
            ', remove=' + (removePreference ? 'preference' : 'extension'));
    }
}
