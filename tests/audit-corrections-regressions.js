'use strict';
const assert = require('assert/strict');
const A = require('./access');
const fs = require('fs');
const vm = require('vm');
const {createRuntime} = require('./runtime-harness');
const {openCatalog} = require('./performance-fixture');
const {configureWindows, openWindows} = require('./fluidity-fixture');
let passed = 0;
function test(name, run) { run(); passed++; console.log('PASS ' + name); }
function finish(r) {
    r.modules.extension.disable(); r.advance(2000);
    while (r.io.length) r.io.shift()();
    assert.equal(r.timers.size, 0); assert.equal(r.modalCount, 0); assert.deepEqual(r.errors, []);
}
for (const factor of [1, 2]) test('short configured motion waits for hidden clones, factor ' + factor, () => {
    const r = createRuntime({slowDownFactor:factor, extensionSettings:{'overview-opening-time':100,'overview-closing-time':100}});
    configureWindows(r, 2); r.windowActors[0].meta_window.showing_on_its_workspace = () => false;
    r.modules.extension.enable(); r.main.overview.show();
    const o = A.overview(r);
    const clone = o.workspacesView._workspaces[0]._monitors[0]._windows.find(c => !c.metaWindow.showing_on_its_workspace());
    r.advance(280 * factor - 1);
    assert.equal(o.animationInProgress, true); assert.equal(o._coverPane.visible, true);
    r.advance(1); assert.equal(clone._positionAnimating, false); assert.equal(o.animationInProgress, false);
    o.hide(); r.advance(260 * factor - 1); assert.equal(o.visible, true);
    r.advance(1); assert.equal(o.visible, false); assert.equal(clone.actor.transitions.length, 0);
    finish(r);
});
test('missing opening callback retains a bounded native motion grace', () => {
    const r = createRuntime({extensionSettings:{'overview-opening-time':100}});
    configureWindows(r, 1); r.windowActors[0].meta_window.showing_on_its_workspace = () => false;
    const ease = r.Actor.prototype.ease;
    r.Actor.prototype.ease = function(params) {
        return ease.call(this, this._overviewWindowActor ? {...params,onComplete:undefined} : params);
    };
    r.modules.extension.enable(); r.main.overview.show();
    r.advance(399); assert.equal(r.main.overview.animationInProgress, true);
    r.advance(1); assert.equal(r.main.overview.animationInProgress, false); finish(r);
});
test('an immediate opening replaces the pending delay without clearing a later search', () => {
    const r = createRuntime({extensionSettings:{'overview-opening-delay':500}});
    r.modules.extension.enable(); r.main.overview.show(); r.advance(100);
    r.extensionSettingsInstances.at(-1).changeValue('overview-opening-delay', 0);
    r.main.overview.show(); r.advance(280);
    const o = A.overview(r);
    o.searchEntry.set_text('test search'); r.advance(120);
    assert.equal(o.searchEntry.get_text(), 'test search'); assert.equal(o._viewMode, 'search');
    assert.equal(o._openDelayId, 0); finish(r);
});
test('a delayed opening yields to Expo and can open normally after Expo closes', () => {
    const r = createRuntime({extensionSettings:{'overview-opening-delay':500}});
    r.modules.extension.enable(); r.main.overview.showAppGrid(); r.advance(100);
    const o = A.overview(r), expo = new r.Actor();
    r.main.expo.visible = true; r.main.pushModal(expo); r.advance(1400);
    assert.equal(o.visible, false); assert.equal(o._shown, false);
    assert.equal(o._openDelayId, 0); assert.equal(r.modalCount, 1);
    r.main.overview.show(); r.main.overview.showAppGrid();
    assert.equal(o._openDelayId, 0); assert.equal(o.visible, false);
    r.main.expo.visible = false; r.main.popModal(expo);
    r.main.overview.show(); r.advance(1000);
    assert.equal(o.visible, true); assert.equal(o._viewMode, 'workspaces'); finish(r);
});
test('nothing opens Overview over the lock screen of Cinnamon 6.8', () => {
    const r = createRuntime({extensionSettings:{'overview-opening-delay':500}});
    r.modules.extension.enable(); r.main.overview.show(); r.advance(100);
    const o = A.overview(r);
    r.main.screensaverController = {active: true}; r.advance(1400);
    assert.equal(o.visible, false); assert.equal(r.modalCount, 0); assert.equal(o._openDelayId, 0);
    r.extensionSettingsInstances.at(-1).changeValue('overview-opening-delay', 0);
    r.main.overview.show(); r.main.overview.showAppGrid(); r.advance(1000);
    assert.equal(o.visible, false); assert.equal(r.modalCount, 0);
    r.main.screensaverController.active = false; r.main.overview.show(); r.advance(1000);
    assert.equal(o.visible, true); finish(r);
});
for (const animations of [true, false]) test('temporary show/hide keeps state before completion, animations ' + animations, () => {
    const r = createRuntime({extensionSettings:{'overview-animations':animations}});
    r.modules.extension.enable();
    const o = A.overview(r), shown = [];
    o.connect('shown', () => shown.push(o._shownTemporarily));
    r.main.overview.showTemporarily(); r.advance(1000);
    assert.deepEqual(shown, [true]); assert.equal(o.visible, true);
    assert.equal(o._shown, false); assert.equal(o._shownTemporarily, true);
    assert.equal(r.modalCount, 0);
    r.main.overview.hideTemporarily(); r.advance(1000);
    assert.equal(o.visible, false); assert.equal(o._shownTemporarily, false);
    assert.equal(r.shell.stage_input_mode, r.imports.gi.Cinnamon.StageInputMode.NORMAL);
    r.main.overview.show(); r.advance(1000);
    r.main.overview.showTemporarily(); r.main.overview.hide(); r.advance(1000);
    assert.equal(o.visible, true); assert.equal(o._shown, false);
    r.main.overview.hideTemporarily(); r.advance(1000);
    assert.equal(o.visible, false); assert.equal(o._shownTemporarily, false); finish(r);
});
test('panel menus and other nested modals own keyboard input before Overview navigation', () => {
    const r = createRuntime({extensionSettings:{'show-panel-apps-launcher':true}});
    const panel = r.makePanel(1); r.main.panelManager.panels = [panel];
    r.modules.extension.enable(); r.main.overview.showAppGrid(); r.advance(600);
    const o = A.overview(r);
    const launcher = panel._leftBox.children.find(a => a._delegate?.constructor.name === 'IntegratedAppsLauncher')._delegate;
    const menu = launcher._applet_context_menu;
    const manager = new r.imports.ui.popupMenu.PopupMenuManager({actor:launcher.actor});
    manager.addMenu(menu); menu.open(false);
    assert.equal(r.main.modalCount, 2);
    const event = symbol => ({type:()=>r.imports.gi.Clutter.EventType.KEY_PRESS,
        get_key_symbol:()=>symbol,get_state:()=>0, get_flags: () => 0,get_key_unicode:()=> 'a'});
    for (const symbol of [r.imports.gi.Clutter.KEY_Tab,r.imports.gi.Clutter.KEY_Escape,97]) {
        assert.equal(o._onStageCapturedKeyEvent(r.stage,event(symbol)), false);
        assert.equal(o._onStageKeyPress(r.stage,event(symbol)), false);
        assert.equal(o._viewMode, 'apps'); assert.equal(o.searchEntry.get_text(), '');
        assert.equal(menu.isOpen, true);
    }
    menu.close(false); assert.equal(r.main.modalCount, 1);
    const dialog = new r.Actor(); r.main.pushModal(dialog); dialog.grab_key_focus();
    assert.equal(o._onStageCapturedKeyEvent(r.stage,event(r.imports.gi.Clutter.KEY_Escape)), false);
    assert.equal(o._onStageKeyPress(r.stage,event(97)), false);
    r.main.popModal(dialog); dialog.destroy();
    assert.equal(o._onStageCapturedKeyEvent(r.stage,event(r.imports.gi.Clutter.KEY_Tab)), true);
    assert.equal(o._viewMode, 'workspaces'); finish(r);
});
test('opening completion preserves focus and ownership of a newer native menu or dialog', () => {
    for (const panelMenu of [true, false]) {
        const r = createRuntime({extensionSettings:{'show-panel-apps-launcher':true}});
        const panel = r.makePanel(1); r.main.panelManager.panels = [panel];
        r.modules.extension.enable(); r.main.overview.showAppGrid();
        const o = A.overview(r);
        let menu;
        if (panelMenu) {
            const launcher = panel._leftBox.children.find(a => a._delegate?.constructor.name === 'IntegratedAppsLauncher')._delegate;
            menu = launcher._applet_context_menu;
            const manager = new r.imports.ui.popupMenu.PopupMenuManager({actor:launcher.actor});
            manager.addMenu(menu); menu.open(false);
        } else {
            const dialog = new r.Actor(); r.main.pushModal(dialog); dialog.grab_key_focus();
        }
        const focus = r.stage.get_key_focus();
        assert.equal(r.main.modalCount, 2); r.advance(600);
        assert.equal(o.animationInProgress, false); assert.equal(o._viewMode, 'apps');
        assert.equal(r.stage.get_key_focus(), focus); assert.equal(r.main.modalCount, 2);
        if (menu) { assert.equal(menu.isOpen, true); menu.close(false); }
        else { r.main.popModal(focus); focus.destroy(); }
        finish(r);
    }
});
test('missing closing callback retains a bounded native motion grace', () => {
    const r = openWindows(1,1,undefined,{'overview-closing-time':100});
    const clone = r.overview.workspacesView._workspaces[0]._monitors[0]._windows[0];
    clone.metaWindow.showing_on_its_workspace = () => false;
    const ease = clone.actor.ease;
    clone.actor.ease = params => ease.call(clone.actor,{...params,onComplete:undefined});
    r.overview.hide(); r.advance(379); assert.equal(r.overview.visible,true);
    r.advance(1); assert.equal(r.overview.visible,false); finish(r);
});
test('catalog changes reconcile an open query once and preserve surviving keyboard focus', () => {
    const r = openCatalog(3), panel = r.overview.searchResultsPanel;
    r.overview.searchEntry.set_text('application'); r.advance(110);
    panel.focusLast(); const selected = panel._selectedResult, focused = r.stage.get_key_focus();
    const newApp = {get_name:()=> 'Application new', activate(){}};
    const entry = {...A.symbol(r, '_buildAppSearchMetadata')('Application new','','','new.desktop'),app:newApp};
    A.owner(r, 'getAppCatalog').getAppCatalog = () => [...r.entries, entry];
    let builds = 0; const build = panel._buildAppsSection;
    panel._buildAppsSection = function(...args) { builds++; return build.apply(this,args); };
    r.appSystem.emit('installed-changed'); r.appSystem.emit('installed-changed'); r.advance(110);
    assert.equal(builds, 1); assert.ok(panel._appRows.has(newApp));
    assert.equal(panel._selectedResult, selected); assert.equal(r.stage.get_key_focus(), focused);
    A.owner(r, 'getAppCatalog').getAppCatalog = () => [entry]; r.appSystem.emit('installed-changed'); r.advance(110);
    assert.equal(panel._appRows.size, 1); assert.equal(panel._lastQuery, 'application'); finish(r);
});
test('a catalog change during typing preserves the newest search readiness', () => {
    const r = openCatalog(1), panel = r.overview.searchResultsPanel;
    const app = {get_name:()=> 'New editor',activate(){}};
    A.owner(r, 'getAppCatalog').getAppCatalog = () => [{...A.symbol(r, '_buildAppSearchMetadata')('New editor','','','new.desktop'),app}];
    r.overview.searchEntry.set_text('new editor'); r.appSystem.emit('installed-changed'); r.advance(110);
    assert.equal(r.overview._viewMode, 'search'); assert.equal(panel._lastQuery, 'new editor');
    assert.ok(panel._appRows.has(app)); finish(r);
});
test('application popup survives its closing animation and releases after completion', () => {
    const r = createRuntime(), controller = new (A.symbol(r, 'AppContextMenuController'))();
    const source = new r.Actor(); controller.open({get_name:()=> 'Test'}, source); r.advance(0);
    const menu = controller._menu;
    menu.close = function(animate) {
        if (!this.isOpen) return;
        this.isOpen = false;
        if (animate) this.actor.ease({opacity:0,duration:150,onComplete:()=> this.emit('menu-animated-closed')});
        this.emit('open-state-changed', false);
        if (!animate) this.emit('menu-animated-closed');
    };
    controller.close(true); controller.close(true); r.advance(149);
    assert.equal(menu.actor.destroyed, false);
    r.advance(1); assert.equal(menu.actor.destroyed, true); assert.equal(controller._menu, null);
    controller.destroy(); source.destroy(); A.symbol(r, 'release')(); finish(r);
});
// On Cinnamon, execute the installed ComboMenu contract rather than its synchronous stub.
const nativePopup = '/usr/share/cinnamon/js/ui/popupMenu.js';
if (fs.existsSync(nativePopup)) {
    const source = fs.readFileSync(nativePopup, 'utf8');
    const combo = source.slice(source.indexOf('var PopupComboMenu ='),source.indexOf('var PopupComboBoxMenuItem ='));
    const open = combo.slice(combo.indexOf('    open() {'),combo.indexOf('    close() {'));
    function installNativeOpen(r) {
        r.main.wm.desktop_effects_menus = true;
        r.imports.ui.popupMenu.PopupComboMenu.prototype.open = vm.runInNewContext('({' + open + '}).open', {
            Main:r.main, global:r.shell, Clutter:r.imports.gi.Clutter, BoxPointer:{POPUP_ANIMATION_TIME:150}
        });
        const proto = A.symbol(r, 'WindowContextMenu').prototype;
        proto._getMenuItems = function() { return this.items; };
        proto.setActiveItem = function(i) { this._activeItemPos = i; };
    }
    test('native window menu respects local animations OFF and explicit open(false)', () => {
        for (const animations of [false,true]) {
            const r = openWindows(1); installNativeOpen(r);
            r.extensionSettingsInstances.at(-1).changeValue('overview-animations', animations);
            const clone = r.overview.workspacesView._workspaces[0]._monitors[0]._windows[0];
            clone.metaWindow.get_maximized = () => 0;
            const menu = new (A.symbol(r, 'WindowContextMenu'))(clone.actor,clone.metaWindow,()=>{});
            menu.open(!animations); r.advance(1);
            assert.equal(menu.actor.transitions.length, 0); menu.destroy(); finish(r);
        }
    });
    test('an open native window menu owns navigation and printable keys', () => {
        const r = openWindows(1); installNativeOpen(r);
        const monitor = r.overview.workspacesView._workspaces[0]._monitors[0];
        monitor._windows[0].metaWindow.get_maximized = () => 0;
        monitor.showMenuForSelectedWindow();
        for (const symbol of [r.imports.gi.Clutter.KEY_Tab,r.imports.gi.Clutter.KEY_Escape,97,r.imports.gi.Clutter.KEY_BackSpace]) {
            const event = {type:()=>r.imports.gi.Clutter.EventType.KEY_PRESS,get_key_symbol:()=>symbol,get_state:()=>0, get_flags: () => 0,get_key_unicode:()=> 'a'};
            assert.equal(r.overview._onStageCapturedKeyEvent(r.stage,event), false);
            assert.equal(r.overview._onStageKeyPress(r.stage,event), false);
            assert.equal(r.overview._viewMode, 'workspaces');
            assert.equal(r.overview.searchEntry.get_text(), '');
            assert.equal(A.symbol(r, 'isContextMenuOpen')(), true);
        }
        A.symbol(r, 'closeContextMenu')();
        assert.equal(r.overview._onStageKeyPress(r.stage,{get_key_symbol:()=>97,get_state:()=>0, get_flags: () => 0,get_key_unicode:()=> 'a'}), true);
        r.advance(120); assert.equal(r.overview.searchEntry.get_text(), 'a');
        assert.equal(r.overview._viewMode, 'search'); finish(r);
    });
}
test('imported panel position moves live and wins over an older queued order capture', () => {
    const r = createRuntime({extensionSettings:{'show-panel-apps-launcher':true}});
    const p1 = r.makePanel(1), p2 = r.makePanel(2); r.main.panelManager.panels = [p1,p2];
    r.modules.extension.enable();
    const launcher = p1._leftBox.children.find(a=>a._delegate?.constructor.name==='IntegratedAppsLauncher');
    r.cinnamonSettings.emit('changed::enabled-applets');
    const settings = r.extensionSettingsInstances.at(-1);
    settings.changeValue('panel-launcher-panel-id',2); settings.changeValue('panel-launcher-zone','right'); settings.changeValue('panel-launcher-order',0);
    r.advance(0); assert.equal(launcher.get_parent(), p2._rightBox);
    assert.equal(r.extensionSettingValues['panel-launcher-zone'], 'right'); finish(r);
});
test('panel reconstruction while open reapplies Overview mode and prunes destroyed records', () => {
    const r = createRuntime(), bridge = new (A.symbol(r, 'PanelBridge'))();
    const p = r.makePanel(1); r.main.panelManager.panels = [p]; bridge.enable();
    r.main.panelManager.enterOverviewMode();
    for (let i=0;i<30;i++) {
        const old = r.main.panelManager.panels[0]; old._destroyed = true; old.actor.destroy();
        const replacement = r.makePanel(1); replacement.actor.hide(); replacement.actor.opacity = 0;
        r.main.panelManager.panels = [replacement]; r.main.layoutManager.emit('monitors-changed'); r.advance(0);
        assert.equal(replacement._modernOverviewMode, true); assert.equal(replacement.actor.opacity, 255);
        assert.equal(bridge._panelRecords.length, 1);
    }
    r.cinnamonSettings.emit('changed::panels-enabled'); bridge.disable(); r.advance(1000);
    assert.equal(bridge._panelRecords.length, 0); assert.equal(r.timers.size, 0);
    assert.equal(r.main.layoutManager._handlers.size, 0); assert.deepEqual(r.errors, []);
});
console.log('Audit corrections: ' + passed + ' scenarios passed');
