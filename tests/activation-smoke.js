#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = process.env.CMO_RUNTIME_ROOT
    ? path.resolve(process.env.CMO_RUNTIME_ROOT)
    : path.resolve(__dirname, '..', 'dist', 'modern-overview@mykesarria');

function loadController() {
    const context = {
        imports: {
            gi: { GLib: { get_monotonic_time() { return 0; } } },
            mainloop: { timeout_add() { throw new Error('default scheduler should be injected'); }, source_remove() {} }
        }
    };
    vm.createContext(context);
    vm.runInContext(fs.readFileSync(path.join(root, 'activationController.js'), 'utf8'), context, {
        filename: 'activationController.js'
    });
    return context.ActivationController;
}

function Harness() {
    this.now = 0;
    this.nextId = 1;
    this.timers = new Map();
    this.state = 'closed';
    this.events = [];

    const Controller = loadController();
    this.controller = new Controller({
        getState: () => this.state,
        showWorkspaces: () => { this.state = 'workspaces'; this.events.push('workspaces'); },
        showApps: () => { this.state = 'apps'; this.events.push('apps'); },
        hide: () => { this.state = 'closed'; this.events.push('hide'); },
        now: () => this.now,
        schedule: (ms, callback) => {
            const id = this.nextId++;
            this.timers.set(id, { deadline: this.now + ms, callback });
            return id;
        },
        cancelSource: (id) => this.timers.delete(id)
    });
}
Harness.prototype.advance = function(ms) {
    const target = this.now + ms;
    while (true) {
        let nextId = null;
        let nextTimer = null;
        for (const [id, timer] of this.timers) {
            if (timer.deadline <= target && (!nextTimer || timer.deadline < nextTimer.deadline)) {
                nextId = id;
                nextTimer = timer;
            }
        }
        if (!nextTimer)
            break;
        this.now = nextTimer.deadline;
        this.timers.delete(nextId);
        nextTimer.callback();
    }
    this.now = target;
};

function assert(condition, message) {
    if (!condition)
        throw new Error(message);
}

(function closedDoubleOpensApps() {
    const h = new Harness();
    assert(h.controller.activate() === 'closed-to-workspaces', 'first closed activation result');
    assert(h.state === 'workspaces', 'single activation must open Workspaces immediately');
    h.advance(420);
    assert(h.controller.activate() === 'double-to-apps', 'second closed-sequence activation result');
    assert(h.state === 'apps', 'second activation inside 500ms must open Apps');
    h.advance(1000);
    assert(h.state === 'apps', 'consumed double sequence must not close later');
})();

(function closedSingleStaysOverview() {
    const h = new Harness();
    h.controller.activate();
    h.advance(501);
    assert(h.state === 'workspaces', 'single activation from desktop must keep Overview open');
})();

(function stableOverviewSingleClosesImmediately() {
    const h = new Harness();
    h.state = 'workspaces';
    assert(h.controller.activate() === 'closed-from-open', 'stable Overview single should close directly');
    assert(h.state === 'closed', 'stable Overview must react in the same activation, without a 300ms hold');
    assert(h.timers.size === 0, 'direct stable close must not leave an activation timeout behind');
})();

(function stableSearchSingleClosesImmediately() {
    const h = new Harness();
    h.state = 'search';
    assert(h.controller.activate() === 'closed-from-open', 'stable Search should use the same direct close path');
    assert(h.state === 'closed', 'Search must close immediately from the Overview shortcut');
    assert(h.timers.size === 0, 'Search direct close must not arm a delayed timeout');
})();

(function cancelledDesktopDoubleWindowTurnsNextActionIntoDirectClose() {
    const h = new Harness();
    h.controller.activate();
    assert(h.state === 'workspaces');
    h.controller.cancel();
    assert(h.controller.activate() === 'closed-from-open');
    assert(h.state === 'closed', 'explicit interaction cancellation removes the double-open ambiguity');
})();

(function appsActivationBacksOut() {
    const h = new Harness();
    h.state = 'apps';
    assert(h.controller.activate() === 'apps-to-workspaces', 'Apps activation result');
    assert(h.state === 'workspaces', 'Apps activation must return to Workspaces');
    h.advance(1000);
    assert(h.state === 'workspaces', 'Apps -> Workspaces must not schedule a close');
})();

console.log('activation state-machine smoke tests: PASS');
