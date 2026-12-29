#!/usr/bin/env node
'use strict';
// First caption reveal after the opening motion: paced across frames within a
// per-frame budget on slow hardware, immediate when there is time to spare.
const assert = require('assert/strict');
const A = require('./access');
const { configureWindows } = require('./fluidity-fixture');
const { createRuntime } = require('./runtime-harness');
let passed = 0, failed = 0;
function test(name, callback) {
    try { callback(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}
function start(count) {
    const r = createRuntime();
    configureWindows(r, count, 1);
    r.modules.extension.enable();
    const o = A.overview(r);
    return { r, o };
}
function finish(r) {
    r.modules.extension.disable();
    r.advance(1000);
    assert.equal(r.timers.size, 0, 'pending callbacks after disable');
    assert.equal(r.modalCount, 0);
    assert.deepEqual(r.errors, []);
}
const monitorOf = o => o.workspacesView.getActiveWorkspace()._monitors[0];
const visibleCaptions = o => monitorOf(o)._windows.filter(clone => clone.overlay.caption.visible);
// Each monotonic-clock read costs `step` ms, as if every caption were slow to map.
function slowClock(r, step) {
    const GLib = r.imports.gi.GLib;
    const original = GLib.get_monotonic_time;
    let extra = 0;
    GLib.get_monotonic_time = () => original() + (extra += step) * 1000;
    return () => { GLib.get_monotonic_time = original; };
}
// Advance until the opening reveals its first caption.
function untilReveal(r, o) {
    for (let elapsed = 0; elapsed < 1500 && !visibleCaptions(o).length; elapsed += 5) r.advance(5);
    assert.ok(visibleCaptions(o).length, 'opening reveals captions');
}
function nextFrame(r) {
    r.stage.emit('after-paint');
    r.advance(0);
}

test('with time to spare every caption appears in the same frame', () => {
    const { r, o } = start(6);
    o.show();
    untilReveal(r, o);
    assert.equal(visibleCaptions(o).length, 6);
    o.hide(); r.advance(600);
    finish(r);
});

test('no caption shares the frame in which the opening motion ends', () => {
    const { r, o } = start(3);
    const queue = A.symbol(r, 'OverlayRevealQueue').prototype, enqueue = queue.enqueue;
    let atOnce = null;
    queue.enqueue = function (...args) {
        enqueue.apply(this, args);
        atOnce = visibleCaptions(o).length;
    };
    o.show();
    untilReveal(r, o);
    assert.equal(atOnce, 0);
    o.hide(); r.advance(600);
    finish(r);
});

test('a window chosen with a key during the reveal is marked at once', () => {
    const { r, o } = start(6);
    o.show();
    const restore = slowClock(r, 50);
    untilReveal(r, o);
    const monitor = monitorOf(o), chosen = monitor._windows[0];
    assert.equal(chosen.overlay.caption.visible, false, 'its turn is the last one');
    monitor.selectIndex(0);
    assert.equal(chosen.overlay.caption.visible, true);
    assert.equal(chosen.overlay.border.visible, true);
    assert.equal(visibleCaptions(o).length, 2, 'the others wait for their frame');
    for (let i = 0; i < 6; i++) nextFrame(r);
    assert.equal(visibleCaptions(o).length, 6);
    restore();
    assert.equal(chosen.overlay.border.visible, true);
    o.hide(); r.advance(600);
    finish(r);
});

test('on slow hardware captions are revealed top-down over several frames', () => {
    const { r, o } = start(6);
    let focusRefreshes = 0;
    o.show();
    const workspace = o.workspacesView.getActiveWorkspace();
    workspace.connect('focus-refresh-required', () => focusRefreshes++);
    const restore = slowClock(r, 3);
    untilReveal(r, o);
    const first = visibleCaptions(o);
    assert.ok(first.length < 6, 'the first frame does not map every caption');
    const windows = monitorOf(o)._windows;
    assert.ok(first.includes(windows[windows.length - 1]), 'the top window is revealed first');
    const refreshesBefore = focusRefreshes;
    let frames = 1;
    while (visibleCaptions(o).length < 6 && frames < 20) { nextFrame(r); frames++; }
    assert.equal(visibleCaptions(o).length, 6);
    assert.ok(frames > 1 && frames <= 8, 'finished within the frame cap, took ' + frames);
    assert.equal(focusRefreshes - refreshesBefore, 1, 'focus refresh once, after the last caption');
    restore();
    o.hide(); r.advance(600);
    finish(r);
});

test('many windows still finish within the frame cap', () => {
    const { r, o } = start(20);
    o.show();
    const restore = slowClock(r, 50);
    untilReveal(r, o);
    let frames = 1;
    while (visibleCaptions(o).length < 20 && frames < 30) { nextFrame(r); frames++; }
    assert.equal(visibleCaptions(o).length, 20);
    assert.ok(frames <= 8, 'took ' + frames + ' frames');
    restore();
    o.hide(); r.advance(600);
    finish(r);
});

test('a stage that paints nothing still completes the reveal', () => {
    const { r, o } = start(5);
    o.show();
    const restore = slowClock(r, 5);
    untilReveal(r, o);
    assert.ok(visibleCaptions(o).length < 5);
    r.advance(1000);
    assert.equal(visibleCaptions(o).length, 5);
    restore();
    o.hide(); r.advance(600);
    finish(r);
});

test('closing during a paced reveal cancels the rest', () => {
    const { r, o } = start(6);
    o.show();
    const restore = slowClock(r, 5);
    untilReveal(r, o);
    const monitor = monitorOf(o);
    const shown = visibleCaptions(o).length;
    assert.ok(shown < 6);
    o.hide();
    r.stage.emit('after-paint');
    r.advance(1000);
    assert.ok(monitor._windows.filter(clone => clone.overlay.caption.visible).length <= shown,
        'no caption appears after the closing started');
    restore();
    finish(r);
});

test('dropping a window back in place keeps every caption as it was', () => {
    const { r, o } = start(6);
    o.show();
    untilReveal(r, o);
    r.advance(1000);
    const view = o.workspacesView;
    const monitor = monitorOf(o);
    const clone = monitor._windows[0];
    let relaidOut = 0, hidden = 0;
    const undo = [];
    for (const each of monitor._windows) {
        const overlay = each.overlay;
        const update = overlay.updatePositions, hide = overlay.hide;
        overlay.updatePositions = function (...args) { relaidOut++; return update.apply(this, args); };
        overlay.hide = function (...args) { hidden++; return hide.apply(this, args); };
        undo.push(() => { overlay.updatePositions = update; overlay.hide = hide; });
    }
    const dnd = r.imports.ui.dnd;
    dnd.isDragging = () => true;
    view.beginDrag(clone);
    assert.equal(monitor._windowOverlaysGroup.visible, false, 'captions hide while dragging');
    dnd.isDragging = () => false;
    view.endDrag(clone);
    r.advance(1000);
    assert.equal(monitor._windowOverlaysGroup.visible, true, 'captions come back on drop');
    assert.equal(visibleCaptions(o).length, 6);
    assert.equal(relaidOut, 0, 'no caption re-measured for an unchanged layout');
    assert.equal(hidden, 0, 'no caption hidden and faded in again');
    // A drop that restores hover geometry runs an animated pass: previews
    // already resting in their slot have nothing to tween and keep captions.
    const WindowPositionFlags = A.symbol(r, 'WindowPositionFlags');
    monitor.positionWindows(WindowPositionFlags.ANIMATE);
    assert.equal(hidden, 0, 'an animated pass with nothing to move keeps every caption');
    assert.equal(monitor._animating, false, 'and does not leave the monitor animating');
    assert.ok(monitor._windows.every(each => !each.actor.transitions?.length), 'no empty tweens');
    // A title change still lays its caption out on the next pass.
    clone.metaWindow.title = 'Renamed window title';
    clone.metaWindow.emit?.('notify::title');
    clone._overlayPreparedGeneration = -1;
    monitor.positionWindows(0);
    assert.ok(relaidOut >= 1, 'a changed caption is laid out again');
    undo.forEach(f => f());
    o.hide(); r.advance(600);
    finish(r);
});

test('the focused workspaces view does not restyle every caption through :focus', () => {
    const { r, o } = start(3);
    o.show();
    untilReveal(r, o);
    const viewActor = o.workspacesView.actor;
    r.stage.set_key_focus(null);
    viewActor.grab_key_focus();
    assert.equal(r.stage.get_key_focus(), viewActor, 'the view still takes key focus');
    assert.equal(viewActor.has_style_pseudo_class('focus'), false,
        'no :focus on the ancestor of every caption');
    r.stage.set_key_focus(null);
    assert.equal(viewActor.has_style_pseudo_class('focus'), false);
    o.hide(); r.advance(600);
    finish(r);
});

test('a second opening restarts the reveal cleanly', () => {
    const { r, o } = start(4);
    const restore = slowClock(r, 5);
    o.show();
    untilReveal(r, o);
    o.hide(); r.advance(600);
    o.show();
    untilReveal(r, o);
    r.advance(1000);
    assert.equal(visibleCaptions(o).length, 4);
    restore();
    o.hide(); r.advance(600);
    finish(r);
});

console.log(`Overlay reveal regressions: ${failed ? 'FAIL' : 'PASS'} (${passed} passed, ${failed} failed; simulated runtime)`);
process.exitCode = failed ? 1 : 0;
