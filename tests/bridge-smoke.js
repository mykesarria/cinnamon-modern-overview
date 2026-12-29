#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = process.env.CMO_RUNTIME_ROOT
    ? path.resolve(process.env.CMO_RUNTIME_ROOT)
    : path.resolve(__dirname, '..', 'dist', 'modern-overview@mykesarria');

function load(file, context) {
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
    return context;
}

function Emitter() {
    this._signals = {};
    this._nextSignal = 1;
}
Emitter.prototype.connect = function(name, callback) {
    const id = this._nextSignal++;
    this._signals[id] = { name, callback };
    return id;
};
Emitter.prototype.disconnect = function(id) { delete this._signals[id]; };
Emitter.prototype.emit = function(name, ...args) {
    for (const id of Object.keys(this._signals)) {
        const signal = this._signals[id];
        if (signal.name === name)
            signal.callback(this, ...args);
    }
};

(function overviewBridgeTest() {
    function Stock() {
        Emitter.call(this);
        this.visible = false;
        this.animationInProgress = false;
    }
    Stock.prototype = Object.create(Emitter.prototype);
    Stock.prototype.toggle = function() { this.stockToggleCount = (this.stockToggleCount || 0) + 1; };

    const stock = new Stock();
    const modern = new Emitter();
    Object.assign(modern, {
        visible: false,
        animationInProgress: false,
        isAppGridVisible: false,
        isSearchVisible: false,
        toggle() {
            this.visible = !this.visible;
            this.animationInProgress = true;
            this.emit('showing');
            return 42;
        },
        show() { this.visible = true; this.emit('showing'); },
        hide() { this.visible = false; this.emit('hidden'); },
        showWorkspaces() {}, showTemporarily() {}, hideTemporarily() {},
        showAppGrid() {}, toggleAppGrid() {}, setScrollAdjustment() {},
        beginWorkspaceSwipe() {}, cancelWorkspaceSwipe() {}
    });

    const context = load('overviewBridge.js', {
        imports: { gi: {}, ui: { main: { overview: stock } } },
        global: { logWarning() {} }
    });

    let forwarded = 0;
    stock.connect('showing', () => forwarded++);
    const bridge = new context.OverviewBridge(modern);
    bridge.enable();
    if (stock.toggle() !== 42) throw new Error('Overview delegate return mismatch');
    if (!stock.visible || !stock.animationInProgress) throw new Error('Overview state mirror failed');
    if (forwarded !== 1) throw new Error('Overview signal forwarding failed');

    bridge.disable();
    stock.toggle();
    if (stock.stockToggleCount !== 1) throw new Error('Stock Overview method was not restored');
    if (stock.visible !== false || stock.animationInProgress !== false)
        throw new Error('Stock Overview state descriptor was not restored');

    bridge.enable();
    const delegatedToggle = stock.toggle;
    const laterToggle = function() { return delegatedToggle.call(this); };
    stock.toggle = laterToggle;
    if (stock.toggle() !== 42) throw new Error('Later wrapper cannot delegate to Modern Overview');
    bridge.disable();
    if (stock.toggle !== laterToggle) throw new Error('Disable overwrote a later hook');
    stock.toggle();
    if (stock.stockToggleCount !== 2) throw new Error('Retired wrapper must fall through to stock');
})();

(function nativeSignalForwardingTest() {
    class Stock extends Emitter {}
    Stock.$gtype = {};
    const stock = new Stock();
    const modern = new Emitter();
    const background = 'overview-background-button-press';
    const swipeEnd = 'swipe-scroll-end';
    const signals = [background, swipeEnd];
    const context = load('overviewBridge.js', {
        imports: {
            gi: {GObject: {
                signal_lookup(name, type) {
                    if (type !== Stock.$gtype) throw new Error('Wrong stock GType');
                    return signals.indexOf(name) + 1;
                },
                signal_query: id => ({n_params: id - 1}),
                TYPE_OBJECT: 'GObject',
                type_is_a: (type, isA) => type === Stock.$gtype && isA === 'GObject'
            }},
            ui: {main: {overview: stock}}
        },
        global: {logWarning(message) { throw new Error(message); }}
    });
    const bridge = new context.OverviewBridge(modern);
    let presses = 0;
    let result;
    stock.connect(background, (_source, ...args) => {
        if (args.length !== 0) throw new Error('GObject background signal takes no arguments');
        presses++;
    });
    stock.connect(swipeEnd, (_source, ...args) => {
        if (args.length !== 1) throw new Error('GObject swipe end takes one argument');
        [result] = args;
    });
    let modernTarget;
    modern.connect(swipeEnd, (_source, _result, target) => { modernTarget = target; });
    bridge.enable();
    modern.emit(background, {}, {});
    modern.emit(swipeEnd, 1, 3);
    if (presses !== 1 || result !== 1 || modernTarget !== 3)
        throw new Error('Stock and Modern signals must receive their own payloads');
    bridge.disable();
})();

(function plainJsOverviewSkipsGObjectLookupTest() {
    // Cinnamon 6.6: Main.overview is a plain JS object whose inherited $gtype
    // is the boxed JSObject. signal_lookup() on it logs a GLib CRITICAL.
    class Stock extends Emitter {}
    Stock.$gtype = {name: 'JSObject'};
    const stock = new Stock();
    const modern = new Emitter();
    let lookups = 0;
    const context = load('overviewBridge.js', {
        imports: {
            gi: {GObject: {
                signal_lookup() { lookups++; return 0; },
                signal_query() { throw new Error('signal_query without a signal'); },
                TYPE_OBJECT: 'GObject',
                type_is_a: () => false
            }},
            ui: {main: {overview: stock}}
        },
        global: {logWarning(message) { throw new Error(message); }}
    });
    const bridge = new context.OverviewBridge(modern);
    let received;
    stock.connect('swipe-scroll-end', (_source, ...args) => { received = args; });
    bridge.enable();
    if (lookups !== 0) throw new Error('signal_lookup must not run on a non-GObject overview');
    modern.emit('swipe-scroll-end', 1, 3);
    if (!received || received.length !== 2 || received[1] !== 3)
        throw new Error('Plain JS overview signals keep their full payload');
    bridge.disable();
})();

(function panelBridgeTest() {
    function actor() {
        return {
            x: 0, y: 100, width: 1000, height: 30, opacity: 0, shown: false,
            show() { this.shown = true; },
            remove_all_transitions() { this.cancelCount = (this.cancelCount || 0) + 1; },
            get_height() { return 30; },
            set_position(x, y) { this.x = x; this.y = y; }
        };
    }

    const panel = {
        actor: actor(), _leftBox: actor(), _centerBox: actor(), _rightBox: actor(),
        panelPosition: 1, monitorIndex: 0,
        monitor: { x: 0, y: 0, width: 1000, height: 800 }, toppanelHeight: 0,
        _disabled: false, _destroyed: false, _autohideSettings: 'intel',
        _hidden: true, _shouldShow: false, _showHideTimer: 0,
        _setClipRegion() {},
        _updatePanelVisibility() { this.originalUpdate = (this.originalUpdate || 0) + 1; this._shouldShow = false; },
        _queueShowHidePanel() { this.originalQueue = (this.originalQueue || 0) + 1; },
        disable() { this.disabledCalled = true; }
    };
    Object.defineProperty(panel.actor, 'height', {
        get() { throw new Error('Cinnamon 6.8 panel actor height is deprecated'); }
    });
    const manager = { panels: [panel], getPanelsInMonitor() { return [panel]; } };
    const main = {
        panelManager: manager,
        layoutManager: Object.assign(new Emitter(), {
            monitors: [{ x: 0, y: 0, width: 1000, height: 800 }],
            primaryMonitor: { x: 0, y: 0, width: 1000, height: 800 },
            updateChrome() {}
        })
    };

    const context = load('panelBridge.js', {
        imports: { ui: { main }, mainloop: { source_remove() {} } },
        global: { logWarning() {}, settings: new Emitter() }
    });
    const bridge = new context.PanelBridge();
    bridge.enable();
    manager.enterOverviewMode();
    for (const actor of [panel.actor, panel._leftBox, panel._centerBox, panel._rightBox])
        if (actor.cancelCount !== 1)
            throw new Error('Panel entry must cancel each actor once before positioning');
    if (!panel._modernOverviewMode || !panel.actor.shown || panel.actor.y !== 770 || panel.actor.opacity !== 255)
        throw new Error('Panel enterOverviewMode failed');
    if (manager.getOverviewMonitorGeometry(0).height !== 770)
        throw new Error('Overview geometry must use the actual panel height');

    panel._shouldShow = false;
    panel._updatePanelVisibility();
    if (!panel._shouldShow || panel.originalUpdate)
        throw new Error('Panel visibility suppression failed');
    panel._queueShowHidePanel();
    if (panel.originalQueue)
        throw new Error('Panel queue suppression failed');

    manager.leaveOverviewMode();
    if (panel._modernOverviewMode || panel.originalUpdate !== 1)
        throw new Error('Panel leaveOverviewMode failed');

    bridge.disable();
    panel._updatePanelVisibility();
    if (panel.originalUpdate !== 2)
        throw new Error('Panel method restore failed');
    if (Object.prototype.hasOwnProperty.call(manager, 'enterOverviewMode'))
        throw new Error('PanelManager descriptor restore failed');
})();

(function disabledFixedPanelTest() {
    const actor = { x: 0, y: 0, width: 1000, height: 30, opacity: 0, shown: false,
        show() { this.shown = true; }, hide() { this.shown = false; },
        remove_all_transitions() {}, set_position(x, y) { this.x = x; this.y = y; } };
    const panel = { actor, _disabled: true, _autohideSettings: 'false', panelPosition: 0,
        monitor: { x: 0, y: 0, width: 1000, height: 800 },
        _updatePanelVisibility() {}, _queueShowHidePanel() {},
        disable() { this._disabled = true; actor.opacity = 0; actor.hide(); } };
    const manager = { panels: [panel] };
    const main = { panelManager: manager, layoutManager: Object.assign(new Emitter(), { updateChrome() {} }) };
    const context = load('panelBridge.js', {
        imports: { ui: { main }, mainloop: { source_remove() {} } }, global: { logWarning() {}, settings: new Emitter() }
    });
    const bridge = new context.PanelBridge(); bridge.enable();
    manager.enterOverviewMode(); manager.leaveOverviewMode();
    if (!panel._disabled || actor.shown || actor.opacity !== 0)
        throw Error('Previously disabled fixed panel must remain hidden');
    bridge.disable();
})();

(function laterPanelHooksSurviveDisableTest() {
    const actor = { x: 0, y: 0, width: 1000, get_height() { return 30; }, opacity: 255, show() {},
        remove_all_transitions() {}, set_position() {} };
    let stockUpdates = 0;
    const panel = { actor, _autohideSettings: 'true', panelPosition: 0,
        monitor: { x: 0, y: 0, width: 1000, height: 800 },
        _updatePanelVisibility() { stockUpdates++; }, _queueShowHidePanel() {} };
    const manager = { panels: [panel] };
    const main = { panelManager: manager, layoutManager: Object.assign(new Emitter(), {
        monitors: [panel.monitor], updateChrome() {} }) };
    const context = load('panelBridge.js', {
        imports: { ui: { main }, mainloop: { source_remove() {} } }, global: { logWarning() {}, settings: new Emitter() }
    });
    const bridge = new context.PanelBridge(); bridge.enable();
    manager.enterOverviewMode(); manager.leaveOverviewMode();

    const inner = { enter: manager.enterOverviewMode, update: panel._updatePanelVisibility };
    const laterEnter = function() { return inner.enter.call(this); };
    const laterUpdate = function() { return inner.update.call(this); };
    manager.enterOverviewMode = laterEnter;
    panel._updatePanelVisibility = laterUpdate;
    bridge.disable();
    if (manager.enterOverviewMode !== laterEnter) throw Error('Disable overwrote a later panel manager hook');
    if (panel._updatePanelVisibility !== laterUpdate) throw Error('Disable overwrote a later panel hook');
    if ('leaveOverviewMode' in manager) throw Error('Own panel manager methods must still be removed');

    const before = stockUpdates;
    panel._updatePanelVisibility();
    if (stockUpdates !== before + 1) throw Error('Retired panel wrapper must fall through to stock');
    manager.enterOverviewMode();
    if (panel._modernOverviewMode) throw Error('Retired panel manager wrapper must do nothing');
})();

console.log('bridge lifecycle smoke tests: PASS');
