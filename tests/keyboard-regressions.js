#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const A = require('./access');
const { createRuntime } = require('./runtime-harness');
let passed = 0;
function test(name, callback) { callback(); passed++; console.log('PASS ' + name); }

function openOverview() {
    const r = createRuntime();
    r.modules.extension.enable(); r.main.overview.toggle(); r.advance(600);
    const overview = A.overview(r);
    const text = overview.searchEntry.clutter_text;
    const clutter = r.imports.gi.Clutter;
    return Object.assign(r, { overview, text, clutter,
        // get_key_unicode returns a GI gunichar: a string, or '' for no text.
        event(key, character = '', state = 0, type = clutter.EventType.KEY_PRESS, time = 100) {
            return { type: () => type,
                get_key_symbol: () => clutter['KEY_' + key] ?? 0x01000000,
                get_key_unicode: () => character, get_state: () => state,
                get_key_code: () => 9, get_time: () => time, get_flags: () => 0,
                get_source() { return this.source ?? null; }, set_source(actor) { this.source = actor; } };
        },
        press(key, character = '', state = 0) {
            return r.stage.emit('key-press-event', this.event(key, character, state));
        },
        // Real Clutter delivery traverses captured-event before the focused
        // actor/stage key-press bubble. Cinnamon's own modal stage handler also
        // lives in that routing path, so Escape regressions must exercise both
        // phases instead of calling key-press-event directly.
        dispatch(key, character = '', state = 0) {
            const event = this.event(key, character, state);
            const captured = r.stage.emit('captured-event', event);
            if (captured === true || captured === clutter.EVENT_STOP)
                return true;
            return r.stage.emit('key-press-event', event);
        },
        // Exercise one complete native key cycle. A captured key press may
        // change focus before the corresponding release is delivered. That is
        // exactly what exposed alpha50's Search(Windows) -> Escape regression:
        // the release landed on WorkspacesView, whose legacy release handler
        // interpreted it as a second close request.
        dispatchCycle(key, character = '', state = 0) {
            const pressEvent = this.event(key, character, state, clutter.EventType.KEY_PRESS, 100);
            const capturedPress = r.stage.emit('captured-event', pressEvent);
            if (!(capturedPress === true || capturedPress === clutter.EVENT_STOP)) {
                const focus = r.stage.get_key_focus();
                const focusedHandled = focus && focus !== r.stage
                    ? focus.emit('key-press-event', pressEvent)
                    : false;
                if (!(focusedHandled === true || focusedHandled === clutter.EVENT_STOP))
                    r.stage.emit('key-press-event', pressEvent);
            }

            const releaseEvent = this.event(key, '', state, clutter.EventType.KEY_RELEASE, 120);
            const capturedRelease = r.stage.emit('captured-event', releaseEvent);
            if (!(capturedRelease === true || capturedRelease === clutter.EVENT_STOP)) {
                const releaseFocus = r.stage.get_key_focus();
                if (releaseFocus && releaseFocus !== r.stage)
                    releaseFocus.emit('key-release-event', releaseEvent);
                r.stage.emit('key-release-event', releaseEvent);
            }
            return true;
        },
        finish() {
            r.modules.extension.disable(); r.advance(1000);
            assert.equal(r.timers.size, 0);
            assert.equal(r.modalCount, 0);
            assert.equal(r.stage._handlers.size, 0);
            assert.deepEqual(r.errors, []);
        }
    });
}

test('modifier presses without text preserve focus and allow navigation and subsequent typing', () => {
    const r = openOverview();
    const focus = r.stage.get_key_focus();
    assert.notEqual(focus, r.text);
    for (const key of ['Alt_L','Alt_R','Shift_L','Shift_R','Control_L','Control_R',
        'Super_L','Super_R','Caps_Lock','ISO_Level3_Shift','F1','F10']) {
        // A modifier's initial key press need not include its own state mask.
        assert.equal(r.press(key), false, key);
        assert.equal(r.stage.get_key_focus(), focus, key + ' stole focus');
        assert.equal(r.text.get_text(), '', key + ' inserted text');
        assert.equal(A.keyboard(r.overview)._searchCaretIdleId, 0, key + ' scheduled text work');
    }
    assert.equal(r.press('Menu'), true, 'Menu is a handled window-context shortcut');
    assert.equal(r.stage.get_key_focus(), focus, 'Menu must not steal focus on an empty workspace');
    assert.equal(r.text.get_text(), '', 'Menu must not insert search text');
    const masks = r.clutter.ModifierType;
    for (const mask of [masks.CONTROL_MASK, masks.MOD1_MASK, masks.MOD4_MASK, masks.SUPER_MASK]) {
        assert.equal(r.stage.emit('captured-event', r.event('Tab', '\t', mask)), false);
        assert.equal(r.overview._viewMode, 'workspaces');
        assert.equal(r.stage.get_key_focus(), focus);
    }
    assert.equal(r.stage.emit('captured-event', r.event('Tab', '\t')), true);
    r.advance(300);
    assert.equal(r.overview._viewMode, 'apps');
    assert.equal(r.stage.emit('captured-event', r.event('ISO_Left_Tab', '\t', r.clutter.ModifierType.SHIFT_MASK)), true);
    r.advance(300);
    assert.equal(r.overview._viewMode, 'workspaces');
    assert.equal(r.press('a', 'a'), true);
    assert.equal(r.text.get_text(), 'a');
    assert.equal(r.stage.get_key_focus(), r.text);
    r.finish();
});

test('empty, NUL and control characters never enter search from an application surface', () => {
    const r = openOverview();
    r.overview.showAppGrid(); r.advance(300);
    const focus = r.overview.appGrid.actor;
    focus.grab_key_focus();
    for (const [key, character] of [['Alt_L', ''], ['Alt_L', '\0'], ['Return', '\r'],
        ['KP_Enter', '\n'], ['Delete', '\x7f'], ['Tab', '\t'], ['unknown', '\x1b'],
        ['unknown', '\x85'], ['unknown', '\u2028'], ['unknown', '\u2029']]) {
        assert.equal(r.press(key, character), false, JSON.stringify({key, character}));
        assert.equal(r.stage.get_key_focus(), focus);
        assert.equal(r.text.get_text(), '');
    }
    r.finish();
});

test('Ctrl, Alt and Super shortcuts cannot append to or erase a query from result focus', () => {
    const r = openOverview();
    r.overview.searchEntry.set_text('á🙂'); r.advance(300);
    const focus = r.overview.searchResultsPanel.actor;
    focus.grab_key_focus();
    const masks = r.clutter.ModifierType;
    for (const mask of [masks.CONTROL_MASK, masks.MOD1_MASK, masks.MOD4_MASK, masks.SUPER_MASK]) {
        assert.equal(r.press('a', 'a', mask), false);
        assert.equal(r.press('BackSpace', '\b', mask), false);
        assert.equal(r.stage.get_key_focus(), focus);
        assert.equal(r.text.get_text(), 'á🙂');
    }
    assert.equal(r.press('BackSpace', '\b'), true);
    assert.equal(r.text.get_text(), 'á', 'plain Backspace removes one Unicode character');
    assert.equal(r.stage.get_key_focus(), r.text);
    r.finish();
});

test('printable Unicode, Shift and AltGr start search once and preserve native caret ordering', () => {
    for (const [character, modifier] of [['a', null], ['á', null], ['🙂', null],
        ['中', null], ['A', 'SHIFT_MASK'], ['€', 'MOD5_MASK']]) {
        const r = openOverview();
        assert.equal(r.press('printable', character, r.clutter.ModifierType[modifier] || 0), true);
        assert.equal(r.text.get_text(), character);
        assert.equal(r.stage.get_key_focus(), r.text);
        assert.equal(r.overview._searchViewPending, true);
        r.advance(99);
        assert.equal(r.overview._viewMode, 'workspaces');
        r.advance(2);
        assert.equal(r.overview._viewMode, 'search');
        r.advance(99);
        const length = Array.from(character).length;
        for (const position of [r.text.cursor_position, r.text.selection_bound])
            assert.ok(position === -1 || position >= 0 && position <= length);
        r.finish();
    }
});

test('a leading dead key gives native text input focus without inserting a fake accent', () => {
    for (const [origin, key, composed] of [
        ['workspaces', 'dead_acute', 'á'],
        ['apps', 'dead_tilde', 'ã'],
        ['workspaces', 'Multi_key', 'ç']
    ]) {
        const r = openOverview();
        if (origin === 'apps') {
            r.overview.showAppGrid();
            r.advance(300);
            r.overview.appGrid.actor.grab_key_focus();
        }
        assert.notEqual(r.stage.get_key_focus(), r.text);
        let forwarded = 0;
        r.text.connect('key-press-event', (_actor, event) => {
            if (event.get_key_symbol() === r.clutter['KEY_' + key])
                forwarded++;
            return false;
        });
        assert.equal(r.dispatch(key), true);
        assert.equal(forwarded, 1, 'the first compose key must reach native text exactly once');
        assert.equal(r.stage.get_key_focus(), r.text);
        assert.equal(r.text.get_text(), '', 'composition must stay with Clutter.Text');
        assert.equal(r.overview.searchEntry.get_hint_actor().visible, false,
            'placeholder must not overlap native preedit text');
        assert.equal(r.overview._viewMode, origin);

        // The native input method commits the completed sequence to the text
        // actor; the extension must then follow its normal search transition.
        r.text.insert_unichar(composed);
        r.advance(101);
        assert.equal(r.text.get_text(), composed);
        assert.equal(r.overview._viewMode, 'search');
        r.finish();
    }
});

test('cancelled dead-key composition restores the search placeholder', () => {
    const r = openOverview();
    const hint = r.overview.searchEntry.get_hint_actor();
    assert.equal(hint.visible, true);
    r.dispatchCycle('dead_acute');
    assert.equal(hint.visible, false);
    r.dispatchCycle('Tab', '\t');
    assert.equal(A.keyboard(r.overview)._composePending, false);
    assert.equal(hint.visible, true);
    r.finish();
});

test('shortcut-modified dead keys do not steal Overview focus', () => {
    const r = openOverview();
    const focus = r.stage.get_key_focus();
    for (const mask of [r.clutter.ModifierType.CONTROL_MASK,
        r.clutter.ModifierType.MOD1_MASK, r.clutter.ModifierType.SUPER_MASK]) {
        assert.equal(r.dispatch('dead_acute', '', mask), false);
        assert.equal(r.stage.get_key_focus(), focus);
    }
    r.finish();
});

test('dead key plus Space commits through text input instead of closing Overview', () => {
    for (const key of ['dead_acute', 'dead_tilde']) {
        const r = openOverview();
        let spacesToText = 0;
        r.text.connect('key-press-event', (_actor, event) => {
            if (event.get_key_symbol() === r.clutter.KEY_space)
                spacesToText++;
            return false;
        });
        r.dispatchCycle(key);
        assert.equal(A.keyboard(r.overview)._composePending, true);
        // Reproduce a focus handoff between the two physical key presses.
        r.overview.workspacesView.actor.grab_key_focus();
        r.dispatchCycle('space', ' ');
        assert.equal(spacesToText, 1, 'Space must reach Clutter.Text exactly once');
        assert.equal(r.overview._shown, true);
        assert.equal(A.keyboard(r.overview)._composePending, false);
        r.finish();
    }
});

test('uncomposed Space retains its workspace activation behavior', () => {
    const r = openOverview();
    r.dispatchCycle('space', ' ');
    assert.equal(r.overview._shown, false);
    r.finish();
});

test('keys typed in a burst belong to the text before Search is on screen', () => {
    // The view follows the text a moment later. A space of a quickly typed
    // phrase opened the selected window and lost the text; so did Enter.
    for (const [key, character] of [['space', ' '], ['Return', '\r'], ['KP_Enter', '\r'], ['Left', ''], ['Right', '']]) {
        const r = openOverview(), o = r.overview;
        r.dispatchCycle('a', 'a');
        r.text.set_text('ar');
        assert.equal(o._viewMode, 'workspaces', 'Search is still pending');
        assert.equal(o._searchViewPending, true);
        const handled = r.text.emit('key-press-event', r.event(key, character));
        assert.equal(handled, false, key + ' must reach the text');
        assert.equal(o._shown, true, key + ' must not leave Overview');
        assert.equal(r.stage.get_key_focus(), r.text, key + ' must not take focus from the text');
        r.advance(1000);
        assert.equal(o._viewMode, 'search');
        r.finish();
    }
});

// An input method that answers later, as IBus does. deliver() routes a key as
// Clutter does; leave() sends back, flagged, the oldest key it did not use.
// Such a key still names the actor it was first delivered to, even when that
// one is gone by then.
function withInputMethod(r) {
    const keys = [];
    r.text.inputMethod = event => keys.push(event);
    const deliver = event => {
        const target = event.get_source() ?? r.stage.get_key_focus();
        assert.ok(!target?.destroyed, 'a key must not name a destroyed actor');
        event.set_source(target);
        if (r.stage.emit('captured-event', event) === true) return;
        if (target && target !== r.stage && target.event(event, false)) return;
        r.stage.emit('key-press-event', event);
    };
    return { keys, deliver,
        type(key, character = '') { deliver(r.event(key, character)); },
        take() { return keys.shift(); },
        leave() { const event = keys.shift(); deliver({...event, get_flags: () => 3}); } };
}

test('the first letter typed on a view goes through the input method', () => {
    for (const origin of ['workspaces', 'apps']) {
        const r = openOverview(), im = withInputMethod(r);
        if (origin === 'apps') { r.overview.showAppGrid(); r.advance(300); }
        im.type('a', 'a');
        assert.equal(im.keys.length, 1, 'the input method sees the first letter once');
        assert.equal(r.text.get_text(), '', 'and it is not inserted beside the composition');
        assert.equal(r.stage.get_key_focus(), r.text);
        im.take(); r.text.set_preedit('a');
        im.type('r', 'r');
        assert.equal(im.keys.length, 1);
        im.take(); r.text.set_preedit(''); r.text.insert_unichar('\u3042');
        r.advance(1000);
        assert.equal(r.text.get_text(), '\u3042');
        assert.equal(r.overview._viewMode, 'search');
        r.finish();
    }
});

test('a first letter the input method leaves alone is typed once', () => {
    for (const origin of ['workspaces', 'apps']) {
        const r = openOverview(), im = withInputMethod(r);
        if (origin === 'apps') { r.overview.showAppGrid(); r.advance(300); }
        im.type('a', 'a'); im.type('r', 'r');
        im.leave();
        assert.equal(r.text.get_text(), 'a');
        im.leave();
        assert.equal(im.keys.length, 0, 'it does not go to the input method again');
        assert.equal(r.text.get_text(), 'ar');
        r.advance(1000);
        assert.equal(r.overview._viewMode, 'search');
        r.finish();
    }
});

test('a letter typed through a result menu survives the menu and its items', () => {
    for (const [key, character] of [['q', 'q'], ['dead_acute', '']]) {
        const r = openOverview(), im = withInputMethod(r);
        r.text.set_text('ar'); r.advance(1000);
        const item = new r.Actor();
        r.overview._group.add_actor(item);
        const event = r.event(key, character);
        event.set_source(item);
        assert.equal(A.keyboard(r.overview).typeThroughMenu(event, () => item.destroy()), true);
        assert.equal(im.keys.length, 1);
        im.leave();
        assert.equal(r.text.get_text(), 'ar' + character);
        assert.equal(r.stage.get_key_focus(), r.text);
        r.finish();
    }
});

test('keys typed before the input method answers keep their order', () => {
    const r = openOverview(), im = withInputMethod(r);
    let activated = '';
    r.text.connect('activate', () => { activated = r.text.get_text(); });
    im.type('a', 'a');
    im.type('space', ' ');
    im.type('Left');
    assert.equal(r.overview._shown, true, 'a Space on its heels must not open a window');
    assert.equal(r.stage.get_key_focus(), r.text, 'nor may an arrow take the focus');
    assert.equal(im.keys.length, 3);
    im.leave(); im.leave();
    assert.equal(r.text.get_text(), 'a ');
    assert.equal(r.overview._shown, true);
    im.leave();
    assert.equal(r.stage.get_key_focus(), r.text);
    r.advance(1000);
    assert.equal(r.overview._viewMode, 'search');
    r.finish();
});

test('keys belong to the input method while it is composing', () => {
    for (const committed of ['', 'ar']) {
        const r = openOverview(), im = withInputMethod(r), o = r.overview;
        A.keyboard(o)._focusSearchEntry();
        if (committed) { r.text.set_text(committed); r.advance(1000); }
        const view = o._viewMode, selected = o.searchResultsPanel?._selectedIndex;
        r.text.set_preedit('fi');
        for (const [key, character] of [['Down', ''], ['Up', ''], ['Page_Down', ''], ['Left', ''],
            ['Tab', '\t'], ['space', ' '], ['Return', '\r'], ['Escape', '\x1b']]) {
            im.type(key, character);
            assert.equal(im.keys.length, 1, key + ' must reach the input method');
            im.take();
            assert.equal(o._shown, true, key);
            assert.equal(o._viewMode, view, key);
            assert.equal(r.text.get_text(), committed, key);
            assert.equal(o.searchResultsPanel?._selectedIndex, selected, key + ' must not move the selection');
            assert.equal(r.stage.get_key_focus(), r.text, key);
        }
        // Escape cancelled the composition: the next one is ours again.
        r.text.set_preedit('');
        im.type('Escape', '\x1b');
        while (im.keys.length) im.leave();
        assert.equal(r.text.get_text(), '');
        assert.equal(o._viewMode, 'workspaces');
        r.finish();
    }
});

test('Escape the input method does not want still leaves Search', () => {
    const r = openOverview(), im = withInputMethod(r), o = r.overview;
    r.text.set_text('ar'); A.keyboard(o)._focusSearchEntry(); r.advance(1000);
    assert.equal(o._viewMode, 'search');
    r.text.set_preedit('f');
    im.type('Escape', '\x1b');
    im.leave();
    assert.equal(o._viewMode, 'workspaces');
    assert.equal(o._shown, true);
    r.finish();
});

test('the hint does not show through the text being composed', () => {
    const r = openOverview(), im = withInputMethod(r);
    const hint = r.overview.searchEntry.get_hint_actor();
    assert.equal(hint.visible, true);
    im.type('a', 'a'); im.take();
    r.text.set_preedit('a'); r.advance(50);
    assert.equal(hint.visible, false);
    im.type('Down'); im.take(); r.advance(50);
    assert.equal(hint.visible, false, 'a key used by the input method does not bring it back');
    r.text.set_preedit(''); r.advance(50);
    assert.equal(hint.visible, true, 'it returns when the composition is cancelled');
    r.finish();
});

test('captured Escape restores Search origin before any modal close can run', () => {
    for (const origin of ['workspaces', 'apps']) {
        const r = openOverview();
        if (origin === 'apps') {
            r.overview.showAppGrid();
            r.advance(300);
            assert.equal(r.overview._viewMode, 'apps');
        }

        assert.equal(r.press('a', 'a'), true);
        r.advance(101);
        assert.equal(r.overview._viewMode, 'search');
        assert.equal(r.overview._viewBeforeSearch, origin);
        assert.equal(r.text.get_text(), 'a');

        assert.equal(r.dispatch('Escape'), true);
        assert.equal(r.overview._shown, true,
            'captured Escape from Search must never close the Overview');
        assert.equal(r.overview._viewMode, origin);
        assert.equal(r.text.get_text(), '');
        assert.equal(r.overview._searchViewPending, false);
        assert.equal(r.overview.searchResultsPanel.actor.visible, false);
        r.advance(300);
        assert.equal(r.overview._viewMode, origin,
            'late search callbacks must not reopen Search after Escape');

        if (origin === 'apps') {
            assert.equal(r.dispatch('Escape'), true);
            assert.equal(r.overview._shown, true,
                'Escape from Apps returns to Windows instead of closing');
            assert.equal(r.overview._viewMode, 'workspaces');
        }

        assert.equal(r.dispatch('Escape'), true);
        r.advance(400);
        assert.equal(r.overview._shown, false,
            'Escape from Windows/Workspaces closes Overview');
        r.finish();
    }
});

test('full Escape key cycle from Windows-origin Search returns to Windows and release cannot close Overview', () => {
    const r = openOverview();

    // Use the complete focused-actor path for the first printable key. This
    // reproduces the real WorkspacesView key state that the stage-only alpha50
    // regression never exercised.
    r.dispatchCycle('a', 'a');
    assert.equal(r.text.get_text(), 'a');
    r.advance(101);
    assert.equal(r.overview._viewMode, 'search');
    assert.equal(r.overview._viewBeforeSearch, 'workspaces');

    r.dispatchCycle('Escape');
    assert.equal(r.overview._shown, true,
        'the Escape release must not turn Search -> Windows into Search -> desktop');
    assert.equal(r.overview._hideInProgress, false);
    assert.equal(r.overview._viewMode, 'workspaces');
    assert.equal(r.text.get_text(), '');
    r.advance(300);
    assert.equal(r.overview._shown, true);

    // A new Escape key cycle from Windows still closes normally.
    r.dispatchCycle('Escape');
    r.advance(400);
    assert.equal(r.overview._shown, false);
    r.finish();
});

test('captured Escape from Apps returns to Windows without closing Overview', () => {
    const r = openOverview();
    r.overview.showAppGrid();
    r.advance(300);
    assert.equal(r.overview._viewMode, 'apps');

    assert.equal(r.dispatch('Escape'), true);
    assert.equal(r.overview._shown, true);
    assert.equal(r.overview._viewMode, 'workspaces');

    assert.equal(r.dispatch('Escape'), true);
    r.advance(400);
    assert.equal(r.overview._shown, false);
    r.finish();
});

test('Escape during the first-search readiness window cancels the query without ever entering Search', () => {
    for (const origin of ['workspaces', 'apps']) {
        const r = openOverview();
        if (origin === 'apps') {
            r.overview.showAppGrid();
            r.advance(300);
        }
        assert.equal(r.press('a', 'a'), true);
        assert.equal(r.overview._searchViewPending, true);
        r.advance(40);
        assert.equal(r.overview._viewMode, origin);
        assert.equal(r.dispatch('Escape'), true);
        assert.equal(r.overview._shown, true);
        assert.equal(r.overview._viewMode, origin);
        assert.equal(r.overview._searchViewPending, false);
        assert.equal(r.text.get_text(), '');
        r.advance(300);
        assert.equal(r.overview._viewMode, origin);
        assert.equal(r.overview.searchResultsPanel.actor.visible, false);
        r.finish();
    }
});

test('focused search keeps editing and composition in the native text actor', () => {
    const r = openOverview();
    assert.equal(r.press('a', 'a'), true); r.advance(300);
    for (const [key, character] of [['Alt_L', ''], ['Shift_L', ''], ['Control_L', ''], ['printable', 'é']]) {
        assert.equal(r.press(key, character), false);
        assert.equal(r.text.get_text(), 'a', 'stage must not insert a second time');
        assert.equal(r.stage.get_key_focus(), r.text);
    }
    r.text.insert_unichar('é'); r.advance(300);
    assert.equal(r.text.get_text(), 'aé');
    r.finish();
});

test('empty Backspace and malformed key text do not capture workspace focus', () => {
    const r = openOverview();
    const focus = r.stage.get_key_focus();
    assert.equal(r.press('BackSpace', '\b'), false);
    for (const value of ['ab', '\ud800', '\udfff', 0, 97, null, undefined]) {
        assert.equal(r.press('unknown', value), false);
        assert.equal(r.stage.get_key_focus(), focus);
        assert.equal(r.text.get_text(), '');
    }
    r.finish();
});

test('modified navigation preserves native shortcuts in entry, grid and results', () => {
    const { openCatalog } = require('./performance-fixture');
    const r = openCatalog(10), overview = r.overview;
    const clutter = r.imports.gi.Clutter, masks = clutter.ModifierType;
    const modifiers = [masks.CONTROL_MASK, masks.MOD1_MASK, masks.MOD4_MASK, masks.SUPER_MASK];
    const event = (key, mask) => ({ get_key_symbol: () => clutter['KEY_' + key], get_state: () => mask });
    overview.showAppGrid(); r.advance(300);
    const grid = overview.appGrid, first = grid._buttons.find(Boolean);
    let activated = 0; first._overviewActivate = () => { activated++; };
    const focus = r.stage.get_key_focus();
    for (const mask of modifiers) {
        for (const key of ['Down', 'Up', 'Return', 'space'])
            assert.equal(grid._onButtonKeyPress(first, event(key, mask)), false);
        assert.equal(overview._onSearchEntryKeyPress(overview.searchEntry, event('Down', mask)), false);
        assert.equal(r.stage.get_key_focus(), focus);
    }
    assert.equal(activated, 0);
    overview._focusSearchEntry(); overview.searchEntry.set_text('application'); r.advance(170);
    const panel = overview.searchResultsPanel, selected = panel._selectedResult;
    assert.ok(panel._resultButtons.length > 1);
    for (const mask of modifiers) {
        assert.equal(overview._onSearchEntryKeyPress(overview.searchEntry, event('Down', mask)), false);
        assert.equal(panel._onResultKeyPress(panel._resultButtons[0], event('Down', mask)), false);
        assert.equal(panel._selectedResult, selected);
    }
    assert.equal(overview._onSearchEntryKeyPress(overview.searchEntry, event('Down', 0)), true);
    assert.notEqual(panel._selectedResult, selected);
    r.finish();
});

test('Cinnamon 6.8 layers Overview below popups and routes both forms of its native binding', () => {
    const r = createRuntime({version: '6.8.4'});
    const {Clutter, Cinnamon, Meta} = r.imports.gi;
    const mode = 2, action = 97;
    Cinnamon.ActionMode = {OVERVIEW: mode};
    Meta.KeyBindingAction.TOGGLE_WINDOW_SELECTION = action;
    r.main.switcherGroup = new r.Actor();
    const nativePush = r.main.pushModal;
    let dismiss;
    r.main.pushModal = (actor, timestamp, options, modalMode, onDismiss) => {
        assert.equal(modalMode, mode);
        dismiss = onDismiss;
        return nativePush(actor, timestamp, options);
    };
    r.shell.display.get_keybinding_action = (code, state) =>
        (code === 133 && state === 0) || (code === 74 && state === 4) ? action : 0;
    let event = null;
    Clutter.get_current_event = () => event;
    r.modules.extension.enable();
    const [root] = r.main.switcherGroup.children;
    assert.equal(r.shell.overlay_group.children.length, 0);
    assert.ok(root);

    r.main.overview.toggle();
    r.advance(200);
    event = {type: () => Clutter.EventType.KEY_RELEASE, get_key_code: () => 133, get_state: () => 64};
    r.main.overview.hide();
    assert.equal(root._delegate._viewMode, 'apps');
    event = {type: () => Clutter.EventType.KEY_PRESS, get_key_code: () => 74, get_state: () => 4};
    r.main.overview.hide();
    assert.equal(root._delegate._viewMode, 'workspaces');
    r.main.overview.hide();
    r.advance(600);
    assert.equal(r.main.overview.visible, false);
    assert.equal(r.modalCount, 0);

    event = null;
    r.main.overview.toggle();
    dismiss();
    r.advance(600);
    assert.equal(r.main.overview.visible, false);
    assert.equal(r.modalCount, 0);
    r.modules.extension.disable();
    assert.equal(r.main.switcherGroup.children.length, 0);
    assert.deepEqual(r.errors, []);
});

test('Cinnamon 6.6.9 double Super opens Applications: ActionMode without TOGGLE_WINDOW_SELECTION', () => {
    // 6.6.9 already exposes Cinnamon.ActionMode but binds Overview to
    // switch-to-workspace-down (WORKSPACE_DOWN, Super_L). Keying the native
    // action on ActionMode turned the second press into a close.
    const r = createRuntime();
    const {Clutter, Cinnamon, Meta} = r.imports.gi;
    Cinnamon.ActionMode = {OVERVIEW: 2};
    delete Meta.KeyBindingAction.TOGGLE_WINDOW_SELECTION;
    const superL = 133, workspaceDown = Meta.KeyBindingAction.WORKSPACE_DOWN;
    r.shell.display.get_keybinding_action = (code) => code === superL ? workspaceDown : 0;
    let event = null;
    Clutter.get_current_event = () => event;
    r.modules.extension.enable();
    const press = {type: () => Clutter.EventType.KEY_PRESS, get_key_code: () => superL, get_state: () => 0};

    r.main.overview.toggle();               // first Super (desktop, not modal yet)
    r.advance(180);
    event = press;
    r.main.overview.hide();                 // second Super while modal, within 500 ms
    event = null;
    const overview = A.overview(r);
    assert.equal(r.main.overview.visible, true, 'the second press must not close');
    assert.equal(overview._viewMode, 'apps');
    r.advance(800);
    event = press;
    r.main.overview.hide();                 // Super from Apps backs out to Windows
    event = null;
    assert.equal(overview._viewMode, 'workspaces');
    assert.equal(r.main.overview.visible, true);
    r.advance(800);
    event = press;
    r.main.overview.hide();                 // a later single press closes
    event = null;
    r.advance(800);
    assert.equal(r.main.overview.visible, false);
    assert.equal(r.modalCount, 0);
    r.modules.extension.disable();
    assert.deepEqual(r.errors, []);
});

console.log(`Keyboard regressions: PASS (${passed} scenarios; GI string-valued key events)`);
