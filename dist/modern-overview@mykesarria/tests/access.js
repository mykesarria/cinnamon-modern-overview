'use strict';
// How tests reach the extension's parts.
//
// Refactors move classes between modules and state between the Overview and
// the objects it owns. Tests that spell those paths out break on every move
// (or worse, a tool keeps a stale path and stops silently: the native soak did
// on 2026-12-18). Tests go through this file instead; a refactor updates it
// once. tests/access-policy.js rejects the direct forms in other test files.
const vm = require('vm');

// The Overview's root actor is named 'cmo-overview' (src/overview.ts); the
// name is part of the extension's contract with its tools, like the stylesheet.
const OVERVIEW_ACTOR_NAME = 'cmo-overview';

// Cinnamon 6.8 parents it to Main.switcherGroup, older versions to the
// overlay group, as tools/soak.js and scripts/benchmark-native.py look it up.
function overviewActor(r) {
    const parents = [r.main.switcherGroup, r.shell.overlay_group].filter(Boolean);
    for (const parent of parents) {
        const actor = (parent.get_children?.() ?? parent.children)
            .find(child => child.name === OVERVIEW_ACTOR_NAME);
        if (actor) return actor;
    }
    return null;
}

// The live Overview of a runtime, or null when the extension is disabled.
function overview(r) {
    return overviewActor(r)?._delegate || null;
}

function requireOverview(r) {
    const result = overview(r);
    if (!result) throw new Error('Modern Overview is not enabled in this runtime');
    return result;
}

// Objects the Overview owns (ARCHITECTURE.md, "Overview modules").
const backdrop = o => o._backdrop;
const swipe = o => o._swipe;
const scene = o => o._scene;
const keyboard = o => o._keyboard;

// The Windows view and its parts: workspace i, its monitor m, that monitor's
// window clones.
const windowsView = o => o.workspacesView;
const workspaceAt = (o, index = 0) => o.workspacesView._workspaces[index];
const monitorAt = (o, index = 0, monitor = 0) => workspaceAt(o, index)._monitors[monitor];
const clonesAt = (o, index = 0, monitor = 0) => monitorAt(o, index, monitor)._windows;

// A public binding by name, wherever it lives now. Names several modules
// export are accepted only when they all hold the same value (workspace.js
// re-exports WindowPositionFlags); otherwise name the module explicitly.
function symbol(r, name) {
    const owners = Object.keys(r.modules).filter(module =>
        Object.prototype.hasOwnProperty.call(r.modules[module], name));
    if (owners.length === 0) throw new Error(`No module exports ${name}`);
    const value = r.modules[owners[0]][name];
    if (owners.some(module => r.modules[module][name] !== value))
        throw new Error(`${name} is ambiguous (${owners.join(', ')}); use module()`);
    return value;
}

// The module object that exports name, to replace it in a test:
// A.owner(r, 'getAppCatalog').getAppCatalog = () => entries.
function owner(r, name) {
    const owners = Object.keys(r.modules).filter(module =>
        Object.prototype.hasOwnProperty.call(r.modules[module], name));
    if (owners.length !== 1)
        throw new Error(`${name} is exported by ${owners.length ? owners.join(', ') : 'no module'}`);
    return r.modules[owners[0]];
}

// The module that declares a top-level binding, including private const/let
// state such as liveClones. Exactly one module may declare it.
function moduleDeclaring(r, binding) {
    const owners = Object.keys(r.modules).filter(module =>
        vm.runInContext(`typeof ${binding} !== 'undefined'`, r.modules[module]));
    if (owners.length !== 1)
        throw new Error(`${binding} is declared in ${owners.length ? owners.join(', ') : 'no module'}`);
    return owners[0];
}

// Reads a module's private top-level state, e.g. state(r, 'liveClones.size').
function state(r, expression) {
    const binding = /^[A-Za-z_$][\w$]*/.exec(expression)[0];
    return vm.runInContext(expression, r.modules[moduleDeclaring(r, binding)]);
}

module.exports = {
    OVERVIEW_ACTOR_NAME, overviewActor, overview, requireOverview,
    backdrop, swipe, scene, keyboard,
    windowsView, workspaceAt, monitorAt, clonesAt,
    symbol, owner, moduleDeclaring, state
};
