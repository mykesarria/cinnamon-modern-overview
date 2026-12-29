#!/usr/bin/env node
'use strict';
const assert = require('assert/strict');
const A = require('./access');
const { createRuntime: baseRuntime } = require('./runtime-harness');
// Preserve explicit historical timings for the existing interruption/boundary scenarios.
const legacyTimes = { 'overview-opening-time': 280, 'overview-closing-time': 260 };
function createRuntime(options = {}) { return baseRuntime({...options, extensionSettings: {...legacyTimes, ...options.extensionSettings}}); }
const { openWindows: baseWindows, configureWindows } = require('./fluidity-fixture');
function openWindows(count, workspaces, root) { return baseWindows(count, workspaces, root, legacyTimes); }
let passed = 0, failed = 0;
function test(name, callback) {
    try { callback(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}
function finish(r) {
    r.modules.extension.disable();
    r.advance(1000);
    while (r.io.length) r.io.shift()();
    assert.equal(r.timers.size, 0);
    assert.equal(r.modalCount, 0);
    assert.equal(r.stage._handlers.size, 0);
    assert.deepEqual(r.errors, []);
}

function createWorkspaceRuntime(count = 3, options = {}) {
    const r = createRuntime(options);
    let activeIndex = 0;
    const workspaces = Array.from({ length: count }, (_, index) =>
        Object.assign(new r.Emitter(), {
            index: () => index,
            list_windows: () => [],
            get_neighbor(direction) {
                return workspaces[Math.max(0, Math.min(count - 1, index + direction))];
            },
            activate() {
                const from = activeIndex;
                activeIndex = index;
                r.shell.window_manager.emit('switch-workspace', from, index, 0);
            }
        }));
    Object.assign(r.shell.workspace_manager, {
        n_workspaces: count,
        get_active_workspace_index: () => activeIndex,
        get_active_workspace: () => workspaces[activeIndex],
        get_workspace_by_index: index => workspaces[index]
    });
    r.modules.extension.enable();
    r.main.overview.toggle();
    r.advance(Math.max(600, 300 * (options.slowDownFactor ?? 1) + 100));
    return Object.assign(r, {
        overview: A.overview(r),
        workspaces
    });
}

test('Apps first mapped frame leaves the live desktop intact while backdrop and chrome begin their fade', () => {
    const r = createRuntime();
    r.modules.extension.enable();
    const overview = A.overview(r);
    assert.equal(overview._group.opacity, 0,
        'a closed Overview remains invisible before activation');

    let mapped = null;
    const show = overview._group.show.bind(overview._group);
    overview._group.show = () => {
        mapped = {
            root: overview._group.opacity,
            background: overview._background.opacity,
            shade: overview._backgroundShade.opacity,
            apps: overview.appGrid.actor.opacity,
            search: overview.searchEntry.opacity,
            switcher: overview._viewSwitcher.opacity
        };
        show();
    };

    r.main.overview.toggleAppsLauncher();
    assert.deepEqual(mapped, {
        root: 255,
        background: 0,
        shade: 255,
        apps: 0,
        search: 0,
        switcher: 0
    }, 'Apps maps only after every visible child is staged for one continuous fade');
    assert.equal(overview._group.transitions.length, 0,
        'the root container must never crossfade against the live desktop');
    assert.ok(overview._background.transitions.length > 0,
        'the complete wallpaper+tint actor should own the Apps fade-in');
    assert.equal(overview._background.offscreen_redirect, undefined,
        'the backdrop must retain native redirect policy; forcing a cache showed no gain');
    assert.equal(overview._backgroundShade.offscreen_redirect, undefined,
        'the child shade must not allocate a second full-screen offscreen cache');
    r.advance(400);
    assert.equal(overview._background.opacity, 255);
    finish(r);
});

test('empty-desktop visibility changes animate the controls without tweening the desktop layers', () => {
    const r = createRuntime();
    r.modules.extension.enable();
    const overview = A.overview(r);
    r.main.overview.toggle();
    const staticLayers = [overview._background, overview._backgroundShade, overview.workspacesView.actor];
    function checkLayers() {
        for (const actor of staticLayers) {
            assert.equal(actor.opacity, 255);
            assert.equal(actor.transitions.length, 0);
        }
        assert.equal(overview.workspacesView.actor.translation_y, 0);
        assert.equal(r.shell.window_group.visible, true);
    }
    checkLayers();
    assert.equal(overview.searchEntry.get_transition('opacity').get_duration(), 260);
    r.advance(400);
    overview.hide();
    checkLayers();
    assert.equal(overview._viewSwitcher.get_transition('opacity').get_duration(), 210);
    r.advance(50);
    r.main.overview.show();
    checkLayers();
    r.advance(400);
    assert.equal(overview.visible, true);
    finish(r);
});

test('reopening Apps mid-close continues foreground alpha instead of snapping it', () => {
    const r = createRuntime();
    r.modules.extension.enable();
    r.main.overview.toggleAppsLauncher();
    r.advance(400);
    const overview = A.overview(r);
    overview.hide();
    const grid = overview.appGrid.actor;
    grid.opacity = 110;
    let startOpacity = null;
    const ease = grid.ease.bind(grid);
    grid.ease = params => {
        if (params.opacity === 255)
            startOpacity = grid.opacity;
        ease(params);
    };
    overview.showAppGrid();
    assert.equal(startOpacity, 110,
        'the incoming grid and backdrop must continue from their interrupted state');
    r.advance(400);
    finish(r);
});

test('backdrop fade is layer-owned and never nests a root fade with a tint fade', () => {
    const r = createRuntime();
    r.modules.extension.enable();
    const overview = A.overview(r);

    r.main.overview.toggleAppsLauncher();
    assert.equal(overview._viewMode, 'apps');
    assert.equal(overview._group.transitions.length, 0,
        'Apps opening must not fade the root Overview');
    assert.ok(overview._background.transitions.length > 0,
        'Apps opening should fade the complete background actor');
    assert.equal(overview._backgroundShade.transitions.length, 0,
        'the tint stays pre-composed inside the Apps background fade');

    r.advance(400);
    overview.hide();
    assert.equal(overview._group.transitions.length, 0,
        'Apps closing must keep the root opaque');
    assert.ok(overview._background.transitions.length > 0,
        'Apps closing should fade the complete background back to the live desktop');
    assert.equal(overview._backgroundShade.transitions.length, 0);
    r.advance(400);
    finish(r);

    const w = createRuntime();
    configureWindows(w, 2, 1);
    w.modules.extension.enable();
    let mapped = null;
    const winOverview = A.overview(w);
    const winShow = winOverview._group.show.bind(winOverview._group);
    winOverview._group.show = () => {
        const monitor = winOverview.workspacesView._workspaces[0]._monitors[0];
        mapped = {
            root: winOverview._group.opacity,
            background: winOverview._background.opacity,
            shade: winOverview._backgroundShade.opacity,
            clones: monitor._windows.map(clone => ({
                x: clone.actor.x, y: clone.actor.y,
                origX: clone.origX, origY: clone.origY
            }))
        };
        winShow();
    };
    w.main.overview.toggle();
    assert.equal(mapped.root, 255);
    assert.equal(mapped.background, 255,
        'window handoff must cover the live desktop before clones start moving');
    assert.equal(mapped.shade, 204,
        'the first mapped window frame already shades the wallpaper perimeter');
    for (const clone of mapped.clones) {
        assert.equal(clone.x, clone.origX);
        assert.equal(clone.y, clone.origY);
    }
    assert.equal(winOverview._group.transitions.length, 0);
    assert.equal(winOverview._background.transitions.length, 0);
    assert.ok(winOverview._backgroundShade.transitions.length > 0,
        'the tint should fade in alongside native clone motion');
    w.advance(500);
    winOverview.hide();
    assert.equal(winOverview._group.opacity, 255);
    assert.equal(winOverview._background.opacity, 255);
    assert.ok(winOverview._backgroundShade.transitions.length > 0,
        'window close should fade only the tint while clones return');
    w.advance(500);
    finish(w);
});

for (const allMinimized of [true, false]) {
    test(`minimized previews grow around their slots with all windows minimized=${allMinimized}`, () => {
        const r = createRuntime();
        configureWindows(r, 2, 1);
        for (const actor of r.windowActors.slice(0, allMinimized ? 2 : 1)) {
            actor.meta_window.minimized = true;
            actor.meta_window.showing_on_its_workspace = () => false;
        }
        r.modules.extension.enable();
        const poses = [];
        const proto = A.symbol(r, 'WorkspaceMonitor').prototype;
        const position = proto.positionWindows;
        proto.positionWindows = function(flags) {
            for (const clone of this._windows) {
                const actor = clone.actor;
                const ease = actor.ease.bind(actor);
                actor.ease = params => {
                    if ('scale_x' in params)
                        poses.push({ clone, x: actor.x, y: actor.y, dx: actor.translation_x,
                            dy: actor.translation_y, scale: actor.scale_x });
                    ease(params);
                };
            }
            return position.call(this, flags);
        };
        try { r.main.overview.show(); }
        finally { proto.positionWindows = position; }
        const overview = A.overview(r);
        assert.equal(poses.length, 2);
        for (const { clone, x, y, dx, dy, scale } of poses) {
            if (!clone.metaWindow.minimized) {
                const frame = clone.metaWindow.get_frame_rect();
                assert.deepEqual([x + dx, y + dy], [frame.x, frame.y]);
                continue;
            }
            const restScale = clone.getRestScale();
            assert.equal(scale, 0);
            assert.ok(Math.abs(dx - clone.actor.width * restScale / 2) < 1e-6);
            assert.ok(Math.abs(dy - clone.actor.height * restScale / 2) < 1e-6);
        }
        assert.equal(!!overview._backgroundShade.get_transition('opacity'), !allMinimized);
        if (allMinimized) assert.equal(overview._backgroundShade.opacity, 255);
        r.advance(400);
        assert.equal(overview.animationInProgress, false);
        overview.hide();
        assert.ok(overview._backgroundShade.get_transition('opacity'));
        r.advance(400);
        finish(r);
    });
}

test('closing Windows starts the native reverse window motion', () => {
    const r = openWindows(3);
    const view = r.overview.workspacesView;
    let hides = 0;
    const hide = view.hide.bind(view);
    view.hide = onComplete => { hides++; hide(onComplete); };
    r.overview.hide();
    assert.equal(hides, 1);
    const monitor = view._workspaces[0]._monitors[0];
    assert.equal(monitor.leavingOverview, true);
    assert.equal(r.overview.searchEntry.translation_y, 4);
    r.advance(279);
    assert.equal(r.overview.visible, true, 'window handoff should remain mapped until reverse motion settles');
    r.advance(2);
    assert.equal(r.overview.visible, false);
    finish(r);
});

test('window handoff waits for the last clone beyond its backdrop interval', () => {
    const r = openWindows(3);
    const overview = r.overview;
    const clone = overview.workspacesView._workspaces[0]._monitors[0]._windows[0];
    const originalEase = clone.actor.ease.bind(clone.actor);
    clone.actor.ease = params => originalEase({ ...params,
        duration: params.duration === 260 ? 380 : params.duration });
    let shadeMode = null, shadeDuration = null, shadeDelay = null;
    const shadeEase = overview._backgroundShade.ease.bind(overview._backgroundShade);
    overview._backgroundShade.ease = params => {
        shadeMode = params.mode;
        shadeDuration = params.duration;
        shadeDelay = params.delay;
        shadeEase(params);
    };

    overview.hide();
    assert.equal(shadeMode, r.imports.gi.Clutter.AnimationMode.EASE_IN_QUAD,
        'the tint should remain behind maximized clones until their final approach');
    assert.equal(shadeDelay, 160);
    assert.equal(shadeDuration, 120,
        'the tint releases only in the last part of the 280 ms handoff');
    // The backdrop timer fires at 280ms, but the clone (370ms) is not done yet.
    // The overview must wait for the clone before hiding.
    r.advance(281);
    assert.equal(overview.visible, true,
        'the desktop must not replace a still-moving clone at the timer boundary');
    assert.equal(r.shell.window_group.visible, false);
    r.advance(100);
    assert.equal(overview.visible, false);
    assert.equal(r.shell.window_group.visible, true);
    finish(r);
});

test('interrupted window handoff keeps the tint on the full clone timeline', () => {
    const r = createRuntime();
    configureWindows(r, 2, 1);
    r.modules.extension.enable();
    const overview = A.overview(r);
    r.main.overview.toggle();
    const timings = [];
    const originalEase = overview._backgroundShade.ease.bind(overview._backgroundShade);
    overview._backgroundShade.ease = params => {
        timings.push({ duration: params.duration, delay: params.delay });
        originalEase(params);
    };

    r.advance(100);
    overview._backgroundShade.opacity = 90;
    overview.hide();
    assert.deepEqual(timings.at(-1), { duration: 120, delay: 160 },
        'closing while opening must not end the shade before returning clones');
    r.advance(100);
    overview._backgroundShade.opacity = 140;
    overview.show();
    assert.equal(overview._backgroundShade.opacity, 255,
        'reversal restores a protected tint before clone movement');
    assert.deepEqual(timings.at(-1), { duration: 300, delay: 0 },
        'reopening mid-close must keep the shade paired with entering clones');
    r.advance(500);
    finish(r);
});

test('opening completion does not cancel a newer view crossfade', () => {
    const r = createRuntime();
    r.modules.extension.enable();
    const overview = A.overview(r);
    r.main.overview.toggleAppsLauncher();
    r.advance(250);
    overview.showWorkspaces();
    assert.equal(overview._viewTransitionPending, true);
    const incoming = overview.workspacesView.actor;
    assert.ok(incoming.transitions.length > 0);
    r.advance(51);
    assert.equal(overview._viewTransitionPending, true,
        'the visibility barrier must not complete the later view change');
    assert.ok(incoming.transitions.length > 0,
        'the native incoming transition must survive opening completion');
    r.advance(80);
    assert.equal(overview._viewTransitionPending, false);
    finish(r);
});

test('two-monitor handoff waits for the slower monitor before restoring desktop windows', () => {
    const r = createRuntime();
    configureWindows(r, 2, 1);
    r.main.layoutManager.monitors = [
        { x: 0, y: 0, width: 1366, height: 768 },
        { x: 1366, y: 0, width: 1280, height: 768 }
    ];
    r.windowActors[1].meta_window.get_monitor = () => 1;
    r.modules.extension.enable();
    r.main.overview.toggle();
    r.advance(500);
    const overview = A.overview(r);
    const monitors = overview.workspacesView._workspaces[0]._monitors;
    assert.equal(monitors[0]._windows.length, 1);
    assert.equal(monitors[1]._windows.length, 1);
    const clone = monitors[1]._windows[0];
    const originalEase = clone.actor.ease.bind(clone.actor);
    clone.actor.ease = params => originalEase({ ...params,
        duration: params.duration === 260 ? 370 : params.duration });

    overview.hide();
    r.advance(281);
    assert.equal(overview.visible, true);
    assert.equal(r.shell.window_group.visible, false);
    r.advance(100);
    assert.equal(overview.visible, false);
    assert.equal(r.shell.window_group.visible, true);
    finish(r);
});

test('two-monitor window handoff never leaves a wallpaper-only frame', () => {
    const r = createRuntime();
    configureWindows(r, 2, 1);
    r.main.layoutManager.monitors = [
        { x: 0, y: 0, width: 1366, height: 768 },
        { x: 1366, y: 0, width: 1280, height: 768 }
    ];
    r.windowActors[1].meta_window.get_monitor = () => 1;
    const secondFrame = { x: 1450, y: 40, width: 600, height: 400 };
    r.windowActors[1].meta_window.get_frame_rect = () => ({ ...secondFrame });
    r.windowActors[1].meta_window.get_buffer_rect = () => ({ ...secondFrame });
    r.modules.extension.enable();
    const overview = A.overview(r);
    const starts = [];
    const proto = A.symbol(r, 'WorkspaceMonitor').prototype;
    const originalPosition = proto.positionWindows;
    proto.positionWindows = function(flags) {
        for (const clone of this._windows) {
            const originalEase = clone.actor.ease.bind(clone.actor);
            clone.actor.ease = params => {
                if ('translation_x' in params &&
                    flags & A.symbol(r, 'WindowPositionFlags').INITIAL)
                    starts.push({ monitor: this.monitorIndex,
                        x: clone.actor.x + clone.actor.translation_x,
                        y: clone.actor.y + clone.actor.translation_y,
                        scale: clone.actor.scale_x,
                        opacity: clone.actor.opacity });
                originalEase(params);
            };
        }
        return originalPosition.call(this, flags);
    };
    try { r.main.overview.toggle(); }
    finally { proto.positionWindows = originalPosition; }
    assert.deepEqual(starts.sort((a, b) => a.monitor - b.monitor), [
        { monitor: 0, x: 0, y: 0, scale: 1, opacity: 255 },
        { monitor: 1, x: 1450, y: 40, scale: 1, opacity: 255 }
    ]);
    r.advance(500);
    const monitors = overview.workspacesView._workspaces[0]._monitors;
    const exits = [];
    for (const monitor of monitors) {
        const clone = monitor._windows[0];
        const originalEase = clone.actor.ease.bind(clone.actor);
        clone.actor.ease = params => {
            if ('translation_x' in params && params.duration === 260)
                exits.push({ monitor: monitor.monitorIndex, x: clone.actor.x,
                    y: clone.actor.y, scale: params.scale_x, opacity: params.opacity });
            originalEase(params);
        };
    }
    overview.hide();
    assert.deepEqual(exits.sort((a, b) => a.monitor - b.monitor), [
        { monitor: 0, x: 0, y: 0, scale: 1, opacity: 255 },
        { monitor: 1, x: 1450, y: 40, scale: 1, opacity: 255 }
    ]);
    for (const monitor of monitors)
        assert.equal(monitor._windows[0].actor.opacity, 255,
            'a visible clone must cover the wallpaper until the desktop handoff');
    r.advance(500);
    finish(r);
});

test('clone motion uses paint translation and keeps its visual origin on interruption', () => {
    const r = openWindows(1);
    const overview = r.overview;
    const monitor = overview.workspacesView._workspaces[0]._monitors[0];
    const clone = monitor._windows[0];
    const actor = clone.actor;
    actor.translation_x = 37;
    actor.translation_y = -19;
    const originalVisual = [actor.x + actor.translation_x,
        actor.y + actor.translation_y];
    const motions = [];
    const ease = actor.ease.bind(actor);
    actor.ease = params => {
        if ('translation_x' in params)
            motions.push({ visual: [actor.x + actor.translation_x,
                actor.y + actor.translation_y], x: params.x, y: params.y,
                target: [actor.x, actor.y], duration: params.duration });
        ease(params);
    };

    monitor.positionWindows(A.symbol(r, 'WindowPositionFlags').ANIMATE);
    assert.deepEqual(motions[0].visual, originalVisual);
    assert.equal(motions[0].x, undefined);
    assert.equal(motions[0].y, undefined);
    assert.equal(motions[0].duration, 230);

    r.advance(300);
    actor.translation_x = -24;
    actor.translation_y = 13;
    const closeVisual = [actor.x - 24, actor.y + 13];
    overview.hide();
    assert.deepEqual(motions.at(-1).visual, closeVisual);
    assert.equal(motions.at(-1).duration, 260);
    assert.equal(motions.at(-1).x, undefined);
    assert.equal(motions.at(-1).y, undefined);
    r.advance(500);
    finish(r);
});

test('window handoff uses a lower-peak travel curve without changing backdrop timing', () => {
    const r = createRuntime();
    configureWindows(r, 2, 1);
    r.modules.extension.enable();
    const proto = A.symbol(r, 'WorkspaceMonitor').prototype;
    const original = proto.positionWindows;
    const modes = [];
    proto.positionWindows = function(flags) {
        if (flags & A.symbol(r, 'WindowPositionFlags').INITIAL) {
            for (const clone of this._windows) {
                const ease = clone.actor.ease.bind(clone.actor);
                clone.actor.ease = params => {
                    if ('translation_x' in params)
                        modes.push({ phase: 'open', mode: params.mode,
                            duration: params.duration });
                    ease(params);
                };
            }
        }
        return original.call(this, flags);
    };
    try {
        r.main.overview.toggle();
        assert.equal(modes.length, 2);
        assert.ok(modes.every(item => item.phase === 'open' &&
            item.mode === r.imports.gi.Clutter.AnimationMode.EASE_IN_OUT_SINE &&
            item.duration === 280));
        const overview = A.overview(r);
        const clones = overview.workspacesView.getActiveWorkspace()._monitors[0]._windows;
        for (const clone of clones)
            assert.equal(clone.actor.bezierTransitions, undefined, 'opening keeps the native sine curve');
        r.advance(400);
        const openCount = modes.length;
        overview.hide();
        assert.equal(modes.length, openCount + 2);
        assert.ok(modes.slice(openCount).every(item =>
            item.mode === r.imports.gi.Clutter.AnimationMode.EASE_IN_OUT_SINE &&
            item.duration === 260));
        for (const clone of clones)
            assert.equal(clone.actor.bezierTransitions, undefined, 'closing keeps the native sine curve');
        r.advance(400);
    } finally {
        proto.positionWindows = original;
        finish(r);
    }
});

test('missing clone completion has a bounded handoff fallback', () => {
    const r = openWindows(2);
    const overview = r.overview;
    const clone = overview.workspacesView._workspaces[0]._monitors[0]._windows[0];
    const originalEase = clone.actor.ease.bind(clone.actor);
    clone.actor.ease = params => originalEase({ ...params, onComplete: undefined });
    overview.hide();
    r.advance(281);
    assert.equal(overview.visible, true);
    r.advance(118);
    assert.equal(overview.visible, true);
    r.advance(2);
    assert.equal(overview.visible, false,
        'a destroyed or interrupted compositor actor cannot trap the modal overview');
    finish(r);
});

test('reopening while awaiting a clone completion cancels the fallback handoff', () => {
    const r = openWindows(2);
    const overview = r.overview;
    const clone = overview.workspacesView._workspaces[0]._monitors[0]._windows[0];
    const originalEase = clone.actor.ease.bind(clone.actor);
    clone.actor.ease = params => originalEase({ ...params, onComplete: undefined });
    overview.hide();
    r.advance(281);
    assert.ok(overview._windowExitFallbackId);
    overview.showWorkspaces();
    assert.equal(overview._windowExitFallbackId, 0);
    r.advance(500);
    assert.equal(overview.visible, true);
    assert.equal(r.shell.window_group.visible, false);
    finish(r);
});

test('closing Search keeps the visible query until the fade completes', () => {
    const r = createRuntime();
    r.modules.extension.enable();
    r.main.overview.toggle();
    r.advance(400);
    const overview = A.overview(r);
    overview._focusSearchEntry();
    overview.searchEntry.set_text('smooth close');
    r.advance(151);
    assert.equal(overview._viewMode, 'search');
    overview.hide();
    assert.equal(overview.searchEntry.get_text(), 'smooth close');
    assert.equal(overview.searchResultsPanel.actor.visible, true);
    r.advance(360);
    assert.equal(overview.searchEntry.get_text(), '');
    finish(r);
});

test('reopening during a close cancels the workspace leave state cleanly', () => {
    const r = openWindows(3);
    const view = r.overview.workspacesView;
    const monitor = view._workspaces[0]._monitors[0];
    r.overview.hide();
    assert.equal(monitor.leavingOverview, true);
    r.advance(30);
    r.overview.showAppGrid();
    assert.equal(monitor.leavingOverview, false);
    r.advance(400);
    assert.equal(r.overview.visible, true);
    assert.equal(r.overview._shown, true);
    assert.equal(r.overview._viewMode, 'apps');
    assert.equal(r.modalCount, 1);
    finish(r);
});




test('fresh windowed opening starts every visible clone from its desktop frame before easing', () => {
    const r = createRuntime();
    configureWindows(r, 3, 1);
    r.windowActors.forEach((actor, index) => {
        const rect = { x: 80 + index * 170, y: 60 + index * 90,
            width: 620 - index * 20, height: 410 - index * 10 };
        actor.meta_window.get_frame_rect = () => ({ ...rect });
        actor.meta_window.get_buffer_rect = () => ({ ...rect });
    });
    r.modules.extension.enable();

    const starts = [];
    const proto = A.symbol(r, 'WorkspaceMonitor').prototype;
    const original = proto.positionWindows;
    proto.positionWindows = function(flags) {
        starts.push({
            flags,
            geometry: this._windows.map(clone => ({
                x: clone.actor.x,
                y: clone.actor.y,
                scaleX: clone.actor.scale_x,
                scaleY: clone.actor.scale_y,
                origX: clone.origX,
                origY: clone.origY
            }))
        });
        return original.call(this, flags);
    };

    try {
        r.main.overview.toggle();
        const initial = starts[0];
        assert.ok(initial, 'window positioning should start when Overview emits showing');
        assert.equal(initial.flags,
            A.symbol(r, 'WindowPositionFlags').ANIMATE |
            A.symbol(r, 'WindowPositionFlags').INITIAL,
            'initial layout must not snap clones into Overview before the animated handoff');
        for (const item of initial.geometry) {
            assert.equal(item.x, item.origX);
            assert.equal(item.y, item.origY);
            assert.equal(item.scaleX, 1);
            assert.equal(item.scaleY, 1);
        }
        r.advance(600);
    } finally {
        proto.positionWindows = original;
    }
    finish(r);
});

test('native desktop background coverage hides the real window group for the clone handoff and restores it atomically', () => {
    const r = createRuntime({ fullScreenBackgroundApi: true });
    configureWindows(r, 2, 1);
    r.modules.extension.enable();
    const overview = A.overview(r);

    assert.equal(r.shell.window_group.visible, true);
    r.main.overview.toggle();
    assert.equal(overview._backgroundHasDesktopCoverage, true,
        'the feature-detected Cinnamon helper should provide real desktop coverage');
    assert.equal(r.shell.window_group.visible, false,
        'live Meta window actors must not paint beneath moving Overview clones');

    r.advance(500);
    overview.hide();
    assert.equal(r.shell.window_group.visible, false,
        'the real window group stays hidden while clones return to desktop geometry');
    r.advance(337);
    assert.equal(r.shell.window_group.visible, true,
        'desktop ownership returns in the same completion turn that unmaps Overview');
    finish(r);
});

test('Wayland solid fallback keeps one backdrop through settle and restores the desktop on close', () => {
    const r = createRuntime({ wayland: true });
    configureWindows(r, 1, 1);
    r.modules.extension.enable();
    const overview = A.overview(r);
    r.main.overview.toggle();

    const backdrop = overview._backgroundShade;
    assert.equal(overview._backgroundHasDesktopCoverage, false);
    assert.match(backdrop.get_style(), /background-color: rgba\(\d+,\d+,\d+,1\); background-gradient-direction: none/);
    assert.equal(backdrop.opacity, 255);
    assert.equal(backdrop.get_transition('opacity'), null);
    assert.equal(r.shell.window_group.visible, false);
    r.advance(500);
    assert.equal(overview._backgroundShade, backdrop);
    assert.equal(r.shell.window_group.visible, false);
    overview.hide();
    r.advance(100);
    assert.equal(backdrop.get_transition('opacity'), null);
    assert.equal(r.shell.window_group.visible, false);
    overview.show();
    r.advance(500);
    assert.equal(r.shell.window_group.visible, false);
    overview.hide();
    r.advance(500);
    assert.equal(overview.visible, false);
    assert.equal(r.shell.window_group.visible, true);
    finish(r);
});

test('Wayland lightweight handoff uses one opaque layer and keeps live previews', () => {
    const r = createRuntime({wayland: true, fullScreenBackgroundApi: true});
    configureWindows(r, 1, 1);
    r.extensionSettingValues['overview-lightweight'] = true;
    r.modules.extension.enable();
    r.main.overview.show();
    const overview = A.overview(r);
    const [wallpaper, shade] = overview._background.get_children();
    assert.equal(wallpaper.visible, false);
    assert.equal(shade.get_transition('opacity'), null);
    const preview = overview.workspacesView.getActiveWorkspace()._monitors[0]._windows[0].actor.get_first_child();
    assert.ok(preview.visible);
    r.advance(500);
    A.symbol(r, 'preferences').lightweight = false;
    overview.syncLightweightBackdrop();
    assert.equal(wallpaper.visible, true);
    finish(r);
});

test('lightweight Apps keeps one opaque backdrop while opening and closing, and never paints the desktop under it', () => {
    for (const light of [true, false]) {
        const r = createRuntime();
        configureWindows(r, 2, 1);
        r.extensionSettingValues['overview-lightweight'] = light;
        r.modules.extension.enable();
        const overview = A.overview(r);
        const desktop = r.shell.window_group;
        overview.showAppGrid();
        const [wallpaper] = overview._background.get_children();
        assert.equal(desktop.visible, !light, 'first opening frame');
        assert.equal(wallpaper.visible, !light);
        assert.equal(!!overview._background.get_transition('opacity'), !light);
        if (light) assert.equal(overview._background.opacity, 255);
        assert.ok(overview.appGrid.actor.get_transition('opacity'), 'the content still fades');
        r.advance(600);
        assert.equal(desktop.visible, false);
        overview.hide();
        assert.equal(desktop.visible, !light, 'first closing frame');
        assert.equal(!!overview._background.get_transition('opacity'), !light);
        // Reopening halfway keeps the same rule.
        r.advance(40);
        overview.showAppGrid(); r.advance(600);
        assert.equal(overview.visible, true);
        assert.equal(desktop.visible, false);
        overview.hide(); r.advance(600);
        assert.equal(overview.visible, false);
        assert.equal(desktop.visible, true, 'the desktop returns');
        finish(r);
    }
});

test('per-monitor background primitive enables the same safe handoff on Wayland-capable Muffin', () => {
    const r = createRuntime({ wayland: true, monitorBackgroundApi: true });
    r.main.layoutManager.monitors = [
        { x: 0, y: 0, width: 1366, height: 768 },
        { x: 1366, y: 0, width: 1280, height: 1024 }
    ];
    r.main.layoutManager.primaryIndex = 0;
    r.main.layoutManager.primaryMonitor = r.main.layoutManager.monitors[0];
    r.shell.screen_width = 2646;
    r.shell.screen_height = 1024;
    configureWindows(r, 1, 1);
    r.modules.extension.enable();
    const overview = A.overview(r);
    r.main.overview.toggle();

    const desktop = overview._background.get_children()[0];
    assert.equal(overview._backgroundHasDesktopCoverage, true);
    assert.equal(desktop.get_n_children(), 2,
        'fallback helper should build exactly one native background per monitor');
    assert.equal(r.shell.window_group.visible, false);
    r.advance(500);
    finish(r);
});

test('window layout freezes after exit targets are issued and thaws on close reversal', () => {
    const r = openWindows(3);
    const view = r.overview.workspacesView;
    const monitor = view._workspaces[0]._monitors[0];
    const clone = monitor._windows[0];

    r.overview.hide();
    assert.equal(view._layoutFrozen, true);
    assert.equal(monitor._layoutFrozen, true,
        'late layout work must be blocked after clone-to-desktop motion starts');
    const exitTarget = [clone.actor.x, clone.actor.y, clone.actor.scale_x, clone.actor.scale_y];
    monitor.setGeometry(400, 220, 720, 480, 90);
    monitor.positionWindows(0);
    assert.deepEqual([clone.actor.x, clone.actor.y, clone.actor.scale_x, clone.actor.scale_y], exitTarget,
        'workarea churn cannot retarget a closing clone');

    r.advance(30);
    r.overview.showWorkspaces();
    assert.equal(view._layoutFrozen, false,
        'reversing the close must thaw layout before rebuilding Overview slots');
    assert.equal(monitor._layoutFrozen, false);
    r.advance(500);
    finish(r);
});

test('full-screen first map is occluded by wallpaper before its clone leaves desktop geometry', () => {
    const r = createRuntime();
    configureWindows(r, 1, 1);
    const real = r.windowActors[0].meta_window;
    const rect = { x: 0, y: 0, width: r.shell.screen_width, height: r.shell.screen_height };
    real.get_frame_rect = () => ({ ...rect });
    real.get_buffer_rect = () => ({ ...rect });
    real.maximized_horizontally = true;
    real.maximized_vertically = true;
    r.modules.extension.enable();

    const overview = A.overview(r);
    let mapped = null;
    const show = overview._group.show.bind(overview._group);
    overview._group.show = () => {
        const clone = overview.workspacesView._workspaces[0]._monitors[0]._windows[0];
        mapped = {
            background: overview._background.opacity,
            shade: overview._backgroundShade.opacity,
            x: clone.actor.x,
            y: clone.actor.y,
            origX: clone.origX,
            origY: clone.origY
        };
        show();
    };

    r.main.overview.toggle();
    assert.equal(mapped.background, 255,
        'live full-screen content must already be covered before animation begins');
    assert.equal(mapped.shade, 204,
        'the full-screen clone maps over a shaded, not bright, wallpaper');
    assert.equal(mapped.x, mapped.origX);
    assert.equal(mapped.y, mapped.origY);
    r.advance(500);
    finish(r);
});

test('moving preview focus chrome stays hidden until that preview settles', () => {
    const r = openWindows(3);
    const workspace = r.overview.workspacesView.getActiveWorkspace();
    const monitor = workspace._monitors[0];
    const clone = monitor._windows[0];
    const overlay = clone.overlay;

    // Start a native Overview relayout, then simulate the pointer entering the
    // moving preview. Logical selection may update, but border/close chrome must
    // remain absent until the final clone geometry is authoritative.
    // Displace the previews so the relayout has real motion to run.
    for (const each of monitor._windows) each.actor.set_position(each.actor.x + 30, each.actor.y);
    monitor.positionWindows(A.symbol(r, 'WindowPositionFlags').ANIMATE);
    assert.equal(monitor._animating, true);
    workspace.selectActiveClone(clone, monitor);
    assert.equal(clone._positionAnimating, true);
    assert.equal(overlay.border.visible, false);
    assert.equal(overlay.closeButton.visible, false);
    assert.equal(monitor._windowOverlaysGroup.visible, true,
        'the shared layer may stay mapped so already-settled previews remain interactive');

    r.advance(400);
    assert.equal(monitor._animating, false);
    assert.equal(clone._positionAnimating, false);
    assert.equal(monitor._windowOverlaysGroup.visible, true);
    assert.equal(overlay.border.visible, true,
        'remembered selection should become visible only after final geometry settles');
    finish(r);
});

test('late first-map resize keeps a new preview and its focus chrome in the same slot', () => {
    const r = createRuntime();
    configureWindows(r, 1, 1);
    r.modules.extension.enable();
    r.main.overview.toggle();
    const overview = A.overview(r);
    const monitor = overview.workspacesView._workspaces[0]._monitors[0];

    const actor = r.addWindow();
    r.workspace.emit('window-added', actor.meta_window);
    const clone = monitor._windows.find(item => item.metaWindow === actor.meta_window);
    assert.ok(clone, 'the late-mapped window should enter Overview');
    r.advance(500);

    const overviewPosition = clone.actor.get_position();
    const overviewScale = clone.actor.scale_x;
    const frame = { x: 170, y: 105, width: 820, height: 490 };
    actor.meta_window.get_frame_rect = () => ({ ...frame });
    actor.meta_window.get_buffer_rect = () => ({ ...frame });
    actor.emit('notify::size');
    clone._flushCloneRefresh();
    assert.deepEqual(clone.actor.get_position(), overviewPosition,
        'rebuilding the source texture must preserve the current Overview position');
    r.advance(0);

    assert.notDeepEqual(clone.actor.get_position(), [frame.x, frame.y],
        'refreshing first-map geometry must not return the clone to desktop coordinates');
    assert.notDeepEqual(clone.actor.get_position(), overviewPosition,
        'the changed size should still trigger a fresh Overview layout');
    assert.ok(clone.actor.scale_x > 0 && overviewScale > 0);
    assert.deepEqual(clone.actor.get_position(), clone.overlay.border.get_position(),
        'the focus outline must land on the same preview geometry');
    assert.equal(clone.actor.transitions.length, 0,
        'an immediate resize layout must cancel the stale birth tween');
    finish(r);
});

test('a window mapped during Overview opening survives a resize before its birth tween finishes', () => {
    const r = createRuntime();
    configureWindows(r, 1, 1);
    r.modules.extension.enable();
    r.main.overview.toggle();
    const overview = A.overview(r);
    const monitor = overview.workspacesView._workspaces[0]._monitors[0];
    const actor = r.addWindow();
    const frame = { x: 190, y: 120, width: 850, height: 520 };
    actor.meta_window.get_frame_rect = () => ({ ...frame });
    actor.meta_window.get_buffer_rect = () => ({ ...frame });
    r.workspace.emit('window-added', actor.meta_window);
    const clone = monitor._windows.find(item => item.metaWindow === actor.meta_window);
    assert.ok(clone);
    assert.equal(clone._positionAnimating, true);
    actor.emit('notify::size');
    r.advance(0);

    assert.equal(clone._positionAnimating, false,
        'the immediate resize layout supersedes the in-flight birth animation');
    assert.equal(clone.actor.transitions.length, 0);
    assert.notDeepEqual(clone.actor.get_position(), [frame.x, frame.y]);
    r.advance(500);
    assert.deepEqual(clone.actor.get_position(), clone.overlay.border.get_position(),
        'a stale birth completion must not detach the selected outline later');
    finish(r);
});

test('windows born one right after the other all end fully visible', () => {
    for (const gap of [0, 60, 180]) for (const leaves of [false, true]) {
        const r = createRuntime();
        configureWindows(r, 2, 1);
        r.modules.extension.enable(); r.main.overview.toggle(); r.advance(600);
        const monitor = A.overview(r).workspacesView._workspaces[0]._monitors[0];
        const born = r.addWindow();
        r.workspace.emit('window-added', born.meta_window);
        r.advance(gap);
        // The simulated ease() lands at once; the native fade has only begun.
        monitor._windows.find(clone => clone.metaWindow === born.meta_window).actor.opacity = gap / 2;
        if (leaves) {
            const [gone] = r.windowActors.splice(0, 1);
            gone.meta_window.get_compositor_private = () => null;
            r.workspace.emit('window-removed', gone.meta_window);
        } else {
            r.workspace.emit('window-added', r.addWindow().meta_window);
        }
        r.advance(800);
        assert.equal(monitor._windows.length, leaves ? 2 : 4);
        assert.equal(monitor._windows.map(clone => clone.actor.opacity).join(), monitor._windows.map(() => 255).join(),
            'gap ' + gap + (leaves ? ', one leaves' : ', one more comes'));
        finish(r);
    }
});

test('windowed opening keeps the wallpaper shaded and reveals controls after the clones settle', () => {
    const r = createRuntime();
    configureWindows(r, 3, 1);
    r.modules.extension.enable();
    let mappedScene = null;
    const overviewBeforeOpen = A.overview(r);
    const show = overviewBeforeOpen._group.show.bind(overviewBeforeOpen._group);
    overviewBeforeOpen._group.show = () => {
        mappedScene = {
            root: overviewBeforeOpen._group.opacity,
            background: overviewBeforeOpen._background.opacity,
            shade: overviewBeforeOpen._backgroundShade.opacity
        };
        show();
    };
    r.main.overview.toggle();
    const overview = A.overview(r);
    const monitor = overview.workspacesView._workspaces[0]._monitors[0];
    assert.deepEqual(mappedScene, { root: 255, background: 255, shade: 204 },
        'windowed opening maps a shaded wallpaper with desktop-position clones');
    assert.equal(overview._group.transitions.length, 0,
        'root opacity must stay out of the full-screen clone handoff');
    assert.ok(overview._backgroundShade.transitions.length > 0,
        'adaptive tint should be the visible fade-in while clones move');
    assert.equal(overview.searchEntry.opacity, 0,
        'search chrome should begin hidden');
    assert.equal(overview.workspacesView._windowOverlaysSuppressed, true);
    assert.equal(monitor._windows[0].overlay.border.visible, false);
    r.advance(191);
    assert.equal(overview.searchEntry.opacity, 0,
        'controls must not start their native reveal while the previews move');
    assert.equal(overview.searchEntry.get_transition('opacity'), null);
    assert.equal(overview.animationInProgress, true);
    assert.equal(monitor._windows[0].overlay.border.visible, false,
        'focus outline stays hidden while the handoff is active');
    r.advance(112);
    assert.equal(overview.animationInProgress, false);
    assert.equal(overview.searchEntry.get_transition('opacity').get_duration(), 100);
    assert.equal(overview.workspacesView._windowOverlaysSuppressed, false);
    assert.equal(monitor._windows[0].overlay.border.visible, false,
        'passive opening keeps the outline hidden until keyboard navigation begins');
    overview.workspacesView.getActiveWorkspace()._onKeyPress(overview.workspacesView.actor, {
        get_key_symbol: () => r.imports.gi.Clutter.KEY_Right,
        get_key_code: () => 9,
        get_state: () => 0
    });
    assert.equal(monitor._windows[0].overlay.border.visible, true,
        'keyboard navigation reveals the visual outline on the focused preview');
    finish(r);
});

for (const view of ['search', 'apps']) {
    test(`opening controls appear early when the user requests ${view}`, () => {
        const r = createRuntime();
        configureWindows(r, 2, 1);
        r.modules.extension.enable();
        r.main.overview.show();
        const overview = A.overview(r);
        r.advance(20);
        assert.equal(overview.searchEntry.get_transition('opacity'), null);
        if (view === 'search') overview._focusSearchEntry();
        else overview.showAppGrid();
        assert.equal(overview.animationInProgress, true);
        assert.equal(overview.searchEntry.get_transition('opacity').get_duration(), 100);
        r.advance(500);
        assert.equal(overview.searchEntry.opacity, 255);
        finish(r);
    });
}

test('window chrome is laid out before motion and not recalculated at the opening barrier', () => {
    const r = createRuntime();
    configureWindows(r, 4, 1);
    r.modules.extension.enable();
    const overview = A.overview(r);
    const proto = A.symbol(r, 'WindowOverlay').prototype;
    const update = proto.updatePositions;
    let layouts = 0;
    proto.updatePositions = function(...args) {
        layouts++;
        return update.apply(this, args);
    };
    try {
        r.main.overview.toggle();
        const openingLayouts = layouts;
        assert.ok(openingLayouts > 0,
            'hidden chrome is prepared before the window tween completes');
        r.advance(400);
        assert.equal(layouts, openingLayouts,
            'clone completions and the Overview reveal must reuse prepared geometry');
        const monitor = overview.workspacesView._workspaces[0]._monitors[0];
        // Previews resting in their slot keep their chrome; move them first.
        for (const each of monitor._windows) each.actor.set_position(each.actor.x + 30, each.actor.y);
        monitor.positionWindows(A.symbol(r, 'WindowPositionFlags').ANIMATE);
        const relayoutLayouts = layouts;
        assert.ok(relayoutLayouts > openingLayouts,
            'a new layout generation still refreshes chrome geometry');
        r.advance(300);
        assert.equal(layouts, relayoutLayouts,
            'relayout completion must not measure the same chrome twice');
    } finally {
        proto.updatePositions = update;
        finish(r);
    }
});

test('opening barrier reveals active window overlays only once', () => {
    const r = createRuntime();
    configureWindows(r, 3, 1);
    r.modules.extension.enable();
    r.main.overview.toggle();
    const overview = A.overview(r);
    const monitor = overview.workspacesView._workspaces[0]._monitors[0];
    r.advance(299);
    let reveals = 0;
    const show = monitor.showWindowsOverlays.bind(monitor);
    monitor.showWindowsOverlays = () => {
        reveals++;
        return show();
    };
    r.advance(2);
    assert.equal(reveals, 1,
        'unsuppressing must not run a second overlay reveal in the same frame');
    assert.equal(monitor._windowOverlaysGroup.visible, true);
    finish(r);
});

test('closing before the previews settle cancels the pending controls reveal', () => {
    const r = createRuntime();
    configureWindows(r, 3, 1);
    r.modules.extension.enable();
    r.main.overview.toggle();
    const overview = A.overview(r);
    r.advance(20);
    assert.equal(overview.searchEntry.opacity, 0);
    overview.hide();
    r.advance(50);
    assert.equal(overview.searchEntry.opacity, 0,
        'an interrupted opening cannot reveal search chrome during close');
    r.advance(400);
    assert.equal(overview.visible, false);
    finish(r);
});

test('Escape during window opening does not flash hidden chrome or clear tint early', () => {
    const r = createRuntime();
    configureWindows(r, 2, 1);
    r.modules.extension.enable();
    r.main.overview.toggle();
    const overview = A.overview(r);
    r.advance(20);
    const searchOpacity = overview.searchEntry.opacity;
    const switcherOpacity = overview._viewSwitcher.opacity;
    assert.equal(overview._onStageKeyPress(r.stage, {
        get_key_symbol: () => r.imports.gi.Clutter.KEY_Escape
    }), true);
    assert.equal(overview.searchEntry.opacity, searchOpacity);
    assert.equal(overview._viewSwitcher.opacity, switcherOpacity);
    // The shade must be at least overviewWindowBackdropInitialOpacity (204) so
    // the wallpaper perimeter stays dark. It is not necessarily 255 if the
    // closing was triggered before the tint had fully animated in.
    assert.ok(overview._backgroundShade.opacity >= 204,
        'the wallpaper perimeter stays dark through the close delay');
    // Before the tint delay (160ms) expires, shade must still be at its
    // protected baseline — the fade-to-zero has not started yet.
    r.advance(155);
    assert.ok(overview._backgroundShade.opacity >= 204,
        'shade must still cover the desktop during clone return');
    r.advance(350);
    assert.equal(overview.visible, false);
    finish(r);
});

test('windowed close keeps the overview opaque while clones return to the desktop', () => {
    const r = openWindows(3);
    r.overview.hide();
    assert.equal(r.overview._group.opacity, 255);
    assert.equal(r.overview._background.opacity, 255,
        'opaque wallpaper coverage must remain below returning clones');
    assert.ok(r.overview._backgroundShade.transitions.length > 0,
        'only the tint should fade during the window-to-desktop handoff');
    r.advance(200);
    assert.equal(r.overview.visible, true);
    assert.equal(r.overview._group.opacity, 255,
        'desktop window must not reappear underneath a fading overview clone');
    assert.equal(r.overview._background.opacity, 255);
    r.advance(221);
    assert.equal(r.overview.visible, false);
    finish(r);
});


test('Overview enter and exit use the responsive RC timing without becoming instantaneous', () => {
    const r = createRuntime();
    r.modules.extension.enable();
    const overview = A.overview(r);
    r.main.overview.toggle();
    assert.equal(overview.animationInProgress, true);
    r.advance(259);
    assert.equal(overview.animationInProgress, true,
        'opening should remain transitional until the 260 ms boundary');
    r.advance(2);
    assert.equal(overview.animationInProgress, false);

    overview.hide();
    assert.equal(overview._hideInProgress, true);
    r.advance(209);
    assert.equal(overview._hideInProgress, true,
        'closing should remain transitional until the 210 ms boundary');
    r.advance(2);
    assert.equal(overview.visible, false);
    finish(r);
});

test('view switcher uses two equal integer lanes with centered labels', () => {
    const r = createRuntime();
    r.modules.extension.enable();
    r.main.overview.toggle();
    r.advance(450);
    const overview = A.overview(r);
    const left = overview._workspaceViewButton;
    const right = overview._appsViewButton;
    assert.ok(left && right);
    assert.equal(left.width, right.width);
    assert.equal(Number.isInteger(left.width), true);
    assert.equal(left.x_expand, false);
    assert.equal(right.x_expand, false);
    assert.equal(left.get_first_child().x_align, r.imports.gi.Clutter.ActorAlign.CENTER);
    assert.equal(right.get_first_child().x_align, r.imports.gi.Clutter.ActorAlign.CENTER);
    finish(r);
});

test('window hover selects on entry immediately and resolves pointer leave on the next idle', () => {
    const r = openWindows(2);
    const monitor = r.overview.workspacesView._workspaces[0]._monitors[0];
    const first = monitor._windows[0];
    const second = monitor._windows[1];

    monitor.selectIndex(1);
    assert.equal(monitor._kbWindowIndex, 1);
    assert.equal(second.overlay.border.visible, true);
    assert.equal(second.overlay.border.opacity, 255,
        'keyboard selection keeps focus outline immediately');
    first.overlay.border.opacity = 0;
    first.overlay.border.hide();
    first.actor.emit('enter-event', {});
    assert.equal(monitor._kbWindowIndex, 0,
        'entering a preview should select it without waiting for motion');
    assert.equal(first.overlay._isSelected, true);
    assert.equal(first._hoverScaled, true,
        'pointer hover uses subtle GPU zoom immediately without waiting for motion');
    assert.equal(first.overlay.border.visible, false,
        'pointer hover zoom replaces the selection outline');
    assert.ok(first.overlay.titleLabel.style_class === 'cmo-window-title' &&
        first.overlay.caption.contains(first.overlay.titleLabel),
        'window captions expose a semantic title role for typography hierarchy');
    assert.ok(first.overlay.appIcon.scale_x > 1 && first.overlay.appIcon.scale_x <= 1.07,
        'focused identity gives the app icon a subtle immediate emphasis without rescaling the preview geometry');

    first.actor.has_pointer = false;
    first.overlay.closeButton.has_pointer = false;
    first.actor.emit('leave-event', {});
    assert.ok(first.overlay._idleToggleCloseId > 0,
        'pointer leave should defer only until the next idle, not a fixed millisecond grace');
    assert.equal(first.overlay._isSelected, true);
    r.advance(0);
    assert.equal(first.overlay._isSelected, false,
        'blank-space leave should settle in the next main-loop idle with no perceptible hold');
    assert.equal(first.overlay.appIcon.scale_x, 1,
        'unfocused identity returns the app icon to its baseline size');

    first.actor.emit('enter-event', {});
    first.actor.has_pointer = false;
    first.overlay.closeButton.has_pointer = true;
    first.actor.emit('leave-event', {});
    r.advance(0);
    assert.equal(first.overlay._isSelected, true,
        'moving from the preview into its overlapping close button must retain focus');
    first.overlay.closeButton.has_pointer = false;

    first.actor.emit('leave-event', {});
    second.actor.emit('enter-event', {});
    assert.equal(monitor._kbWindowIndex, 1,
        'crossing directly to another preview should switch selection immediately');
    assert.equal(first.overlay._isSelected, false);
    assert.equal(first._hoverScaled, false,
        'the old hover zoom must collapse on selection change');
    assert.equal(first.overlay.border.visible, false,
        'the old pointer-focus border must remain hidden on selection change');
    assert.equal(second.overlay._isSelected, true);
    assert.equal(second._hoverScaled, true,
        'the newly entered preview must expand immediately');
    assert.equal(second.overlay.border.visible, false);
    finish(r);
});

test('starting a workspace swipe cancels the native adjustment value transition before publishing the gesture', () => {
    const r = createWorkspaceRuntime(3);
    const overview = r.overview, view = overview.workspacesView;
    const adjustment = view._scrollAdjustment;
    overview.setScrollAdjustment(adjustment,
        A.symbol(r, 'SwipeScrollDirection').HORIZONTAL);
    assert.equal(typeof adjustment.remove_all_transitions, 'undefined',
        'St.Adjustment exposes per-property transition cancellation');
    let pending = r.imports.mainloop.timeout_add(100, () => {
        adjustment.value = 1;
        pending = 0;
        return false;
    });
    adjustment.remove_transition = name => {
        assert.equal(name, 'value');
        if (pending) r.imports.mainloop.source_remove(pending);
        pending = 0;
    };
    let published = false;
    const emit = overview.emit.bind(overview);
    overview.emit = (name, ...args) => {
        if (name === 'swipe-scroll-begin') {
            assert.equal(pending, 0,
                'cancel before listeners can observe the new gesture');
            published = true;
        }
        return emit(name, ...args);
    };
    assert.equal(overview.beginWorkspaceSwipe({
        get_button: () => 1, get_coords: () => [100, 100]
    }, true), true);
    assert.equal(published, true);
    overview.cancelWorkspaceSwipe();
    r.advance(400);
    assert.equal(adjustment.value, 0,
        'the cancelled transition must not overwrite the gesture later');
    finish(r);
});

test('a mouse swipe commits its adjacent workspace even when the Cinnamon signal omits the destination', () => {
    const r = createWorkspaceRuntime(5, {version: '6.8.4'});
    const native = r.main.overview;
    const nativeEmit = native.emit.bind(native);
    const seen = [];
    const workspaceOsds = [];
    r.main.wm.showWorkspaceOSD = () => workspaceOsds.push(r.shell.workspace_manager.get_active_workspace_index());
    r.shell.window_manager.connect('switch-workspace', () => r.main.wm.showWorkspaceOSD());
    native.emit = (signal, ...args) => nativeEmit(signal,
        ...(signal === 'swipe-scroll-end' ? args.slice(0, 1) : args));
    native.connect('swipe-scroll-end', (_source, ...args) => seen.push(args));
    r.overview.workspacesView.actor.emit('notify::mapped');
    r.shell.get_pointer = () => [0, 0, r.imports.gi.Clutter.ModifierType.BUTTON1_MASK];
    r.workspaces[2].activate();
    assert.equal(r.overview.workspacesView._animating, true,
        'the first drag starts while the previous switch is still animating');
    assert.equal(r.overview.workspacesView._scrollAdjustment.value, 2);

    const Clutter = r.imports.gi.Clutter;
    const event = (type, x) => ({
        type: () => type, get_button: () => 1,
        get_coords: () => [x, 400], get_time: () => r.shell.get_current_time()
    });
    const adjustment = r.overview.workspacesView._scrollAdjustment;
    let writes = 0;
    let value = adjustment.value;
    Object.defineProperty(adjustment, 'value', {
        get: () => value,
        set(next) {
            if (next === value) return;
            value = next;
            writes++;
            adjustment.emit('notify::value');
        }
    });
    for (const [start, release, destination] of [[950, 700, 3], [500, 750, 2]]) {
        assert.equal(r.overview.beginWorkspaceSwipe(event(Clutter.EventType.BUTTON_PRESS, start), true), true);
        const initialWrites = writes;
        for (const fraction of [0.4, 0.75, 1])
            r.stage.emit('captured-event', event(Clutter.EventType.MOTION, start + (release - start) * fraction));
        assert.equal(writes, initialWrites);
        assert.notEqual(r.shell.workspace_manager.get_active_workspace_index(), destination);
        r.advance(100);
        assert.equal(writes, initialWrites + 1, 'burst paints only the newest position');
        r.stage.emit('captured-event', event(Clutter.EventType.BUTTON_RELEASE, release));
        assert.equal(r.shell.workspace_manager.get_active_workspace_index(), destination);
        r.advance(400);
    }
    const swipe = A.symbol(r, 'SwipeScrollResult').SWIPE;
    assert.deepEqual(seen, [[swipe], [swipe]]);
    assert.deepEqual(workspaceOsds, [2, 3, 2], 'the native window manager shows each workspace OSD once');
    finish(r);
});

test('mouse workspace drag crossfades source and destination continuously before settle', () => {
    const r = createWorkspaceRuntime(3);
    const view = r.overview.workspacesView;
    const source = view._workspaces[0].actor;
    const target = view._workspaces[1].actor;

    view._swipeScrollBegin();
    view._scrollAdjustment.value = 0.5;
    view._onScroll(view._scrollAdjustment);
    assert.equal(source.visible, true);
    assert.equal(target.visible, true);
    assert.ok(source.opacity > 0 && source.opacity < 255);
    assert.ok(target.opacity > 0 && target.opacity < 255);
    assert.ok(Math.abs(source.opacity - target.opacity) <= 1,
        'half-drag should crossfade both workspace scenes evenly');

    view._scrollAdjustment.value = 0.8;
    view._onScroll(view._scrollAdjustment);
    assert.ok(source.opacity < target.opacity,
        'source must fade out as the destination becomes dominant');

    view._swipeScrollEnd(null, A.symbol(r, 'SwipeScrollResult').SWIPE, 1);
    assert.ok(source.transitions.length > 0 || target.transitions.length > 0,
        'release should settle native position and opacity transitions instead of snapping');
    r.advance(181);
    assert.equal(target.visible, true);
    assert.equal(target.opacity, 255);
    assert.equal(source.visible, false);
    assert.equal(source.opacity, 255,
        'hidden source is reset only after the visual settle completes');
    finish(r);
});

test('held swipe updates only participating pages and keeps hidden settle positions in the strip', () => {
    const r = createWorkspaceRuntime(8);
    r.workspaces[3].activate(); r.advance(400);
    const view = r.overview.workspacesView;
    const pages = Array.from(view._workspaces, workspace => workspace.actor);
    const step = view._width + view._spacing + view._workspaceRatioSpacing;
    view._swipeScrollBegin();
    const move = value => {
        view._scrollAdjustment.value = value;
        view._onScroll(view._scrollAdjustment);
    };
    move(3.1);

    const hidden = [0, 1, 2, 5, 6, 7].map(index => pages[index]);
    const untouched = hidden.map(actor => [actor.translation_x, actor.opacity, actor.visible]);
    const writes = pages.map(actor => {
        const counts = { translation_x: 0, opacity: 0, visible: 0 };
        for (const key of Object.keys(counts)) {
            let value = actor[key];
            Object.defineProperty(actor, key, {
                configurable: true,
                get: () => value,
                set(next) { counts[key]++; value = next; }
            });
        }
        return counts;
    });
    for (let i = 0; i < 20; i++)
        move(3.2 + i / 100);

    assert.equal(r.shell.workspace_manager.get_active_workspace_index(), 3);
    assert.deepEqual(hidden.map(actor => [actor.translation_x, actor.opacity, actor.visible]), untouched);
    for (const index of [0, 1, 2, 5, 6, 7])
        assert.deepEqual(writes[index], { translation_x: 0, opacity: 0, visible: 0 });
    for (const index of [3, 4])
        assert.deepEqual(writes[index], { translation_x: 20, opacity: 20, visible: 0 });

    const show = pages[5].show.bind(pages[5]);
    let entering;
    pages[5].show = () => {
        entering = [pages[5].x + pages[5].translation_x, pages[5].opacity];
        show();
    };
    move(4.4);
    assert.ok(Math.abs(entering[0] - 0.6 * step) < 0.01);
    assert.equal(entering[1], view._workspaceOpacityForAdjustment(5, 4.4));
    assert.equal(pages[3].visible, false);
    assert.equal(pages[3].opacity, 0);

    // Reversing a gesture can bring a page back after it left the viewport.
    move(3.7);
    assert.equal(pages[3].visible, true);
    assert.equal(pages[5].visible, false);
    move(4.4);

    let positions;
    const settle = view._animateSwipeSettle.bind(view);
    view._animateSwipeSettle = (start, target) => { positions = start; settle(start, target); };
    view._swipeScrollEnd(null, A.symbol(r, 'SwipeScrollResult').SWIPE, 5);
    assert.ok(Math.abs(positions[6] - 1.6 * step) < 0.01,
        'a page joining only on release starts at its logical strip position');
    r.advance(400);
    assert.equal(r.shell.workspace_manager.get_active_workspace_index(), 5);
    assert.deepEqual(pages.map(actor => actor.visible), [false, false, false, false, false, true, false, false]);
    assert.deepEqual(pages.map(actor => actor.x), pages.map(() => 0));
    assert.deepEqual(pages.map(actor => actor.translation_x), pages.map((_, index) => (index - 5) * step));
    finish(r);
});

test('window-drag workspace crossfade waits for both scene easings', () => {
    const r = createWorkspaceRuntime(2);
    const view = r.overview.workspacesView;
    const source = view._workspaces[0].actor;
    const originalEase = source.ease.bind(source);
    source.ease = params => originalEase({ ...params, duration: params.duration + 40 });
    view._animateWorkspaceCrossfade(0, 1);
    r.advance(181);
    assert.equal(view._animating, true,
        'the target callback must not settle a source that is still fading');
    assert.ok(source.transitions.length > 0);
    r.advance(40);
    assert.equal(view._animating, false);
    finish(r);
});


test('showing visible window chrome does not restart selection transitions', () => {
    const r = createRuntime();
    configureWindows(r, 3);
    r.modules.extension.enable();
    r.main.overview.toggle();
    r.advance(600);
    const overview = A.overview(r);
    const clone = overview.workspacesView.getActiveWorkspace()._monitors[0]._windows[0];
    const overlay = clone.overlay;
    overlay.setSelected(true);
    const transitions = [...overlay.closeButton.transitions];
    const iconTransitions = [...overlay.appIcon.transitions];
    overlay.show();
    overlay.show();
    assert.deepEqual(overlay.closeButton.transitions, transitions);
    assert.deepEqual(overlay.appIcon.transitions, iconTransitions);
    overlay.hide();
    overlay.setSelected(true);
    overlay.show();
    assert.equal(overlay._hidden, false);
    assert.equal(overlay.border.visible, true, 'a new reveal still applies deferred selection');
    assert.equal(overlay.closeButton.reactive, true);
    finish(r);
});

test('a drag that comes back to where it began is not a click on the empty workspace', () => {
    for (const path of [[], [3], [200, 100, 2]]) {
        const r = createWorkspaceRuntime(3);
        r.shell.get_pointer = () => [0, 0, r.imports.gi.Clutter.ModifierType.BUTTON1_MASK];
        r.overview.workspacesView.actor.emit('notify::mapped');
        r.workspaces[1].activate(); r.advance(600);
        const { EventType } = r.imports.gi.Clutter;
        const event = (type, x) => ({ type: () => type, get_button: () => 1, get_coords: () => [x, 400], get_time: () => 0 });
        assert.equal(r.overview.beginWorkspaceSwipe(event(EventType.BUTTON_PRESS, 900), true), true);
        for (const moved of path) { r.stage.emit('captured-event', event(EventType.MOTION, 900 - moved)); r.advance(40); }
        r.stage.emit('captured-event', event(EventType.BUTTON_RELEASE, 900 - (path.at(-1) ?? 0)));
        r.advance(600);
        assert.equal(r.overview._shown, path.length === 3, 'path ' + path.join());
        assert.equal(r.shell.workspace_manager.get_active_workspace_index(), 1);
        finish(r);
    }
});

test('empty workspace messages leave while pages slide over several monitors', () => {
    for (const count of [1, 2]) {
        const r = createWorkspaceRuntime(3);
        const view = r.overview.workspacesView;
        if (count === 2)
            r.main.layoutManager.monitors = [r.main.layoutManager.primaryMonitor, { x: 1920, y: 0, width: 1920, height: 1080 }];
        r.workspaces[1].activate(); r.advance(600);
        const shown = index => view._workspaces[index]._monitors.some(m => m._emptyPlaceHolder?.visible === true);
        assert.equal(shown(1), true, 'the empty workspace says so at rest');
        view._swipeScrollBegin();
        assert.equal(shown(1), true, 'a press that has not moved keeps it');
        view._scrollAdjustment.value = 1.4;
        view._onScroll(view._scrollAdjustment);
        assert.deepEqual([shown(1), shown(2)], count === 2 ? [false, false] : [true, true]);
        view._swipeScrollEnd(null, A.symbol(r, 'SwipeScrollResult').SWIPE, 2);
        assert.equal(shown(2), count === 1, 'and does not come back before the pages stop');
        r.advance(600);
        assert.equal(shown(2), true);
        assert.equal(view.sliding, false);
        finish(r);
    }
});

test('multi-monitor workspace switches crossfade, reverse and hand off to swipes cleanly', () => {
    for (const mode of ['complete', 'reverse', 'swipe', 'resize', 'disabled', 'destroy']) {
        const r = createWorkspaceRuntime(3);
        const view = r.overview.workspacesView;
        r.main.layoutManager.monitors = [r.main.layoutManager.primaryMonitor,
            { x: 1920, y: 0, width: 1920, height: 1080 }];
        if (mode === 'disabled') r.main.animations_enabled = false;
        const source = view._workspaces[0].actor;
        const target = view._workspaces[1].actor;
        const starts = new Map();
        for (const actor of [source, target]) {
            const ease = actor.ease.bind(actor);
            actor.ease = params => {
                starts.set(actor, actor.opacity);
                return ease(params);
            };
        }
        r.workspaces[1].activate();
        assert.equal(target.x, 0, 'destination must stay within the monitor scene');
        assert.equal(view._scrollAdjustment.value, 1, 'logical workspace changes immediately');
        if (mode !== 'disabled') {
            assert.equal(source.visible, true);
            assert.equal(target.visible, true);
            assert.equal(starts.get(target), 0, 'destination fades in from transparency');
            assert.equal(view._animating, true);
            r.advance(60);
        }
        if (mode === 'reverse') {
            const opacities = [source.opacity, target.opacity];
            r.workspaces[0].activate();
            assert.deepEqual([starts.get(source), starts.get(target)], opacities,
                'reversing must not reset the visible scene opacities');
        } else if (mode === 'swipe') {
            view._swipeScrollBegin();
            view._swipeScrollEnd(null, A.symbol(r, 'SwipeScrollResult').CANCEL, 1);
        } else if (mode === 'resize') {
            view._updateWorkspaceActors(false);
        } else if (mode === 'destroy') {
            finish(r);
            continue;
        }
        r.advance(500);
        assert.equal(view._animating, false);
        const active = mode === 'reverse' ? 0 : 1;
        view._workspaces.forEach((workspace, index) => {
            assert.equal(workspace.actor.visible, index === active);
            assert.equal(workspace.actor.opacity, 255);
            assert.equal(workspace.actor.transitions.length, 0);
        });
        finish(r);
    }
});

test('desktop handoff and disable request chrome updates through the public API', () => {
    const r = createRuntime();
    let updates = 0;
    r.main.layoutManager.updateChrome = () => updates++;
    r.main.layoutManager._chrome.updateRegions = () => {
        throw new Error('private chrome access');
    };
    r.modules.extension.enable();
    r.main.overview.toggleAppsLauncher();
    r.advance(301);
    r.main.overview.hide();
    r.advance(251);
    assert.equal(updates, 0, 'panel release waits for the desktop paint');
    r.stage.emit('after-paint'); r.advance(0);
    assert.equal(updates, 1);
    assert.equal(r.modalCount, 0);
    finish(r);
    assert.equal(updates, 2, 'disable also queues a public chrome refresh');
});

test('panel ownership is released only after one stable desktop paint', () => {
    const r = createRuntime();
    const panel = r.makePanel(1, 1);
    Object.assign(panel, {
        monitorIndex: 0,
        monitor: r.main.layoutManager.primaryMonitor,
        toppanelHeight: 0,
        _autohideSettings: 'intel',
        _hidden: true, _shouldShow: false, _showHideTimer: 0,
        _setClipRegion() {},
        _updatePanelVisibility() {
            this.nativeVisibilityUpdates = (this.nativeVisibilityUpdates || 0) + 1;
            this._shouldShow = false;
        },
        _queueShowHidePanel() {},
        disable() { this.disabledCalled = true; }
    });
    r.main.panelManager.panels = [panel];
    r.modules.extension.enable();
    const overview = A.overview(r);
    let hidden = 0;
    overview.connect('hidden', () => hidden++);

    r.main.overview.toggleAppsLauncher();
    r.advance(301);
    assert.equal(panel._modernOverviewMode, true);
    overview.hide();
    r.advance(251);
    assert.equal(overview.visible, false);
    assert.equal(panel._modernOverviewMode, true,
        'auto-hide panel must not resume in the same callback that unmaps Overview');
    assert.equal(hidden, 0,
        'hidden listeners must not run before the stable desktop frame');

    r.stage.emit('after-paint'); r.advance(0);
    assert.equal(panel._modernOverviewMode, false);
    assert.equal(hidden, 1);
    assert.equal(panel.nativeVisibilityUpdates, 1,
        'native auto-hide visibility should resume exactly once after paint');
    finish(r);
});

test('empty-to-occupied swipe stages the destination transparent before mapping', () => {
    const r = createWorkspaceRuntime(3);
    const view = r.overview.workspacesView;
    const source = view._workspaces[0].actor;
    const target = view._workspaces[1].actor;

    // Hidden pages normally rest opaque for non-gesture workspace switches.
    assert.equal(target.visible, false);
    assert.equal(target.opacity, 255);

    view._swipeScrollBegin();
    assert.equal(source.opacity, 255);
    assert.equal(target.visible, true,
        'the adjacent page may be mapped at gesture start for immediate response');
    assert.equal(target.opacity, 0,
        'an occupied destination must be transparent on its first mapped frame');

    view._scrollAdjustment.value = 0.08;
    view._onScroll(view._scrollAdjustment);
    assert.ok(target.opacity > 0 && target.opacity < 255,
        'destination opacity should rise only with fractional drag progress');
    assert.ok(source.opacity > target.opacity,
        'the source should still dominate near the beginning of the swipe');

    view._swipeScrollEnd(null, A.symbol(r, 'SwipeScrollResult').CANCEL, 0);
    r.advance(181);
    assert.equal(source.visible, true);
    assert.equal(source.opacity, 255);
    assert.equal(target.visible, false);
    assert.equal(target.opacity, 255,
        'hidden baseline opacity is restored only after the gesture settles');
    finish(r);
});

for (const factor of [0.5, 2, 3]) {
    test(`Overview completion follows native animation factor ${factor} exactly once`, () => {
        const r = createRuntime({ slowDownFactor: factor });
        configureWindows(r, 1, 1);
        r.modules.extension.enable();
        r.main.overview.toggle();
        const overview = A.overview(r);
        r.advance(300 * factor - 1);
        assert.equal(overview.animationInProgress, true);
        r.advance(2);
        assert.equal(overview.animationInProgress, false);
        overview.hide();
        r.advance(280 * factor - 1);
        assert.equal(overview.visible, true);
        r.advance(2);
        assert.equal(overview.visible, false);
        finish(r);
    });
}

test('slow native swipe completes through actor callbacks before its safety timer', () => {
    const r = createWorkspaceRuntime(3, { slowDownFactor: 5 });
    const view = r.overview.workspacesView;
    view._swipeScrollBegin();
    view._scrollAdjustment.value = 0.3;
    view._onScroll(view._scrollAdjustment);
    view._swipeScrollEnd(null, A.symbol(r, 'SwipeScrollResult').CANCEL, 0);
    r.advance(300);
    assert.equal(view._animating, true, 'the old unscaled fallback must not cut the animation short');
    r.advance(301);
    assert.equal(view._animating, false);
    assert.equal(view._swipeSettleTimeoutId, 0);
    finish(r);
});

test('swipe safety timer includes native slowdown when completion callbacks are missing', () => {
    const r = createWorkspaceRuntime(3, { slowDownFactor: 5 });
    const view = r.overview.workspacesView;
    for (const workspace of view._workspaces) {
        const ease = workspace.actor.ease.bind(workspace.actor);
        workspace.actor.ease = params => ease({ ...params, onComplete: undefined });
    }
    view._animateSwipeSettle(view._workspaces.map(workspace => workspace.actor.x + workspace.actor.translation_x + 30), 0);
    r.advance(739);
    assert.equal(view._animating, true);
    r.advance(2);
    assert.equal(view._animating, false);
    assert.equal(view._swipeSettleTimeoutId, 0);
    finish(r);
});

test('queued layouts share one before-redraw callback and cancel on disable', () => {
    const r = createWorkspaceRuntime();
    const overview = r.overview;
    const priorities = r.laterPriorities.length;
    let layouts = 0;
    const layout = overview._layoutContents.bind(overview);
    overview._layoutContents = (...args) => { layouts++; return layout(...args); };
    overview._queueLayout();
    overview._queueLayout();
    overview._queueLayout(true);
    assert.equal(r.laterPriorities.length, priorities + 1);
    assert.equal(r.laterPriorities.at(-1), r.imports.gi.Meta.LaterType.BEFORE_REDRAW);
    r.advance(0);
    assert.equal(layouts, 1);
    assert.equal(overview._layoutLaterId, 0);
    overview._queueLayout();
    const pending = overview._layoutLaterId;
    assert.ok(pending);
    finish(r);
    assert.equal(r.timers.has(pending), false);
    assert.equal(layouts, 1, 'a destroyed Overview must not run its pending layout');
});

test('workspace switching animates the pages and updates the logical index once', () => {
    for (const factor of [0, 1, 2]) {
        const r = createWorkspaceRuntime(3, { slowDownFactor: factor });
        const view = r.overview.workspacesView, adjustment = view._scrollAdjustment;
        let easings = 0;
        const ease = adjustment.ease.bind(adjustment);
        adjustment.ease = (...args) => { easings++; return ease(...args); };
        r.workspaces[1].activate();
        assert.equal(adjustment.value, 1);
        assert.equal(view._animatingScroll, false);
        assert.equal(easings, 0);
        if (factor > 0) {
            assert.equal(view._animating, true);
            view._swipeScrollBegin();
            adjustment.value = 0.5;
            r.advance(500 * factor);
            assert.equal(adjustment.value, 0.5, 'cancelled target must not overwrite the swipe');
        }
        finish(r);
    }
});

test('opening waits for late clone callbacks and cleans every interruption path', () => {
    for (const action of ['complete', 'destroy', 'snap', 'hide', 'apps', 'disable', 'missing']) {
        const r = openWindows(3), overview = r.overview;
        overview.hide(); r.advance(1000);
        const ease = r.Actor.prototype.ease;
        r.Actor.prototype.ease = function(params) {
            if (this._delegate?.metaWindow && this._delegate._handoffAnimating && 'translation_x' in params)
                params = { ...params, duration: params.duration + 120,
                    onComplete: action === 'missing' ? undefined : params.onComplete };
            return ease.call(this, params);
        };
        let shown = 0;
        overview.connect('shown', () => shown++);
        overview.showWorkspaces(); r.advance(300);
        assert.equal(shown, 0, action);
        assert.equal(overview.animationInProgress, true, action);
        assert.equal(overview._coverPane.visible, true, action);
        assert.equal(overview._windowEntranceSignals.length, 6, action);
        const clones = overview.workspacesView._workspaces[0]._monitors[0]._windows.slice();
        if (action === 'destroy') clones.forEach(clone => clone.destroy());
        if (action === 'snap') overview.workspacesView._workspaces[0]._monitors[0].positionWindows(0);
        if (action === 'hide') overview.hide();
        if (action === 'apps') { overview.hide(); overview.showAppGrid(); }
        if (action === 'disable') r.modules.extension.disable();
        if (action === 'missing') {
            // Historical 280 ms motion + 120 ms injected lag + 120 ms grace.
            r.advance(219); assert.equal(shown, 0);
            r.advance(1); assert.equal(shown, 1, 'bounded fallback releases missing callbacks');
        } else r.advance(500);
        assert.equal(overview._windowEntranceSignals.length, 0, action);
        assert.equal(overview._windowEntranceFallbackId, 0, action);
        if (['complete', 'destroy', 'snap'].includes(action)) {
            assert.equal(shown, 1, action);
            assert.equal(overview.animationInProgress, false, action);
        }
        if (action === 'complete') assert.ok(clones.every(clone => !clone._positionAnimating));
        if (['hide', 'disable'].includes(action)) assert.equal(shown, 0, 'stale opening callback');
        finish(r);
    }
});

test('opening pre-syncs overlay style metrics so first map avoids a trailing relayout spike', () => {
    const r = createRuntime();
    configureWindows(r, 3, 1);
    r.modules.extension.enable();
    r.main.overview.toggle();
    const overview = A.overview(r);
    const monitor = overview.workspacesView._workspaces[0]._monitors[0];
    const overlay = monitor._windows[0].overlay;
    assert.ok(overlay._styleGeometrySignature,
        'overlay style metrics should already match before opening settles');
    r.advance(400);
    assert.equal(overview.animationInProgress, false);

    let relayouts = 0;
    const origRelayout = overlay._parentActor.queue_relayout.bind(overlay._parentActor);
    overlay._parentActor.queue_relayout = () => {
        relayouts++;
        origRelayout();
    };
    overlay._onStyleChanged();
    assert.equal(relayouts, 0,
        'first-map style signal with unchanged metrics must not queue another relayout');
    assert.equal(overlay._styleRefreshId, 0);

    // During position animation, _onStyleChanged must NOT invalidate the
    // prepared overlay generation — that would cause a micro-shift when
    // overlays are unsuppressed at _showDone.
    const clone = monitor._windows[0];
    r.main.overview.toggle();
    r.advance(0);
    const monitor2 = overview.workspacesView._workspaces[0]._monitors[0];
    const clone2 = monitor2._windows[0];
    clone2._positionAnimating = true;
    const gen = clone2._overlayPreparedGeneration;
    clone2.overlay._styleGeometrySignature = '';   // force signature change
    clone2.overlay._onStyleChanged();
    assert.equal(clone2._overlayPreparedGeneration, gen,
        'overlay generation must not be invalidated while clone is position-animating');
    clone2._positionAnimating = false;
    finish(r);
});

test('exit zoom keeps activated and focused clones above lower-priority siblings', () => {
    const r = createRuntime();
    r.main.activateWindow = (win) => {
        r.shell.display.focus_window = win;
        r.main.overview.hide();
    };
    configureWindows(r, 2, 1);
    r.modules.extension.enable();
    r.main.overview.toggle();
    r.advance(400);

    const overview = A.overview(r);
    const monitor = overview.workspacesView._workspaces[0]._monitors[0];
    const [cloneA, cloneB] = monitor._windows;
    // Stack cloneB on top of cloneA initially.
    const seqA = cloneA.metaWindow.get_stable_sequence();
    const seqB = cloneB.metaWindow.get_stable_sequence();
    monitor.syncStacking({ [seqB]: 0, [seqA]: 1 });
    let children = monitor.actor.get_children();
    assert.ok(children.indexOf(cloneB.actor) > children.indexOf(cloneA.actor),
        'precondition: cloneB starts above cloneA');

    // Activating cloneA must raise cloneA immediately for the exit animation,
    // without waiting for an async X11 restacked signal.
    monitor._onCloneActivated(cloneA, 1000);
    children = monitor.actor.get_children();
    assert.ok(children.indexOf(cloneA.actor) > children.indexOf(cloneB.actor),
        'activated cloneA must be stacked above cloneB for zoomFromOverview');
    assert.ok(children.indexOf(monitor._windowOverlaysGroup) > children.indexOf(cloneA.actor),
        'overlays group must stay above window clones');

    // A stale restack during leavingOverview must not demote cloneA back under cloneB.
    monitor.syncStacking({ [seqB]: 0, [seqA]: 1 });
    children = monitor.actor.get_children();
    assert.ok(children.indexOf(cloneA.actor) > children.indexOf(cloneB.actor),
        'stale syncStacking during leavingOverview must keep cloneA on top');

    r.advance(400);
    assert.equal(overview.visible, false);

    // Reopen and close without clicking: global.display.focus_window must be promoted too.
    r.main.overview.toggle();
    r.advance(400);
    const monitor2 = overview.workspacesView._workspaces[0]._monitors[0];
    const [clone2A, clone2B] = monitor2._windows;
    monitor2.syncStacking({
        [clone2B.metaWindow.get_stable_sequence()]: 0,
        [clone2A.metaWindow.get_stable_sequence()]: 1
    });
    r.shell.display.focus_window = clone2A.metaWindow;
    r.main.overview.hide();
    children = monitor2.actor.get_children();
    assert.ok(children.indexOf(clone2A.actor) > children.indexOf(clone2B.actor),
        'zoomFromOverview must promote global.display.focus_window clone synchronously');

    r.advance(400);
    finish(r);
});

test('shortcut exit restores the stacking of a hovered non-focused preview', () => {
    const r = openWindows(3);
    const monitor = r.overview.workspacesView._workspaces[0]._monitors[0];
    const previewOrder = () => monitor.actor.get_children().filter(actor => monitor._windows.some(c => c.actor === actor));
    const desktopOrder = previewOrder();
    const [hovered, middle, focused] = desktopOrder;
    r.shell.display.focus_window = focused._delegate.metaWindow;
    hovered._delegate.setHoverScale(true, false);
    assert.ok(previewOrder().indexOf(hovered) > previewOrder().indexOf(middle));

    r.main.overview.toggle();
    assert.deepEqual(previewOrder(), desktopOrder,
        'the hover enlargement must not hold the back window above a desktop sibling');
    r.advance(400);
    assert.equal(r.overview.visible, false);
    finish(r);
});

test('Cinnamon 6.8 touchpad workspace swipes drive the open Modern Overview through Main.overview.workspacesView', () => {
    const r = createWorkspaceRuntime(3);
    const stock = r.main.overview;
    const view = r.overview.workspacesView;
    // The simulated stage does not map actors; the view registers its
    // scroll adjustment with the Overview when mapped.
    view.actor.emit('notify::mapped');
    const active = () => r.shell.workspace_manager.get_active_workspace_index();
    // ui/gestures/actions.js TrackedWorkspaceSwitchAction reads this field
    // whenever Main.overview.visible is true and compares it on each step.
    const scroller = stock.workspacesView;
    assert.ok(scroller && typeof scroller.workspaceScrollBegin === 'function',
        'an open Modern Overview exposes a workspace scroller to Cinnamon');
    const swipe = (updates, target) => {
        const setup = scroller.workspaceScrollBegin();
        assert.ok(setup, 'the swipe is accepted');
        assert.deepEqual(Array.from(setup.snapPoints), [0, 1, 2]);
        assert.equal(setup.progress, active());
        for (const progress of updates) {
            assert.equal(stock.workspacesView, scroller, 'scroller identity is stable during a swipe');
            scroller.workspaceScrollUpdate(progress);
        }
        assert.equal(view._scrollAdjustment.value, updates[updates.length - 1], 'the strip follows the fingers');
        assert.equal(active(), setup.progress, 'a held swipe does not switch workspaces');
        scroller.workspaceScrollEnd(target, 250);
        r.advance(400);
    };

    swipe([0.3, 0.6, 0.9], 1);
    assert.equal(active(), 1, 'a committed swipe activates the next workspace');
    swipe([1.2, 1.3], 1);
    assert.equal(active(), 1, 'a cancelled swipe stays on the workspace');
    swipe([0.7, 0.1], 0);
    assert.equal(active(), 0, 'a swipe back returns');
    assert.equal(view._scrollAdjustment.value, 0);

    assert.ok(scroller.workspaceScrollBegin());
    assert.equal(scroller.workspaceScrollBegin(), null, 'an overlapping swipe is refused');
    scroller.workspaceScrollUpdate(0.5);
    // Closing mid-swipe settles it and withdraws the scroller, so Cinnamon's
    // identity check skips the remaining steps.
    stock.hide();
    r.advance(600);
    assert.equal(active(), 0, 'closing cancels an unfinished swipe');
    assert.equal(stock.workspacesView, undefined, 'a closed Modern Overview exposes no scroller');
    scroller.workspaceScrollEnd(1, 250);
    r.advance(400);
    assert.equal(active(), 0, 'a late end after closing does nothing');

    stock.toggle();
    r.advance(600);
    assert.equal(stock.workspacesView, scroller, 'reopening exposes the same scroller');
    finish(r);
    assert.equal(Object.prototype.hasOwnProperty.call(stock, 'workspacesView'), false,
        'disable restores the stock field');
});

console.log(`Motion regressions: ${failed ? 'FAIL' : 'PASS'} (${passed} passed, ${failed} failed; simulated runtime)`);
if (failed) process.exitCode = 1;
