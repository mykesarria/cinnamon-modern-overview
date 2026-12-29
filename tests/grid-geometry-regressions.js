#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const A = require('./access');
const { createRuntime } = require('./runtime-harness');
let passed = 0, failed = 0;
function test(name, run) {
    try { run(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}

// Geometry contract, not a native compositor: Cinnamon 6.6 StViewport uses
// the CONTENT box (without CSS padding/borders) for page_size and upper.
// Clutter's preferred row height includes actor margins even for fixed rows.
// See src/st/st-viewport.c in Cinnamon 6.6.9 and clutter-actor.c in Muffin 6.6.
function setup(options = {}) {
    const r = createRuntime(options);
    const scale = options.scale || 1;
    r.shell.ui_scale = scale;
    r.measuredHeight = options.rowHeight || 128 * scale;
    const entries = Array.from({ length: options.count || 137 }, (_, i) => {
        const name = 'Application ' + i;
        return { ...A.symbol(r, '_buildAppSearchMetadata')(name, '', '', i + '.desktop'),
            app: { get_name: () => name, get_windows: () => [], activate() {} } };
    });
    A.owner(r, 'getAppCatalog').getAppCatalog = () => entries;
    const grid = r.grid = new (A.symbol(r, 'AppGrid'))();
    grid.actor.set_size(options.width || 800 * scale, options.height || 420 * scale);
    grid._scrollView.set_size(grid.actor.width, grid.actor.height);
    const make = grid._makeButton.bind(grid);
    grid._makeButton = entry => {
        const button = make(entry);
        button.get_preferred_height = () => [r.measuredHeight, r.measuredHeight];
        return button;
    };
    const node = grid._rowsBox.get_theme_node.bind(grid._rowsBox);
    grid._rowsBox.get_theme_node = () => {
        const theme = node();
        const padding = theme.get_padding;
        theme.get_padding = side => side === 0 && options.topPadding !== undefined
            ? options.topPadding : side === 1 && options.bottomPadding !== undefined
                ? options.bottomPadding : padding(side);
        return theme;
    };
    const adjustment = r.adjustment = grid._scrollView.get_vscroll_bar().get_adjustment();
    let value = 0;
    Object.defineProperty(adjustment, 'value', {
        get: () => value,
        set: next => {
            const clamped = Math.max(adjustment.lower, Math.min(adjustment.upper - adjustment.page_size, next));
            assert.ok(Number.isFinite(clamped));
            if (clamped !== value) { value = clamped; adjustment.emit('notify::value'); }
        }
    });
    r.allocate = () => {
        const theme = grid._rowsBox.get_theme_node();
        const gap = Math.round(theme.get_length('spacing'));
        let y = 0;
        r.rects = grid._gridRows.map((row, index) => {
            if (index) y += gap;
            y += row.actor.margin_top || 0;
            const top = y;
            y += row.actor.height;
            const bottom = y;
            y += row.actor.margin_bottom || 0;
            return { top, bottom };
        });
        const page = Math.max(0, grid.actor.height - theme.get_padding(0) - theme.get_padding(1));
        const upper = Math.max(page, y);
        const pageChanged = adjustment.page_size !== page, upperChanged = adjustment.upper !== upper;
        adjustment.page_size = page;
        adjustment.upper = upper;
        if (pageChanged) adjustment.emit('notify::page-size');
        if (upperChanged) adjustment.emit('notify::upper');
        adjustment.value = adjustment.value;
    };
    r.flush = () => { for (let i = 0; i < 4; i++) { r.advance(0); r.allocate(); } r.advance(0); };
    r.scrollTo = position => { adjustment.value = position; r.flush(); };
    r.scrollToEnd = () => r.scrollTo(adjustment.upper - adjustment.page_size);
    r.bounds = index => {
        const button = grid._buttons[index];
        assert.ok(button, 'visible row has an unmounted application');
        const rect = r.rects[Math.floor(index / grid._ncols)];
        const overflow = r.measuredHeight * (button.scale_y - 1) / 2;
        return { top: rect.top - adjustment.value - overflow,
            bottom: rect.bottom - adjustment.value + overflow };
    };
    r.assertVisible = index => {
        const bounds = r.bounds(index);
        assert.ok(bounds.top >= -0.01, 'top clipped by ' + -bounds.top + 'px');
        assert.ok(bounds.bottom <= adjustment.page_size + 0.01,
            'bottom clipped by ' + (bounds.bottom - adjustment.page_size) + 'px');
    };
    r.finish = () => {
        grid.destroy(); A.symbol(r, 'releaseAppCatalog')(); A.symbol(r, 'release')(); r.advance(1000);
        assert.equal(adjustment._handlers.size, 0);
        assert.equal(r.timers.size, 0);
        assert.equal(r.modalCount, 0);
        assert.equal(r.stage._handlers.size, 0);
        assert.deepEqual(r.errors, []);
    };
    grid.setAvailWidth(grid.actor.width);
    grid.prepare(); r.flush();
    return r;
}

test('first and last hover highlights fit inside the content clip at four display scales', () => {
    for (const scale of [1, 1.5, 2, 3]) {
        const r = setup({ scale });
        r.grid._buttons[0].emit('enter-event'); r.advance(200); r.assertVisible(0);
        r.grid._buttons[0].emit('leave-event');
        r.scrollToEnd();
        const last = r.grid._buttons.length - 1;
        r.grid._buttons[last].emit('enter-event'); r.advance(200); r.assertVisible(last);
        assert.ok(r.grid._gridRows.at(-1).actor.margin_bottom > 0);
        r.finish();
    }
});

test('viewport updates inspect mounted and visible rows, not every app placeholder', () => {
    const r = setup({ count: 600 });
    const rows = r.grid._gridRows;
    assert.ok(rows.length > 50);
    let rowReads = 0;
    r.grid._gridRows = new Proxy(rows, {
        get(target, property, receiver) {
            if (typeof property === 'string' && /^\d+$/.test(property)) rowReads++;
            return Reflect.get(target, property, receiver);
        }
    });
    r.grid._updateVisibleRows();
    assert.ok(rowReads < 30,
        `a stationary viewport read ${rowReads} of ${rows.length} row placeholders`);
    r.grid._gridRows = rows;
    r.finish();
});

test('a single row reserves both edge margins without an unnecessary scrollbar', () => {
    const r = setup({ count: 1, height: 190 });
    r.grid._buttons[0].emit('enter-event'); r.advance(200); r.assertVisible(0);
    const row = r.grid._gridRows[0].actor;
    assert.ok(row.margin_top > 0 && row.margin_bottom > 0);
    assert.equal(r.adjustment.upper, r.adjustment.page_size);
    r.finish();
});

test('End reveals an incomplete last row and Home returns to the actual scroll origin', () => {
    const r = setup();
    assert.notEqual(r.grid._buttons.length % r.grid._ncols, 0);
    r.grid.focusLast(); r.flush();
    const last = r.grid._buttons.length - 1;
    assert.equal(r.stage.get_key_focus(), r.grid._buttons[last]);
    r.assertVisible(last);
    r.grid._onButtonKeyPress(r.grid._buttons[last], {
        get_key_symbol: () => r.imports.gi.Clutter.KEY_Home, get_state: () => 0
    });
    r.flush();
    assert.equal(r.adjustment.value, 0, 'CSS top padding must not be counted as scrollable space');
    r.assertVisible(0);
    r.finish();
});

test('keyboard reveal uses content-relative coordinates with asymmetric CSS padding', () => {
    const r = setup({ topPadding: 80, bottomPadding: 63, height: 480 });
    const index = r.grid._ncols * 8;
    r.grid._focusButtonAt(index); r.flush();
    r.scrollTo(r.rects[8].top + 6);
    r.grid._ensureButtonVisible(r.grid._buttons[index]); r.flush();
    r.assertVisible(index);
    r.finish();
});

test('a taller measured row preserves edge clearance and re-reveals the focused last app', () => {
    const r = setup({ height: 600 });
    r.grid.focusLast(); r.flush();
    const oldInset = r.grid._gridRows[0].actor.margin_top;
    r.measuredHeight = 320;
    r.grid._rowsBox.emit('style-changed'); r.flush();
    r.assertVisible(r.grid._buttons.length - 1);
    assert.equal(r.grid._rowHeight, 320);
    assert.equal(r.grid._gridRows[0].actor.margin_top, oldInset,
        'unscaled buttons do not need growing zoom clearance');
    assert.equal(r.grid._gridRows.at(-1).actor.margin_bottom, r.grid._gridRows[0].actor.margin_top);
    r.finish();
});

test('shrinking the viewport re-reveals the last focused app after page-size changes', () => {
    const r = setup({ height: 600 });
    r.grid.focusLast(); r.flush();
    r.grid.actor.set_height(270); r.grid._scrollView.set_height(270); r.flush();
    r.assertVisible(r.grid._buttons.length - 1);
    r.finish();
});

test('pointer scrolling is not pulled back to a previously focused row', () => {
    const r = setup();
    r.grid.focusFirst(); r.flush();
    r.scrollToEnd();
    assert.equal(r.adjustment.value, r.adjustment.upper - r.adjustment.page_size);
    assert.equal(r.stage.get_key_focus(), r.grid._buttons[0]);
    assert.ok(r.grid._buttons.filter(Boolean).length < 80, 'virtualization was disabled');
    r.finish();
});

test('rebuilding to one row and an empty result does not retain stale edge rows', () => {
    const r = setup();
    const oldLast = r.grid._gridRows.at(-1).actor;
    r.grid._allApps = r.grid._allApps.slice(0, 1); r.grid._rebuildGrid(); r.flush();
    assert.equal(oldLast.destroyed, true);
    assert.equal(r.grid._gridRows.length, 1);
    assert.ok(r.grid._gridRows[0].actor.margin_bottom > 0);
    const apps = r.grid._allApps;
    r.grid._allApps = []; r.grid._rebuildGrid(); r.flush();
    assert.equal(r.grid._gridRows.length, 0);
    assert.equal(r.grid._buttons.length, 0);
    r.grid._allApps = apps; r.grid._rebuildGrid(); r.flush();
    assert.ok(r.grid._gridRows[0].actor.margin_bottom > 0);
    r.finish();
});

test('the last row stays populated at the scroll limit in a 600-app catalog', () => {
    const r = setup({ count: 600, scale: 2 });
    r.scrollToEnd();
    const lastRow = r.grid._gridRows.at(-1);
    for (let i = lastRow.start; i < lastRow.end; i++) assert.ok(r.grid._buttons[i]);
    assert.ok(r.grid._buttons.filter(Boolean).length < 80);
    r.grid._buttons[599].emit('enter-event'); r.advance(200); r.assertVisible(599);
    r.finish();
});

test('geometry notifications coalesce and pending focus work is cancelled on destroy', () => {
    const r = setup();
    r.grid.focusLast();
    for (let i = 0; i < 30; i++) {
        r.adjustment.emit('notify::upper'); r.adjustment.emit('notify::page-size');
    }
    // One viewport callback, one focus callback, and the selected app animation.
    assert.ok(r.timers.size <= 3, 'geometry notifications created an unbounded callback queue');
    r.finish();
});

test('an application name has two lines before it is cut', () => {
    const calls = [];
    const r = setup({ width: 1330 });
    const label = r.grid._getSampleButton().get_first_child().get_children()[1];
    const text = Object.getPrototypeOf(label.clutter_text), wrap = text.set_line_wrap;
    text.set_line_wrap = value => calls.push(value);
    r.grid._makeButton(r.grid._allApps[0]).destroy();
    text.set_line_wrap = wrap;
    assert.deepEqual(calls, [true]);
    const fs = require('fs'), path = require('path');
    const css = fs.readFileSync(['../stylesheet.css', '../assets/stylesheet.css']
        .map(file => path.join(__dirname, file)).find(file => fs.existsSync(file)), 'utf8');
    const lines = Number(/^\.cmo-app-label \{[^}]*[; ]height: ([0-9.]+)em/m.exec(css)?.[1]) / 2;
    // Noto Sans, the widest line among the usual desktop fonts, needs 1.36em.
    assert.ok(lines >= 1.37 && lines <= 1.5, 'every row reserves the same two lines');
    r.finish();
});

test('an unmapped, never-styled label does not change the columns of a grid opening', () => {
    const r = setup({ width: 1330 });
    const columns = r.grid._ncols, cell = r.grid._cellWidth;
    const label = r.grid._getSampleButton().get_first_child().get_children()[1];
    let rebuilds = 0;
    const rebuild = r.grid._rebuildGrid.bind(r.grid);
    r.grid._rebuildGrid = () => { rebuilds++; rebuild(); };
    // Built while hidden: St reports a label that was never mapped as taller.
    label.get_preferred_height = () => [60, 60];
    label.mapped = false;
    r.grid.setAvailWidth(1330);
    assert.equal(r.grid._ncols, columns);
    assert.equal(r.grid._cellWidth, cell);
    assert.equal(rebuilds, 0, 'an opening rebuilt the prepared rows from an unstyled measurement');
    // Once mapped, a genuinely taller label still widens the cells.
    label.mapped = true;
    r.grid.setAvailWidth(1330);
    assert.equal(r.grid._cellWidth, 180);
    assert.ok(r.grid._ncols < columns);
    r.finish();
});

test('the grid stays quiet while Cinnamon tears the stage down', () => {
    // A restart or a logout destroys the stage without disabling extensions.
    // St drops the scroll bars first, and only then restyles the content.
    const r = setup();
    r.grid.focusFirst(); r.flush();
    r.grid._scrollView.get_vscroll_bar = () => null;
    r.grid._rowsBox.emit('style-changed');
    assert.equal(r.grid._viewportIdleId || 0, 0, 'work was queued for a stage that is going away');
    r.flush();
});

console.log(`Grid geometry regressions: ${failed ? 'FAIL' : 'PASS'} (${passed} passed, ${failed} failed; simulated StViewport geometry)`);
if (failed) process.exitCode = 1;
