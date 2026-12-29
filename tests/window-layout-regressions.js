#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const { openWindows } = require('./fluidity-fixture');

let passed = 0, failed = 0;
function test(name, callback) {
    try { callback(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}
function finish(r) {
    r.finish();
    assert.equal(r.timers.size, 0);
    assert.equal(r.modalCount, 0);
    assert.deepEqual(r.errors, []);
}
function monitorFor(r, width, height, margin = 60) {
    const monitor = r.overview.workspacesView._workspaces[0]._monitors[0];
    monitor.setGeometry(0, 0, width, height, margin);
    return monitor;
}
function rowCounts(slots) {
    const rows = new Map();
    for (const slot of slots) {
        const key = slot[1].toFixed(8);
        rows.set(key, (rows.get(key) || 0) + 1);
    }
    return [...rows.values()];
}

function slotEnvelopeRatio(monitor, slots) {
    const rects = slots.map(slot => monitor._getSlotGeometry(slot));
    const minX = Math.min(...rects.map(rect => rect[0]));
    const minY = Math.min(...rects.map(rect => rect[1]));
    const maxX = Math.max(...rects.map(rect => rect[0] + rect[2]));
    const maxY = Math.max(...rects.map(rect => rect[1] + rect[3]));
    const usable = Math.max(1, (monitor._width - monitor._margin * 2) *
        (monitor._height - monitor._margin * 2));
    return Math.max(0, (maxX - minX) * (maxY - minY)) / usable;
}

// User-visible contract: alpha45 intentionally restores alpha42's square-ish
// topology. Alignment is allowed to move a preview *within* its slot, but must
// never trade vertical scanning for long horizontal rows or compact the whole
// composition toward the centre.
test('four previews remain a full-workarea 2x2 composition', () => {
    const r = openWindows(4);
    const monitor = monitorFor(r, 1920, 1080, 60);
    const slots = monitor._computeAllWindowSlots(4);
    assert.deepEqual(rowCounts(slots), [2, 2]);
    assert.deepEqual(Array.from(slots, slot => Number(slot[0])), [0.25, 0.75, 0.25, 0.75]);
    assert.deepEqual(Array.from(slots, slot => Number(slot[1])), [0.25, 0.25, 0.75, 0.75]);

    const topLeft = monitor._getSlotGeometry(slots[0]);
    const bottomRight = monitor._getSlotGeometry(slots[3]);
    assert.ok(topLeft[0] < 80 && topLeft[1] < 80,
        'the first slot should use the upper/left workarea instead of a compact central island');
    assert.ok(bottomRight[0] + bottomRight[2] > 1840 &&
              bottomRight[1] + bottomRight[3] > 1000,
        'the last slot should use the lower/right workarea');
    finish(r);
});

test('four previews stay 2x2 even on an ultrawide monitor', () => {
    const r = openWindows(4);
    const monitor = monitorFor(r, 3440, 1440, 70);
    const slots = monitor._computeAllWindowSlots(4);
    assert.deepEqual(rowCounts(slots), [2, 2]);
    assert.equal(new Set(slots.map(slot => slot[1])).size, 2,
        'wide monitors must not collapse four windows into a long horizontal strip');
    finish(r);
});

test('five previews preserve alpha42 3+2 topology and centre only the incomplete row', () => {
    const r = openWindows(5);
    const monitor = monitorFor(r, 1920, 1080, 60);
    const slots = monitor._computeAllWindowSlots(5);
    assert.deepEqual(rowCounts(slots), [3, 2]);
    assert.ok(Math.abs(slots[3][0] + slots[4][0] - 1) < 1e-9,
        'only the incomplete last row should be horizontally centred');
    assert.deepEqual([...new Set(slots.map(slot => slot[1]))], [0.25, 0.75]);
    finish(r);
});

test('a portrait monitor stacks its previews instead of squeezing them side by side', () => {
    for (const [count, columns, rows] of [[2, 1, 2], [5, 2, 3], [6, 2, 3], [9, 3, 3], [12, 3, 4]]) {
        const r = openWindows(count);
        const slots = monitorFor(r, 1080, 1920, 60)._computeAllWindowSlots(count);
        assert.equal(new Set(slots.map(slot => slot[1])).size, rows, count + ' windows: rows');
        assert.equal(slots.filter(slot => slot[1] === slots[0][1]).length, columns, count + ' windows: columns');
        finish(r);
    }
});

test('eight previews prefer three vertical levels instead of a 4x2 horizontal strip', () => {
    const r = openWindows(8);
    const monitor = monitorFor(r, 1920, 1080, 60);
    const slots = monitor._computeAllWindowSlots(8);
    assert.deepEqual(rowCounts(slots), [3, 3, 2]);
    assert.equal(new Set(slots.map(slot => slot[1])).size, 3);
    assert.ok(Math.abs(slots[6][0] + slots[7][0] - 1) < 1e-9);
    finish(r);
});

test('eleven previews keep a near-square 4+4+3 scan pattern', () => {
    const r = openWindows(11);
    const monitor = monitorFor(r, 1920, 1080, 60);
    const slots = monitor._computeAllWindowSlots(11);
    assert.deepEqual(rowCounts(slots), [4, 4, 3]);
    assert.equal(new Set(slots.map(slot => slot[1])).size, 3);
    finish(r);
});

test('mixed aspect ratios share one preview and caption baseline per visual row', () => {
    const r = openWindows(5);
    const monitor = monitorFor(r, 1920, 1080, 60);
    const rects = [
        { width: 1200, height: 700 },
        { width: 700, height: 700 },
        { width: 1200, height: 500 },
        { width: 500, height: 800 },
        { width: 1000, height: 600 }
    ];
    monitor._windows.forEach((clone, index) => {
        const rect = { x: 0, y: 0, ...rects[index] };
        clone.metaWindow.get_frame_rect = () => ({ ...rect });
        clone.metaWindow.get_buffer_rect = () => ({ ...rect });
        clone.refreshClone(false);
    });
    monitor.positionWindows(0);

    const rows = [monitor._windows.slice(0, 3), monitor._windows.slice(3, 5)];
    for (const row of rows) {
        const bottoms = row.map(clone => clone.actor.y + clone.actor.height * clone.actor.scale_y);
        const captions = row.map(clone => clone.overlay.caption.y);
        assert.ok(Math.max(...bottoms) - Math.min(...bottoms) <= 1,
            'preview bottoms must align within one stage pixel');
        assert.ok(Math.max(...captions) - Math.min(...captions) <= 1,
            'caption baselines must align within one stage pixel');
    }
    finish(r);
});

test('one layout pass reads each moving window frame only once', () => {
    const r = openWindows(5);
    const monitor = monitorFor(r, 1920, 1080, 60);
    const reads = [];
    monitor._windows.forEach((clone, index) => {
        reads[index] = 0;
        clone.metaWindow.get_frame_rect = () => {
            reads[index]++;
            // If Meta changes between calls, a single pass must not mix old
            // fit dimensions with a newer row-baseline dimension.
            return { x: 0, y: 0, width: 700 + index * 100,
                height: 400 + index * 40 + reads[index] * 50 };
        };
    });
    monitor.positionWindows(0);
    assert.deepEqual(reads, [1, 1, 1, 1, 1]);
    finish(r);
});

test('minor monitor geometry changes never change alpha42 slot topology', () => {
    const r = openWindows(8);
    const monitor = monitorFor(r, 1920, 1080, 60);
    const before = monitor._computeAllWindowSlots(8).map(slot => [slot[0], slot[1]]);
    monitor.setGeometry(0, 0, 1904, 1072, 60);
    const after = monitor._computeAllWindowSlots(8).map(slot => [slot[0], slot[1]]);
    assert.deepEqual(after, before,
        'small workarea changes may resize previews but must not reshuffle rows/columns');
    finish(r);
});

test('each layout shares overlay heights across fit and alignment, then refreshes them', () => {
    const r = openWindows(5);
    const monitor = monitorFor(r, 1920, 1080);
    const reads = Array(5).fill(0);
    let captionHeight = 55;
    monitor._windows.forEach((clone, index) => {
        clone.overlay.chromeHeights = () => { reads[index]++; return [10 + index, captionHeight + index]; };
    });
    const reference = () => {
        const slots = monitor._computeAllWindowSlots(5);
        const frames = monitor._windows.map(clone => clone.metaWindow.get_frame_rect());
        const targets = monitor._windows.map((clone, index) =>
            monitor._computeWindowLayout(clone.metaWindow, slots[index], clone.overlay, frames[index]));
        monitor._alignWindowRows(slots, targets, frames);
        return targets;
    };
    for (const height of [55, 105]) {
        captionHeight = height;
        const expected = reference();
        reads.fill(0);
        monitor.positionWindows(0);
        assert.deepEqual(reads, [1, 1, 1, 1, 1]);
        monitor._windows.forEach((clone, index) => {
            assert.deepEqual([clone.actor.x, clone.actor.y, clone.actor.scale_x], Array.from(expected[index]));
        });
    }
    finish(r);
});

test('twelve captions skip every preferred-size read on unchanged layouts', () => {
    const r = openWindows(12);
    const monitor = monitorFor(r, 1920, 1080);
    const calls = Array.from(monitor._windows, clone => {
        const { caption, appIcon, titleLabel } = clone.overlay;
        const counts = { height: 0, width: 0 };
        for (const actor of [caption, appIcon, titleLabel]) {
            const preferred = actor.get_preferred_height.bind(actor);
            actor.get_preferred_height = (...args) => {
                counts.height++;
                return preferred(...args);
            };
        }
        for (const actor of [appIcon, titleLabel]) {
            const preferred = actor.get_preferred_width.bind(actor);
            actor.get_preferred_width = (...args) => {
                counts.width++;
                return preferred(...args);
            };
        }
        for (const method of ['hide', 'show']) {
            const changeVisibility = caption[method].bind(caption);
            caption[method] = () => {
                changeVisibility();
                appIcon.emit('queue-relayout');
                titleLabel.emit('queue-relayout');
            };
        }
        appIcon.emit('queue-relayout');
        return counts;
    });
    // Let the first layout set the widths. A subsequent read warms those widths.
    monitor.positionWindows(0);
    monitor.positionWindows(0);
    for (const counts of calls) counts.height = counts.width = 0;
    monitor.positionWindows(0);
    // Visible captions whose layout did not change are not re-measured at all.
    assert.deepEqual(calls, calls.map(() => ({ height: 0, width: 0 })));
    finish(r);
});

test('captions measured before they are mapped use the themed size, so previews do not grow after the opening', () => {
    const r = openWindows(2);
    const monitor = monitorFor(r, 1920, 1080);
    const overlay = monitor._windows[0].overlay;
    const { caption, appIcon, titleLabel } = overlay;
    // St resolves style only for mapped widgets unless asked: before that the
    // title measures with the default font and the icon as nothing.
    // Like St, ensure_style() emits style-changed before it marks the style
    // clean, and the overlay's handler measures the caption again.
    // Each widget resolves on its own, so a handler running mid-way sees the
    // caption styled while the title still has the default font.
    let ensures = 0;
    const dirty = new Set([caption, appIcon, titleLabel]);
    for (const actor of [caption, appIcon, titleLabel]) {
        actor.ensure_style = () => {
            ensures++;
            if (ensures > 50) throw new Error('ensure_style recursion');
            if (!dirty.has(actor)) return;
            overlay._onStyleChanged();
            dirty.delete(actor);
        };
    }
    Object.defineProperty(caption, 'mapped', { configurable: true, get: () => false });
    caption.get_stage = () => r.stage;
    appIcon.get_preferred_height = () => dirty.has(appIcon) ? [0, 0] : [32, 32];
    titleLabel.get_preferred_height = () => dirty.has(titleLabel) ? [33, 33] : [25, 25];
    caption.get_preferred_height = () => [0, 0];
    overlay._captionHeightCache = null;
    const unmapped = overlay._captionPreferredHeight();
    assert.equal(dirty.size, 0, 'style is resolved before measuring an unmapped caption');
    assert.ok(ensures <= 6, 'resolving style does not recurse through the style-changed handler, took ' + ensures);
    const styledHeight = 32 + 25 + overlay._captionChildSpacing;
    assert.ok(overlay._styleGeometrySignature.endsWith(':' + Math.max(Number(caption.height) || 0, styledHeight)),
        'the style signature records the fully styled caption, not a half-resolved one: ' + overlay._styleGeometrySignature);
    assert.equal(unmapped, Math.max(Number(caption.height) || 0, 32 + 25 + overlay._captionChildSpacing));
    finish(r);
});

test('window attention uses one display handler per signal and follows the view lifetime', () => {
    const r = openWindows(3);
    const display = r.shell.display;
    const signals = ['window-demands-attention', 'window-marked-urgent'];
    const count = name => [...display._handlers.values()].filter(handler => handler.name === name).length;
    const clones = monitorFor(r, 1920, 1080)._windows;
    const marked = clone => clone.overlay.caption.has_style_class_name('cmo-window-demands-attention');
    assert.deepEqual(signals.map(count), [1, 1]);
    display.emit(signals[0], clones[1].metaWindow);
    assert.deepEqual(Array.from(clones, marked), [false, true, false]);
    display.emit(signals[1], clones[2].metaWindow);
    assert.deepEqual(Array.from(clones, marked), [false, true, true]);
    finish(r);
    assert.deepEqual(signals.map(count), [0, 0]);
});

test('caption height follows title, theme, width, scale and native relayout', () => {
    const r = openWindows(1);
    const clone = monitorFor(r, 1920, 1080)._windows[0];
    const overlay = clone.overlay;
    const { caption, titleLabel } = overlay;
    let extra = 0, reads = 0;
    titleLabel.get_preferred_height = width => {
        reads++;
        const height = 40 + extra + width + r.shell.ui_scale;
        return [height, height];
    };
    caption.width = 120;
    titleLabel.emit('queue-relayout');
    let height = overlay._captionPreferredHeight();
    assert.equal(overlay._captionPreferredHeight(), height);
    assert.equal(reads, 1);

    for (const invalidate of [
        () => { clone.metaWindow.title = 'Updated title'; clone.metaWindow.emit('notify::title'); },
        () => { titleLabel.emit('style-changed'); },
        () => { caption.width++; },
        () => { titleLabel.width++; },
        () => { r.shell.ui_scale++; },
        () => { titleLabel.emit('queue-relayout'); }
    ]) {
        extra += 20;
        invalidate();
        const next = overlay._captionPreferredHeight();
        assert.ok(next > height);
        assert.equal(overlay._captionPreferredHeight(), next);
        height = next;
    }
    assert.equal(reads, 7);

    caption.height = height + 30;
    assert.equal(overlay._captionPreferredHeight(), caption.height);
    assert.equal(reads, 7);
    finish(r);
});



test('approved topologies keep a high workarea envelope instead of collapsing into a centre island', () => {
    for (const count of [4, 5, 8, 11]) {
        const r = openWindows(count);
        const monitor = monitorFor(r, 1920, 1080, 60);
        const ratio = slotEnvelopeRatio(monitor, monitor._computeAllWindowSlots(count));
        assert.ok(ratio >= 0.92,
            `${count} windows should retain at least 92% of the usable layout envelope, got ${ratio}`);
        finish(r);
    }
});

test('invalid transient monitor geometry is sanitized into finite layout targets', () => {
    const r = openWindows(3);
    const monitor = monitorFor(r, 1920, 1080, 60);
    monitor.setGeometry(Number.NaN, Number.POSITIVE_INFINITY, -400, 0, Number.POSITIVE_INFINITY);
    assert.equal(Number.isFinite(monitor._x), true);
    assert.equal(Number.isFinite(monitor._y), true);
    assert.ok(monitor._width >= 1 && monitor._height >= 1);
    assert.ok(Number.isFinite(monitor._margin) && monitor._margin >= 0);

    const slots = monitor._computeAllWindowSlots(3);
    for (let i = 0; i < slots.length; i++) {
        const target = monitor._computeWindowLayout(
            monitor._windows[i].metaWindow,
            slots[i],
            monitor._windows[i].overlay
        );
        assert.ok(target.every(Number.isFinite),
            'every layout target must remain finite under malformed geometry');
        assert.ok(target[2] > 0, 'window scale must remain positive');
    }
    finish(r);
});

test('a screen change during the opening sends the previews to slots on the new screen', () => {
    const r = openWindows(5);
    const o = r.overview;
    o.hide(); r.advance(1000);
    o.show(); r.advance(100);
    assert.equal(o.animationInProgress, true);
    r.main.layoutManager.monitors = [{ x: 0, y: 0, width: 1024, height: 700 }];
    r.main.layoutManager.primaryMonitor = r.main.layoutManager.monitors[0];
    r.shell.screen_width = 1024; r.shell.screen_height = 700;
    r.main.layoutManager.emit('monitors-changed');
    r.advance(0);
    const clones = [...o.workspacesView.getActiveWorkspace()._monitors[0]._windows];
    assert.ok(clones.every(clone => clone.actor.get_transition('translation-x') && clone._positionAnimating), 'they travel there, without a jump');
    r.advance(1500);
    for (const clone of clones) {
        assert.ok(clone.actor.x >= 0 && clone.actor.x + clone.actor.width * clone.actor.scale_x <= 1024, 'x ' + clone.actor.x);
        assert.ok(clone.actor.y >= 0 && clone.actor.y + clone.actor.height * clone.actor.scale_y <= 700, 'y ' + clone.actor.y);
    }
    assert.equal(o.animationInProgress, false);
    finish(r);
});

test('retiring the view during the opening does not finish the opening inside its destruction', () => {
    const r = openWindows(3), o = r.overview;
    const clones = [...o.workspacesView.getActiveWorkspace()._monitors[0]._windows];
    for (const clone of clones) clone._positionAnimating = true;
    let done = 0;
    o._waitForWindowEntrance(o._animationGeneration, () => {
        done++;
        assert.ok(!o.workspacesView?._destroyed, 'the completion never sees a half-destroyed view');
    });
    o.workspacesView.destroy();
    assert.equal(done, 0, 'not from within the destruction');
    o.workspacesView = null;
    r.advance(0);
    assert.equal(done, 1, 'but right after it');
    r.advance(2000);
    assert.equal(done, 1);
    finish(r);
});

test('crowded slots lend the icon its place on the preview, roomy ones keep it below', () => {
    const measure = count => {
        const r = openWindows(count);
        r.advance(1000);
        const monitor = r.overview.workspacesView._workspaces[0]._monitors[0];
        const bottom = clone => clone.actor.y + clone.actor.height * clone._slotScale;
        const result = [...monitor._windows].map(clone => ({ gap: clone.overlay.caption.y - bottom(clone),
            preview: clone.actor.height * clone._slotScale, chrome: clone.overlay.chromeHeights()[1] }));
        finish(r);
        return result;
    };
    const roomy = measure(4), crowded = measure(40);
    assert.ok(roomy.every(item => item.gap >= 0), 'the approved layout is unchanged');
    assert.ok(crowded.every(item => item.gap < 0), 'the icon overlaps the lower edge');
    assert.ok(crowded.every(item => item.preview > 0 && item.chrome < roomy[0].chrome - 20));
});

if (failed) process.exit(1);
console.log(`Window layout regressions: PASS (${passed} scenarios; simulated Cinnamon runtime)`);
