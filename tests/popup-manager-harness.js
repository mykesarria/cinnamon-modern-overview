'use strict';

const fs = require('fs');
const vm = require('vm');

// Model the Cinnamon 6.6 manager's event boundary. Optionally evaluate the
// installed manager verbatim against the same actors for a native-code check.
module.exports = function popupManager(imports, global) {
    const Main = imports.ui.main, Clutter = imports.gi.Clutter;
    class SignalManager {
        constructor() { this.connections = []; }
        connect(object, signal, callback, owner) {
            this.connections.push({object, signal, id: object.connect(signal, owner ? callback.bind(owner) : callback)});
        }
        disconnect(signal, object) {
            this.connections = this.connections.filter(connection => {
                if ((!signal || signal === connection.signal) && (!object || object === connection.object)) {
                    connection.object.disconnect(connection.id);
                    return false;
                }
                return true;
            });
        }
        disconnectAllSignals() { this.disconnect(null, null); }
    }
    imports.misc.signalManager = { SignalManager };
    if (process.env.CMO_NATIVE_POPUP_MENU) {
        const source = fs.readFileSync(process.env.CMO_NATIVE_POPUP_MENU, 'utf8');
        const start = source.indexOf('var PopupMenuManager = class PopupMenuManager');
        const endMarker = 'Signals.addSignalMethods(PopupMenuManager.prototype);';
        const end = source.indexOf(endMarker, start);
        if (start < 0 || end < 0) throw Error('Cinnamon PopupMenuManager class not found');
        const context = vm.createContext({Main, Clutter, global, SignalManager: {SignalManager},
            Cinnamon: imports.gi.Cinnamon, DND: imports.ui.dnd, Signals: imports.signals});
        vm.runInContext(source.slice(start, end + endMarker.length), context);
        return context.PopupMenuManager;
    }
    return class PopupMenuManager {
        constructor(owner) { this._owner = owner; this._signals = new SignalManager(); this.grabbed = false; }
        addMenu(menu) {
            this._signals.connect(menu, 'open-state-changed', (_menu, open) => {
                if (open) {
                    this._activeMenu = menu;
                    const focus = global.stage.get_key_focus();
                    this._grabbedFromKeynav = this._activeMenuContains(focus);
                    this.grabbed = Main.pushModal(this._owner.actor);
                    for (const signal of ['captured-event', 'enter-event', 'leave-event'])
                        this._signals.connect(global.stage, signal, this._onEventCapture, this);
                    this._signals.connect(global.stage, 'notify::key-focus', () => {
                        if (this.grabbed && !this._activeMenuContains(global.stage.get_key_focus())) menu.close();
                    });
                    (this._grabbedFromKeynav ? focus : menu.actor).grab_key_focus();
                } else {
                    const focus = global.stage.get_key_focus(), hadFocus = this._activeMenuContains(focus);
                    this._signals.disconnect(null, global.stage);
                    if (this.grabbed) Main.popModal(this._owner.actor);
                    this.grabbed = false;
                    this._activeMenu = null;
                    if (this._grabbedFromKeynav) {
                        if (hadFocus) menu.sourceActor.grab_key_focus();
                        else focus?.grab_key_focus();
                    }
                }
            });
            this._signals.connect(menu, 'destroy', () => this._signals.disconnectAllSignals());
        }
        _activeMenuContains(actor) {
            return !!actor && !actor.is_finalized() && !!this._activeMenu &&
                (this._activeMenu.actor.contains(actor) || this._activeMenu.sourceActor.contains(actor));
        }
        _shouldBlockEvent(event) {
            const actor = event.get_source(), menu = this._activeMenu;
            if (actor.is_finalized() || menu?.actor.contains(actor)) return false;
            return !menu || menu.blockSourceEvents || !menu.sourceActor.contains(actor);
        }
        _onEventCapture(_actor, event) {
            if (!this.grabbed) return false;
            if (this._owner.menuEventFilter?.(event)) return true;
            const inside = this._activeMenuContains(event.get_source()), type = event.type();
            if (type === Clutter.EventType.BUTTON_RELEASE) {
                if (inside) return false;
                this._activeMenu.close();
                return true;
            }
            if (type === Clutter.EventType.BUTTON_PRESS && !inside) {
                this._activeMenu.close();
                return true;
            }
            return this._shouldBlockEvent(event);
        }
    };
};
