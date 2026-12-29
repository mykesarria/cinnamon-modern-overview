#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const A = require('./access');
const { createRuntime } = require('./runtime-harness');
let passed = 0;
function test(name, callback) { callback(); passed++; console.log('PASS ' + name); }

function createSearchRuntime() {
    const r = createRuntime();
    r.modules.extension.enable(); r.main.overview.toggle(); r.advance(600);
    const overview = A.overview(r);
    overview.showAppGrid(); r.advance(300);
    const text = overview.searchEntry.clutter_text;
    let bufferChange = false;
    const writes = [];
    for (const method of ['set_selection', 'set_cursor_position', 'set_selection_bound']) {
        const original = text[method].bind(text);
        text[method] = (...args) => { writes.push({ bufferChange, method }); original(...args); };
    }
    return Object.assign(r, { overview, text, writes,
        // ClutterTextBuffer's RUN_FIRST notification can emit text-changed
        // before ClutterText applies the cursor/selection insertion delta.
        // Model that order instead of treating text-changed as a final state.
        edit(position, removed, inserted = '') {
            const chars = Array.from(text.text), added = Array.from(inserted);
            chars.splice(position, removed, ...added);
            text.text = chars.join('');
            bufferChange = true;
            text.emit('text-changed');
            for (const key of ['cursor_position', 'selection_bound']) {
                if (text[key] >= 0) {
                    if (removed && position < text[key]) text[key] -= removed;
                    if (added.length && position <= text[key]) text[key] += added.length;
                }
            }
            bufferChange = false;
        },
        finish() {
            r.modules.extension.disable(); r.advance(1000);
            assert.equal(r.timers.size, 0);
            assert.deepEqual(r.errors, []);
        }
    });
}

test('text insertion preserves native end-of-buffer positions without double advancement', () => {
    const r = createSearchRuntime();
    r.text.text = ''; r.text.cursor_position = r.text.selection_bound = -1;
    r.edit(0, 0, 'á🙂');
    assert.equal(r.text.cursor_position, -1);
    r.advance(0);
    assert.equal(r.writes.some(write => write.bufferChange), false);
    assert.equal(r.text.cursor_position, -1);
    r.finish();
});

test('deleting text does not clamp the caret before the native deletion delta', () => {
    const r = createSearchRuntime();
    r.text.text = 'abcdef'; r.text.cursor_position = r.text.selection_bound = 6;
    r.edit(0, 5);
    assert.equal(r.text.cursor_position, 1);
    assert.equal(r.text.selection_bound, 1);
    r.advance(0);
    assert.equal(r.writes.some(write => write.bufferChange), false);
    r.finish();
});

test('caret repair coalesces and is cancelled when the search actor is destroyed', () => {
    const r = createSearchRuntime();
    r.text.text = 'á🙂';
    r.text.cursor_position = 99; r.text.selection_bound = -4;
    r.text.emit('text-changed'); r.text.emit('text-changed');
    assert.equal(r.writes.length, 0);
    r.advance(0);
    assert.equal(r.text.cursor_position, -1);
    assert.equal(r.text.selection_bound, -1);
    r.text.emit('text-changed');
    r.modules.extension.disable();
    const count = r.writes.length;
    r.advance(1000);
    assert.equal(r.writes.length, count, 'late caret writes after actor destruction');
    assert.equal(r.timers.size, 0);
    assert.deepEqual(r.errors, []);
});

console.log(`Caret regressions: PASS (${passed} scenarios; simulated Clutter signal ordering)`);
