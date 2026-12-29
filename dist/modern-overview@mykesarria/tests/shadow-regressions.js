#!/usr/bin/env node
'use strict';
// Shadows are images in nine parts that follow their control. A CSS
// box-shadow is blurred by Cinnamon's St on the CPU again after every map.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const A = require('./access');
const { createRuntime } = require('./runtime-harness');
const { configureWindows } = require('./fluidity-fixture');
const ROOT = process.env.CMO_RUNTIME_ROOT || path.resolve(__dirname, '..', 'dist', 'modern-overview@mykesarria');
const css = fs.readFileSync(path.join(ROOT, 'stylesheet.css'), 'utf8');
let passed = 0, failed = 0;
function test(name, callback) {
    try { callback(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}

const descendants = actor => [actor, ...actor.children.flatMap(descendants)];
const shadowsIn = actor => descendants(actor).filter(item => /^cmo-shadow-/.test(item.style_class || ''));
const shadowOf = (root, control) => shadowsIn(root).find(item => item.constraints[0].source === control);
const offsets = shadow => shadow.constraints.map(constraint => constraint.offset);

function start(options, windows = 0) {
    const r = createRuntime(options);
    if (windows) configureWindows(r, windows, 1);
    r.modules.extension.enable();
    const o = A.overview(r);
    o.show(); r.advance(1200);
    return { r, o };
}
function finish(r, o) {
    if (o) { o.hide(); r.advance(800); }
    r.modules.extension.disable();
    r.advance(1000);
    assert.equal(r.timers.size, 0, 'pending callbacks after disable');
    assert.deepEqual(r.errors, []);
}

test('the stylesheet and the theme paint no box-shadow', () => {
    for (const [, value] of css.matchAll(/box-shadow:\s*([^;]+);/g)) assert.equal(value, 'none');
    const { r, o } = start();
    o.showAppGrid(); r.advance(500);
    for (const actor of descendants(o._group))
        assert.doesNotMatch(actor.style || '', /box-shadow: 0/, actor.style_class);
    finish(r, o);
});

test('every shadow image ships at both scales and matches its slices', () => {
    const rules = [...css.matchAll(/\.cmo-shadow-[^{]+\{ border-image: url\("([^"]+)"\) (\d+) (\d+) (\d+) (\d+); \}/g)];
    assert.equal(rules.length, 12);
    for (const [, file, ...slices] of rules) {
        const png = fs.readFileSync(path.join(ROOT, file)), slice = Number(slices[0]);
        assert.deepEqual(slices, Array(4).fill(slices[0]));
        // One row and one column in the middle are left to stretch. St scales
        // the slices itself on a HiDPI screen.
        const side = 2 * slice * (file.endsWith('-2x.png') ? 2 : 1) + 1;
        assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [side, side], file);
    }
    for (const kind of ['entry', 'switcher', 'menu', 'title', 'close'])
        for (const suffix of ['', '-2x']) assert.ok(css.includes(`.cmo-shadow-${kind}${suffix} {`), kind + suffix);
});

test('search entry and switcher: the shadow is directly below, and moves and fades along', () => {
    const { r, o } = start();
    for (const [control, kind, reach] of [[o.searchEntry, 'entry', 23], [o._viewSwitcher, 'switcher', 9]]) {
        const shadow = shadowOf(o._group, control), kids = o._group.children;
        assert.equal(shadow.style_class, 'cmo-shadow-' + kind);
        assert.equal(kids.indexOf(shadow) + 1, kids.indexOf(control));
        assert.equal(shadow.reactive, false);
        assert.deepEqual(offsets(shadow), [-reach, -reach, 2 * reach, 2 * reach]);
        assert.deepEqual(shadow.constraints.map(item => item.coordinate), [0, 1, 2, 3]);
        assert.deepEqual(control.boundProperties.filter(item => item.target === shadow).map(item => item.property),
            ['opacity', 'translation-y', 'visible']);
    }
    const shadow = shadowOf(o._group, o.searchEntry);
    o._focusSearchEntry();
    assert.ok(shadow.pseudoClasses.has('focus'));
    o._focusWorkspacesView();
    assert.ok(!shadow.pseudoClasses.has('focus'));
    finish(r, o);
});

test('reopening reuses the shadows, and lightweight mode or no animations hide them', () => {
    const { r, o } = start();
    const before = shadowsIn(o._group).filter(item => /entry|switcher/.test(item.style_class));
    assert.equal(before.length, 2);
    for (let i = 0; i < 3; i++) {
        o.hide(); r.advance(800); o.show(); r.advance(1200);
        o.showAppGrid(); r.advance(400);
    }
    assert.deepEqual(shadowsIn(o._group).filter(item => /entry|switcher/.test(item.style_class)), before);
    const settings = r.extensionSettingsInstances.at(-1);
    for (const [key, off, on] of [['overview-lightweight', true, false], ['overview-animations', false, true]]) {
        settings.changeValue(key, off);
        for (const shadow of before) assert.match(shadow.style, /border-image: none/);
        settings.changeValue(key, on);
        for (const shadow of before) assert.doesNotMatch(shadow.style, /border-image/);
        // St logs two criticals for an empty inline style.
        for (const shadow of before) assert.notEqual(shadow._style, '');
    }
    finish(r, o);
});

test('a new interface scale changes image and reach together', () => {
    const { r, o } = start();
    const shadow = shadowOf(o._group, o._viewSwitcher);
    r.shell.ui_scale = 2;
    o._viewSwitcher.emit('style-changed');
    assert.equal(shadow.style_class, 'cmo-shadow-switcher-2x');
    assert.deepEqual(offsets(shadow), [-18, -18, 36, 36]);
    r.shell.ui_scale = 1;
    o._viewSwitcher.emit('style-changed');
    assert.equal(shadow.style_class, 'cmo-shadow-switcher');
    finish(r, o);
});

test('window titles and close buttons have theirs', () => {
    const { r, o } = start({}, 2);
    const monitor = o.workspacesView.getActiveWorkspace()._monitors[0];
    for (const clone of monitor._windows) {
        const { titleLabel, closeButton, caption } = clone.overlay, slot = titleLabel.get_parent();
        assert.ok(slot.parent === caption, 'the title keeps its place in the caption');
        assert.deepEqual(slot.children, [shadowOf(slot, titleLabel), titleLabel]);
        const parent = closeButton.get_parent();
        assert.equal(parent.children.indexOf(shadowOf(parent, closeButton)) + 1, parent.children.indexOf(closeButton));
    }
    finish(r, o);
});

test('a shadow goes with its control', () => {
    const { r, o } = start();
    const group = new r.Actor(), control = new r.Actor();
    r.main.uiGroup.add_actor(group);
    const shadow = A.symbol(r, 'addShadow')(control, 'close', group);
    control.destroy();
    assert.ok(shadow.is_finalized());
    group.destroy();
    finish(r, o);
});

test('an opened menu keeps its shadow directly below it', () => {
    const { r, o } = start();
    const ui = r.main.uiGroup, menu = new r.Emitter();
    menu.actor = new r.Actor();
    ui.add_actor(menu.actor);
    A.symbol(r, 'addMenuShadow')(menu);
    const shadow = shadowOf(ui, menu.actor), other = new r.Actor();
    ui.add_actor(other);
    // What PopupMenu.open() does before it emits.
    ui.set_child_above_sibling(menu.actor, null);
    menu.emit('open-state-changed', true);
    assert.equal(ui.children.indexOf(shadow) + 1, ui.children.indexOf(menu.actor));
    menu.actor.destroy();
    menu.emit('open-state-changed', true);
    other.destroy();
    finish(r, o);
});

if (failed) process.exit(1);
console.log(`Shadow regressions: PASS (${passed} passed, 0 failed; simulated runtime)`);
