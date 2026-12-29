#!/usr/bin/env node
'use strict';
// GNOME-style Window Overview backdrop: clones move over a wallpaper that is
// darkened in its own shader (no translucent layer); the theme tint ("veil")
// only fades in once the clones settle and fades out first when closing.
const assert = require('assert/strict');
const A = require('./access');
const { configureWindows } = require('./fluidity-fixture');
const { createRuntime } = require('./runtime-harness');
let passed = 0, failed = 0;
function test(name, callback) {
    try { callback(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}
const LIGHT = {
    theme_bg_color: [245, 246, 248], theme_fg_color: [25, 29, 35],
    theme_base_color: [255, 255, 255], theme_text_color: [20, 24, 30],
    theme_selected_bg_color: [0, 153, 204], theme_selected_fg_color: [255, 255, 255]
};
const DARK = { ...LIGHT, theme_bg_color: [30, 32, 36], theme_fg_color: [245, 245, 245],
    theme_base_color: [22, 24, 30], theme_text_color: [245, 245, 245] };
const WALLPAPER = { 'picture-uri': 'file:///home/user/wall.png', 'picture-options': 'zoom',
    'primary-color': '#204060', 'secondary-color': '#000000', 'color-shading-type': 'solid' };
function start({ monitors = 2, count = 3, light = false, dimmable = true, wallpaper = WALLPAPER, wayland = false, monitorBackgroundApi = false,
    palette = light ? LIGHT : null } = {}) {
    const options = { dimmableBackground: dimmable, wallpaper, wayland, monitorBackgroundApi, ...(palette ? { gtkPalette: palette } : {}) };
    const r = createRuntime(options);
    configureWindows(r, count);
    r.main.layoutManager.monitors = Array.from({ length: monitors }, (_, index) =>
        ({ x: index * 1366, y: 0, width: 1366, height: 768 }));
    r.modules.extension.enable();
    const o = A.overview(r);
    // The desktop theme changes, as an automatic light/dark switch does.
    const setTheme = palette => {
        options.gtkPalette = palette;
        r.gtkSettings.emit('notify::gtk-theme-name');
        r.advance(0);
    };
    return { r, o, setTheme };
}
function finish(r) {
    r.modules.extension.disable();
    r.advance(1000);
    assert.equal(r.timers.size, 0, 'pending callbacks after disable');
    assert.equal(r.modalCount, 0);
    assert.deepEqual(r.errors, []);
}
const brightness = o => A.backdrop(o).dimActors[0].brightness;

test('dark theme: the shader-dimmed wallpaper reached during motion is the final look', () => {
    const { r, o } = start();
    o.show();
    assert.equal(A.backdrop(o).dimActors.length, 2, 'one wallpaper actor per monitor');
    assert.equal(A.backdrop(o).dimActors[0].background, r.dimStats.wallpapers.at(-1), 'actors share the loaded wallpaper');
    assert.equal(A.backdrop(o).dimActors[0].vignette, true, 'dark themes dim through the vignette shader');
    assert.equal(o._backgroundShade.opacity, 0, 'no translucent tint on the first frame');
    assert.equal(brightness(o), 1, 'first frame matches the desktop');
    assert.equal(A.backdrop(o).veilPending, false, 'no veil is scheduled on a dark theme');
    r.advance(150);
    assert.equal(o.animationInProgress, true);
    assert.ok(brightness(o) < 1, 'wallpaper darkens in its shader while clones move');
    r.advance(1100);
    assert.equal(o.animationInProgress, false);
    assert.equal(A.backdrop(o).dimOnly, true);
    assert.equal(o._backgroundShade.opacity, 0, 'nothing else darkens the scene once static');
    assert.ok(Math.abs(brightness(o) - 0.36) < 1e-9, 'end-of-motion dim is kept');
    assert.equal(A.backdrop(o).dimActors[0].vignette_sharpness, 0.25);
    o.hide(); r.advance(800); finish(r);
});

for (const [cinnamon, options] of [['6.6', {}], ['6.8', { dimmable: false, monitorBackgroundApi: true }]]) {
    for (const [phase, wait] of [
        ['Overview rests', () => () => {}],
        ['Overview closes', o => { o.hide(); return () => {}; }],
        ['a window is dragged', o => { o.workspacesView.isDragInProgress = () => true; return () => { delete o.workspacesView.isDragInProgress; }; }]
    ]) {
        test('Cinnamon ' + cinnamon + ': the wallpaper follows the monitors at once while ' + phase, () => {
            // The rest of the layout may wait in these moments; frames go on.
            const { r, o } = start(options);
            const layout = r.main.layoutManager, [left, right] = layout.monitors;
            const place = list => Array.from(list, m => [m.x, m.y, m.width, m.height].join());
            o.show(); r.advance(1200);
            const wallpaper = o._background.get_first_child(), look = actor => [actor.brightness, actor.opacity].join();
            const before = look(A.backdrop(o).dimActors[0]);
            const release = wait(o);
            for (const [change, monitors] of [
                ['one goes away', [left]],
                ['it comes back below', [left, { ...right, x: 0, y: 768 }]],
                ['both are larger', [{ ...left, width: 2560, height: 1440 }, { ...right, x: 2560, width: 1920, height: 1080 }]]
            ]) {
                const old = A.backdrop(o).dimActors;
                layout.monitors = monitors; layout.emit('monitors-changed');
                const actors = A.backdrop(o).dimActors;
                assert.deepEqual(place(actors), place(monitors), change);
                assert.deepEqual(place(wallpaper.children), place(monitors), change + ': nothing else stays behind');
                assert.ok(Array.from(actors).every(actor => look(actor) === before), change + ': as dark as before');
                assert.ok(Array.from(old).every(actor => actor.destroyed), change + ': the old ones are gone');
            }
            layout.monitors = []; layout.emit('monitors-changed');
            assert.ok(Array.from(A.backdrop(o).dimActors).every(actor => !actor.visible), 'no monitor at all');
            layout.monitors = [left, right]; layout.emit('monitors-changed');
            assert.deepEqual(place(A.backdrop(o).dimActors), place([left, right]));
            assert.ok(Array.from(A.backdrop(o).dimActors).every(actor => actor.visible));
            release();
            o.hide(); r.advance(1000); finish(r);
        });
    }
}

test('veil/dim trade keeps the transmitted wallpaper on a straight line', () => {
    const { r, o } = start();
    o.show(); r.advance(1200);
    A.backdrop(o).setDimLevel(A.backdrop(o).dimForVeil(0.5));
    assert.ok(Math.abs(brightness(o) * (1 - 0.85 * 0.5) - (0.36 + 0.15) / 2) < 1e-9, 'no brightness bulge during the swap');
    A.backdrop(o).setDimLevel(A.backdrop(o).dimForVeil(0));
    assert.ok(Math.abs(brightness(o) - 0.36) < 1e-9);
    A.backdrop(o).setDimLevel(A.backdrop(o).dimForVeil(1));
    assert.equal(brightness(o), 1);
    A.backdrop(o).setDimLevel(1);
    o.hide(); r.advance(800); finish(r);
});

test('dark closing only brightens the wallpaper back, never paints the tint', () => {
    const { r, o } = start();
    o.show(); r.advance(1200);
    o.hide();
    let maxShade = 0;
    for (let t = 0; t < 400; t += 20) { r.advance(20); if (o._backgroundShade) maxShade = Math.max(maxShade, o._backgroundShade.opacity); }
    assert.equal(maxShade, 0, 'no translucent layer while clones return');
    r.advance(1000);
    assert.equal(o.visible, false);
    assert.equal(A.backdrop(o).dimActors.length, 0, 'scene released with the desktop');
    finish(r);
});

test('light theme closing drops the veil within 70 ms', () => {
    const { r, o } = start({ light: true });
    o.show(); r.advance(1200);
    assert.equal(o._backgroundShade.opacity, 255);
    o.hide();
    r.advance(75);
    assert.equal(o.visible, true);
    assert.equal(o._backgroundShade.opacity, 0, 'veil gone before most of the clone motion');
    r.advance(1000); finish(r);
});

test('dark theme: Apps keeps the Windows shader dim, so switching views keeps the tone', () => {
    const { r, o } = start();
    o.show(); r.advance(1200);
    assert.equal(A.backdrop(o).dimOnly, true);
    o.showAppGrid();
    assert.equal(o._viewMode, 'apps');
    r.advance(600);
    assert.equal(o._backgroundShade.opacity, 0, 'no theme tint swapped in');
    assert.ok(Math.abs(brightness(o) - 0.36) < 1e-9, 'same dim as Windows');
    o.showWorkspaces();
    r.advance(600);
    assert.equal(o._viewMode, 'workspaces');
    assert.equal(A.backdrop(o).dimOnly, true);
    assert.equal(o._backgroundShade.opacity, 0);
    assert.ok(Math.abs(brightness(o) - 0.36) < 1e-9);
    o.hide(); r.advance(800); finish(r);
});

test('dark theme: opening straight into Apps settles on the shader dim', () => {
    const { r, o } = start();
    o.showAppGrid();
    assert.equal(o._viewMode, 'apps');
    r.advance(1200);
    assert.equal(A.backdrop(o).dimOnly, true);
    assert.equal(o._backgroundShade.opacity, 0);
    assert.ok(Math.abs(brightness(o) - 0.36) < 1e-9);
    o.hide(); r.advance(800); finish(r);
});

test('light theme: Apps keeps the same light veil as Windows', () => {
    const { r, o } = start({ light: true });
    o.show(); r.advance(1200);
    assert.equal(o._backgroundShade.opacity, 255);
    o.showAppGrid(); r.advance(600);
    assert.equal(o._backgroundShade.opacity, 255);
    assert.equal(brightness(o), 1);
    o.hide(); r.advance(800); finish(r);
});

test('light theme keeps the wallpaper as is during motion and adds the light veil at the end', () => {
    const { r, o } = start({ light: true });
    o.show();
    assert.equal(A.backdrop(o).dimActors[0].vignette, false, 'a shader can only darken: light themes do not dim');
    assert.equal(o._backgroundShade.opacity, 0);
    r.advance(200);
    assert.equal(brightness(o), 1);
    assert.equal(o._backgroundShade.opacity, 0, 'no veil while clones move');
    r.advance(1000);
    assert.equal(o._backgroundShade.opacity, 255, 'light veil once static');
    o.hide(); r.advance(800); finish(r);
});

test('switching to Apps during the opening ends on the same dim as Windows', () => {
    const { r, o } = start();
    o.show(); r.advance(60);
    o.showAppGrid();
    assert.equal(o._viewMode, 'apps');
    assert.equal(A.backdrop(o).veilPending, false);
    r.advance(600);
    assert.equal(o._backgroundShade.opacity, 0, 'no theme tint');
    assert.ok(Math.abs(brightness(o) - 0.36) < 1e-9);
    r.advance(800);
    o.hide(); r.advance(800); finish(r);
});

test('a close reversed into Windows dims again without a tint flash', () => {
    const { r, o } = start();
    o.show(); r.advance(1200);
    o.hide(); r.advance(60);
    o.show();
    assert.equal(o._backgroundShade.opacity, 0, 'reversal does not restore the old tint baseline');
    r.advance(1200);
    assert.equal(o.visible, true);
    assert.equal(A.backdrop(o).dimOnly, true);
    assert.ok(Math.abs(brightness(o) - 0.36) < 1e-9);
    o.hide(); r.advance(800); finish(r);
});

test('wallpaper settings are mapped to Meta.Background and reloaded on change', () => {
    const { r, o } = start({ wallpaper: { ...WALLPAPER, 'picture-options': 'spanned',
        'color-shading-type': 'vertical', 'secondary-color': '#102030' } });
    const first = r.dimStats.wallpapers.at(-1);
    const kinds = first.calls.map(call => call[0]);
    assert.deepEqual(kinds, ['gradient', 'file']);
    assert.equal(first.calls[0][1], 1, 'vertical shading');
    assert.equal(first.calls[1][2], 6, 'spanned style');
    const loads = r.dimStats.wallpapers.length;
    for (const key of ['picture-uri', 'picture-options', 'primary-color'])
        A.backdrop(o).wallpaperSettings.emit('changed', key);
    r.advance(0);
    assert.equal(r.dimStats.wallpapers.length, loads + 1, 'choosing a wallpaper decodes it once, not once per key');
    assert.notEqual(r.dimStats.wallpapers.at(-1), first, 'new source after a wallpaper change');
    finish(r);
    assert.equal(A.backdrop(o).wallpaperSettings, null, 'settings listener released on disable');
});

test('a colour-only desktop loads no file', () => {
    const { r } = start({ wallpaper: { ...WALLPAPER, 'picture-options': 'none' } });
    assert.deepEqual(r.dimStats.wallpapers.at(-1).calls.map(call => call[0]), ['color']);
    finish(r);
});

test('without the Muffin primitives the translucent tint path is kept', () => {
    const { r, o } = start({ dimmable: false });
    o.show();
    assert.equal(A.backdrop(o).dimActors.length, 0);
    assert.ok(o._backgroundShade.opacity > 0, 'previous tint handoff');
    r.advance(1200); o.hide(); r.advance(800); finish(r);
});

test('disabling Overview animations skips every timeline', () => {
    const { r, o } = start();
    r.main.animations_enabled = false;
    o.show(); r.advance(50);
    assert.equal(o._backgroundShade.opacity, 0, 'same final look as the animated opening');
    assert.ok(Math.abs(brightness(o) - 0.36) < 1e-9);
    assert.equal(r.dimStats.timelines, 0, 'no timeline without animations');
    o.hide(); r.advance(800); finish(r);
});

test('disable during the opening stops the dim timeline', () => {
    const { r, o } = start();
    o.show(); r.advance(40);
    finish(r);
    assert.equal(A.backdrop(o).dimActors.length, 0);
});

test('Apps from the desktop stops painting the covered live windows once opaque', () => {
    const { r, o } = start();
    const wg = r.shell.window_group;
    r.main.overview.toggleAppsLauncher();
    assert.equal(o._viewMode, 'apps');
    assert.equal(wg.visible, true, 'live windows show through the fade-in');
    r.advance(1200);
    assert.equal(o.animationInProgress, false);
    assert.equal(o._background.opacity, 255);
    assert.equal(wg.visible, false, 'opaque Apps backdrop: windows are not painted');
    o.hide();
    assert.equal(wg.visible, true, 'restored before the close fade reveals the desktop');
    r.advance(800);
    assert.equal(o.visible, false);
    assert.equal(wg.visible, true);
    finish(r);
});

test('Apps reopened after a close hides the covered windows again', () => {
    const { r, o } = start();
    const wg = r.shell.window_group;
    o.show(); r.advance(1200);
    o.showAppGrid(); r.advance(600);
    assert.equal(wg.visible, false);
    o.hide(); r.advance(40);
    assert.equal(wg.visible, true);
    o.show(); r.advance(1200);
    assert.equal(o.visible, true);
    assert.equal(wg.visible, false, 'reopened Apps covers the desktop again');
    o.hide(); r.advance(800);
    assert.equal(wg.visible, true);
    finish(r);
});

test('without opaque wallpaper coverage the live windows stay mapped in Apps', () => {
    const r = createRuntime();
    r.imports.gi.Meta.is_wayland_compositor = () => true;
    r.modules.extension.enable();
    const o = A.overview(r);
    r.main.overview.toggleAppsLauncher(); r.advance(1200);
    assert.equal(o._viewMode, 'apps');
    if (!o._backgroundHasDesktopCoverage && !o._solidWindowBackdrop)
        assert.equal(r.shell.window_group.visible, true);
    o.hide(); r.advance(800);
    assert.equal(r.shell.window_group.visible, true);
    finish(r);
});

test('Wayland uses the same shader-dimmed wallpaper as X11', () => {
    const { r, o } = start({ wayland: true });
    assert.equal(r.imports.gi.Meta.is_wayland_compositor(), true);
    assert.equal(r.dimStats.wallpapers.length, 1, 'wallpaper loaded at enable on Wayland');
    o.show();
    assert.equal(A.backdrop(o).dimActors.length, 2, 'one Meta.BackgroundActor per monitor');
    assert.equal(o._backgroundHasDesktopCoverage, true);
    assert.equal(o._solidWindowBackdrop, false, 'no opaque fallback fill');
    assert.equal(o._backgroundShade.opacity, 0, 'no translucent tint on the first frame');
    r.advance(1250);
    assert.ok(Math.abs(brightness(o) - 0.36) < 1e-9);
    assert.equal(r.shell.window_group.visible, false);
    o.hide(); r.advance(800);
    assert.equal(r.shell.window_group.visible, true);
    finish(r);
});

// Cinnamon 6.8: Muffin has no Meta.Background, only the per-monitor
// compositor background (Meta.create_background_for_monitor).
const CINNAMON_68 = { dimmable: false, wayland: true, monitorBackgroundApi: true };

test('Cinnamon 6.8 dims the compositor background through its opacity over black', () => {
    const { r, o } = start(CINNAMON_68);
    assert.equal(r.dimStats.wallpapers.length, 0, 'no Meta.Background to load');
    o.show();
    const actors = A.backdrop(o).dimActors;
    assert.equal(actors.length, 2, 'one compositor background per monitor');
    assert.equal(A.backdrop(o).opacityDim, true);
    const container = actors[0].get_parent();
    assert.equal(container.background_color.alpha, 255, 'opaque black under the wallpaper');
    assert.equal(container.background_color.red + container.background_color.green + container.background_color.blue, 0);
    assert.equal(o._backgroundHasDesktopCoverage, true);
    assert.equal(o._backgroundShade.opacity, 0, 'no translucent tint on the first frame');
    assert.equal(actors[0].opacity, 255, 'first frame matches the desktop');
    r.advance(150);
    assert.ok(actors[0].opacity < 255, 'wallpaper darkens while clones move');
    r.advance(1100);
    assert.equal(A.backdrop(o).dimOnly, true);
    assert.equal(o._backgroundShade.opacity, 0, 'nothing else darkens the scene once static');
    assert.equal(actors[1].opacity, Math.round(255 * 0.36), 'same end brightness as the shader dim');
    o.hide();
    let maxShade = 0;
    for (let t = 0; t < 400; t += 20) { r.advance(20); maxShade = Math.max(maxShade, o._backgroundShade?.opacity ?? 0); }
    assert.equal(maxShade, 0, 'closing only brightens the wallpaper back');
    r.advance(1000);
    assert.equal(A.backdrop(o).dimActors.length, 0);
    assert.equal(A.backdrop(o).opacityDim, false);
    finish(r);
});

test('Cinnamon 6.8 on X11 paints one of the two equal layers of the root wallpaper', () => {
    // MetaX11BackgroundActor stacks two copies of the picture for its own
    // cross-fade. Both blended over black end at 1 - (1 - 0.36)^2 = 0.59.
    for (const wayland of [false, true]) {
        const { r, o } = start({ ...CINNAMON_68, wayland });
        const create = r.imports.gi.Meta.create_background_for_monitor;
        r.imports.gi.Meta.create_background_for_monitor = (...args) => {
            const actor = create(...args);
            if (actor) { actor.add_actor(new r.Actor()); actor.add_actor(new r.Actor()); }
            return actor;
        };
        o.show(); r.advance(1250);
        const layers = () => JSON.stringify(A.backdrop(o).dimActors.map(actor => actor.get_children().map(child => child.visible)));
        // The upper layer is the one that fades a new wallpaper in. On
        // Wayland the children are different surfaces, not copies.
        const expected = JSON.stringify([[wayland, true], [wayland, true]]);
        assert.equal(layers(), expected);
        A.backdrop(o).followMonitors();
        assert.equal(layers(), expected, 'also after the monitors changed');
        o.hide(); r.advance(1000); finish(r);
    }
});

test('Cinnamon 6.8 light theme keeps the wallpaper as is and adds the light veil', () => {
    const { r, o } = start({ ...CINNAMON_68, light: true });
    o.show(); r.advance(1250);
    assert.equal(A.backdrop(o).dimActors[0].opacity, 255, 'opacity cannot lighten: no dim on light themes');
    assert.equal(o._backgroundShade.opacity, 255);
    o.hide(); r.advance(1000); finish(r);
});

test('Cinnamon 6.8 with a monitor missing its background keeps the tint path', () => {
    const { r, o } = start(CINNAMON_68);
    r.imports.gi.Meta.create_background_for_monitor = (_display, index) => index === 0 ? new r.Actor() : null;
    o.show();
    assert.equal(A.backdrop(o).dimActors.length, 0);
    r.advance(1200); o.hide(); r.advance(800); finish(r);
});

for (const [name, options] of [['shader', {}], ['Cinnamon 6.8', CINNAMON_68]]) {
    const shown = o => {
        const actor = A.backdrop(o).dimActors[0];
        return options === CINNAMON_68 ? actor.opacity / 255 : actor.vignette ? actor.brightness : 1;
    };
    const looksDark = (o, when) => {
        assert.ok(Math.abs(shown(o) - 0.36) < 0.005, `${when}: the wallpaper is dimmed`);
        assert.equal(o._backgroundShade.opacity, 0, `${when}: and nothing tints it`);
    };
    const looksLight = (o, when) => {
        assert.equal(shown(o), 1, `${when}: the wallpaper is not dimmed`);
        assert.equal(o._backgroundShade.opacity, 255, `${when}: the light veil covers it`);
    };

    test(`${name}: the backdrop follows a theme that turns light or dark while Overview is open`, () => {
        for (const open of ['show', 'showAppGrid']) {
            const { r, o, setTheme } = start({ ...options, palette: DARK });
            o[open](); r.advance(1300);
            looksDark(o, open);
            setTheme(LIGHT); looksLight(o, `${open}, turned light`);
            setTheme(DARK); looksDark(o, `${open}, turned dark again`);
            o.hide(); r.advance(1000); finish(r);
        }
        const { r, o, setTheme } = start({ ...options, palette: LIGHT });
        o.show(); r.advance(1300);
        setTheme(DARK); looksDark(o, 'opened light, turned dark');
        o.hide(); r.advance(1000); finish(r);
    });

    test(`${name}: a theme change during the opening ends in the new theme's backdrop`, () => {
        for (const open of ['show', 'showAppGrid']) for (const light of [false, true]) {
            const { r, o, setTheme } = start({ ...options, palette: light ? LIGHT : DARK });
            o[open](); r.advance(60);
            assert.equal(o.animationInProgress, true);
            setTheme(light ? DARK : LIGHT);
            r.advance(1300);
            (light ? looksDark : looksLight)(o, `${open}, changed while opening`);
            o.hide(); r.advance(1000); finish(r);
        }
    });

    test(`${name}: a theme change during the closing does not bring the veil back`, () => {
        const { r, o, setTheme } = start({ ...options, palette: DARK });
        o.show(); r.advance(1300);
        o.hide(); r.advance(60);
        assert.equal(o.visible, true);
        setTheme(LIGHT);
        assert.equal(o._backgroundShade.opacity, 0);
        r.advance(1000); assert.equal(o.visible, false); finish(r);
    });
}

// Decoding a picture takes seconds on slow machines.
function slowImages(r) {
    const images = [];
    r.imports.gi.Meta.BackgroundImageCache = { get_default: () => ({ load: file => {
        const image = new r.Actor();
        Object.assign(image, { file, ready: false, is_loaded: () => image.ready,
            finish() { image.ready = true; image.emit('loaded'); } });
        images.push(image);
        return image;
    } }) };
    return images;
}

test('a wallpaper chosen while Overview is open replaces the shown one once it is decoded', () => {
    const { r, o } = start();
    const images = slowImages(r), before = r.dimStats.wallpapers.at(-1);
    const shown = () => A.backdrop(o).dimActors.map(actor => actor.background);
    const change = () => { A.backdrop(o).wallpaperSettings.emit('changed'); r.advance(0); };
    o.show(); r.advance(1300);
    change();
    assert.notEqual(r.dimStats.wallpapers.at(-1), before);
    assert.ok(shown().every(background => background === before), 'the old picture stays while the new one decodes');
    // A second choice overtakes the first one, whatever finishes first.
    change();
    const newest = r.dimStats.wallpapers.at(-1);
    images[0].finish();
    assert.ok(shown().every(background => background === before), 'an overtaken choice is never shown');
    images[1].finish();
    assert.ok(shown().every(background => background === newest), 'every monitor shows the new picture');
    assert.ok(Math.abs(brightness(o) - 0.36) < 1e-9, 'dimmed as before');
    o.hide(); r.advance(1000);

    // Opening before the picture is decoded shows the previous one, not a flat color.
    change(); o.show(); r.advance(100);
    assert.ok(shown().every(background => background === newest));
    o.hide(); r.advance(1000);
    const wallpapers = r.dimStats.wallpapers.length;
    finish(r);
    images[2].finish();
    assert.equal(r.dimStats.wallpapers.length, wallpapers);
    assert.deepEqual(r.errors, [], 'a picture decoded after disable is ignored');
});

console.log(`Dim backdrop regressions: ${failed ? 'FAIL' : 'PASS'} (${passed} passed, ${failed} failed; simulated runtime)`);
if (failed) process.exitCode = 1;
