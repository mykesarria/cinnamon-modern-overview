#!/usr/bin/env node
'use strict';
const assert = require('assert/strict');
const A = require('./access');
const fs = require('fs');
const path = require('path');
const { createRuntime } = require('./runtime-harness');
let passed = 0;
function test(name, callback) { callback(); passed++; console.log('PASS ' + name); }
function setup(options = {}) {
    const r = createRuntime(options);
    const entries = Array.from({ length: 200 }, (_, index) => ({
        ...A.symbol(r, '_buildAppSearchMetadata')('Application ' + index, '', '', index + '.desktop'),
        app: { get_name: () => 'Application ' + index, get_n_windows: () => 0, activate() {} }
    }));
    A.owner(r, 'getAppCatalog').getAppCatalog = () => entries;
    r.main.panelManager.panels = [];
    r.resize = (width, height, monitors) => {
        const primary = { x: 0, y: 0, width, height };
        r.main.layoutManager.monitors = monitors || [primary];
        r.main.layoutManager.primaryMonitor = r.main.layoutManager.monitors[0];
        r.shell.screen_width = width; r.shell.screen_height = height;
        r.main.layoutManager.emit('monitors-changed');
    };
    r.resize(options.width || 1366, options.height || 768);
    r.shell.ui_scale = options.scale || 1;
    r.modules.extension.enable(); r.main.overview.toggle(); r.advance(600);
    r.overview = A.overview(r);
    r.overview._prepareViewMode('apps'); // Exercise geometry for both mounted tabs.
    r.overview.appGrid._scrollView.get_vscroll_bar().get_adjustment().page_size = r.overview.appGrid.actor.height;
    r.finish = () => {
        r.modules.extension.disable(); r.advance(1000);
        while (r.io.length) r.io.shift()();
        assert.equal(r.timers.size, 0);
        assert.equal(r.modalCount, 0);
        assert.equal(r.stage._handlers.size, 0);
        assert.deepEqual(r.errors, []);
    };
    return r;
}
function assertBounds(r) {
    const o = r.overview, m = r.main.layoutManager.primaryMonitor;
    for (const actor of [o.searchEntry, o._viewSwitcher, o.appGrid.actor, o.searchResultsPanel.actor]) {
        assert.ok([actor.x, actor.y, actor.width, actor.height].every(Number.isFinite));
        assert.ok(actor.width > 0 && actor.height > 0);
        assert.ok(actor.x >= m.x && actor.y >= m.y);
        assert.ok(actor.x + actor.width <= m.x + m.width + 0.01);
        assert.ok(actor.y + actor.height <= m.y + m.height + 0.01);
    }
    assert.ok(o.appGrid.actor.y >= o._viewSwitcher.y + o._viewSwitcher.height);
    assert.ok(o._viewSwitcher.y >= o.searchEntry.y + o.searchEntry.height);
    for (const workspace of o.workspacesView._workspaces)
        workspace._monitors.forEach((monitor, index) => {
            const m = r.main.layoutManager.monitors[index];
            assert.ok(monitor._dropRect.height > 0);
            assert.ok(monitor._dropRect.y >= m.y);
            assert.ok(monitor._dropRect.y + monitor._dropRect.height <= m.y + m.height + 0.01);
        });
}

test('header, grid, search and workspace bounds fit nine aspect/resolution pairs at two scales', () => {
    for (const [width, height] of [[320,480],[640,360],[1024,600],[1366,768],[1920,1080],
        [3440,1440],[5120,1440],[1080,1920],[3840,2160]]) {
        for (const scale of [1,2]) {
            const r = setup({ width, height, scale });
            r.overview.showAppGrid(); r.advance(300);
            assertBounds(r);
            const grid = r.overview.appGrid;
            assert.ok(grid._ncols >= 1 && grid._ncols <= 20);
            const node = grid._rowsBox.get_theme_node();
            const scrollbar = grid._scrollView.get_vscroll_bar().get_preferred_width(-1)[1];
            assert.ok(grid._ncols * grid._cellWidth + (grid._ncols - 1) * grid._columnGap <=
                grid.actor.width - node.get_padding(2) - node.get_padding(3) - scrollbar + 0.01);
            assert.equal(grid._gridRows[0].box.get_theme_node().get_length('spacing'), grid._columnGap,
                'HiDPI must not apply scaling twice to native theme spacing');
            const icon = grid._buttons[0].get_first_child().get_first_child();
            assert.ok(icon.get_preferred_width(-1)[1] <= grid._cellWidth,
                'native app icons must fit the cell after applying display scale');
            assert.ok(icon.icon_size <= 64, 'app icon API expects a logical size');
            r.overview.searchEntry.set_text('2+2'); r.advance(170);
            const iconBin = r.overview.searchResultsPanel._selectedResult.get_first_child().get_first_child();
            assert.ok(iconBin.get_first_child().get_preferred_width(-1)[1] <= iconBin.width,
                'the result icon container must scale with its native icon');
            r.finish();
        }
    }
});

test('text-bearing Overview chrome stays on integer stage pixels', () => {
    for (const [width, height] of [[1366,768],[1920,1080],[2560,1440]]) {
        const r = setup({ width, height });
        const o = r.overview;
        for (const actor of [o.searchEntry, o._viewSwitcher, o.appGrid.actor, o.searchResultsPanel.actor]) {
            for (const value of [actor.x, actor.y, actor.width, actor.height])
                assert.equal(Number.isInteger(value), true, 'text-bearing chrome must not be composed at fractional coordinates');
        }
        assert.equal(o._viewSwitcher.get_theme_node().get_length('spacing'), 4);
        r.finish();
    }
});


test('search card follows rendered result density instead of filling the workspace', () => {
    const r = setup({ width: 1920, height: 1080 });
    const panel = r.overview.searchResultsPanel;
    const maxHeight = r.overview.appGrid.actor.height;

    r.overview._focusSearchEntry();
    r.overview.searchEntry.set_text('google.com');
    r.advance(170);
    const singleHeight = panel.actor.height;
    assert.ok(singleHeight >= 88 && singleHeight <= 140,
        'one Web result should use a compact card rather than a full-height surface');
    assert.ok(singleHeight < maxHeight / 2,
        'single-result search must leave the unused workspace visually open');

    r.overview.searchEntry.set_text('Application');
    r.advance(170);
    const manyHeight = panel.actor.height;
    assert.ok(manyHeight > singleHeight,
        'the card should grow when additional result rows are rendered');
    assert.ok(manyHeight <= maxHeight,
        'dense results must stay capped to the available workspace height');
    r.finish();
});

test('short search viewports preserve intrinsic row heights through font and width changes', () => {
    const r = setup({ width: 1280, height: 720 });
    r.overview.searchEntry.set_text('Application'); r.advance(170);
    const panel = r.overview.searchResultsPanel;
    const selected = panel._selectedResult;
    let intrinsic = 64;
    // Native St.Button can report only its padding as minimum; StViewport
    // allocates from that minimum rather than the text's natural height.
    for (const section of panel._sections.values()) for (const button of section.rows.get_children()) {
        button.get_preferred_height = () => button.height < 0
            ? [22, intrinsic] : [button.height, button.height];
    }
    for (const [width, height, rowHeight] of [[742, 320, 64], [460, 180, 96], [742, 320, 48]]) {
        intrinsic = rowHeight;
        panel.setAvailableSize(width, height);
        assert.ok(panel.actor.height <= height);
        for (const section of panel._sections.values()) for (const button of section.rows.get_children()) {
            assert.equal(button.get_preferred_height(width)[0], intrinsic,
                'the scrollable minimum must contain the complete row, even after the font shrinks');
        }
        assert.equal(panel._selectedResult, selected);
    }
    r.finish();
});

test('compact search sizing includes the card border instead of creating a tiny scroll range', () => {
    const r = setup();
    r.overview.searchEntry.set_text('google.com'); r.advance(170);
    const panel = r.overview.searchResultsPanel;
    panel._content.get_preferred_height = () => [140, 140];
    panel._card.get_preferred_height = () => [0, 142];
    panel.setAvailableSize(742, 500);
    assert.equal(panel.actor.height, 142);
    r.finish();
});

test('an HD primary monitor uses its own workarea in a mixed-resolution desktop', () => {
    const r = setup({ width: 1280, height: 720 });
    r.resize(3200, 1080, [{ x: 0, y: 0, width: 1280, height: 720 },
        { x: 1280, y: 0, width: 1920, height: 1080 }]);
    r.main.panelManager.panels = [{ monitorIndex: 0, panelPosition: r.imports.gi.St.Side.TOP,
        actor: new r.Actor({ height: 30 }) }, { monitorIndex: 0,
        panelPosition: r.imports.gi.St.Side.BOTTOM, actor: new r.Actor({ height: 48 }) }];
    r.overview._queueLayout(true); r.advance(0);
    r.overview.searchEntry.set_text('Application'); r.advance(170);
    assertBounds(r);
    assert.ok(r.overview.searchEntry.y >= 30);
    const panel = r.overview.searchResultsPanel.actor;
    assert.ok(panel.y + panel.height <= 720 - 48);
    r.main.layoutManager.primaryIndex = 1;
    r.main.layoutManager.primaryMonitor = r.main.layoutManager.monitors[1];
    r.main.layoutManager.emit('monitors-changed'); r.advance(0);
    assertBounds(r);
    assert.equal(r.overview.searchEntry.get_text(), 'Application');
    r.finish();
});

test('resolution changes keep the focused application and Overview open', () => {
    const r = setup({ width: 1920, height: 1080 });
    r.overview.showAppGrid(); r.advance(300);
    const grid = r.overview.appGrid;
    grid._focusButtonAt(77); r.advance(0);
    const app = r.stage.get_key_focus()._overviewApp;
    const columns = grid._ncols;
    r.resize(640, 360); r.advance(0);
    assert.equal(r.overview.visible, true);
    assert.equal(r.stage.get_key_focus()._overviewApp, app);
    assert.ok(grid._ncols < columns);
    assertBounds(r);
    r.finish();
});

test('hotplug rebuilds workspace monitors while retaining the current query and text focus', () => {
    const r = setup();
    r.overview._focusSearchEntry(); r.overview.searchEntry.set_text('Application 3'); r.advance(170);
    const panel = r.overview.searchResultsPanel;
    const selected = panel._selectedResult;
    const firstView = r.overview.workspacesView;
    r.resize(1920,1080,[{x:0,y:0,width:1280,height:720},{x:1280,y:0,width:640,height:1080}]);
    r.advance(0);
    assert.equal(r.overview.visible, true);
    assert.equal(r.overview._viewMode, 'search');
    assert.equal(panel._selectedResult, selected);
    assert.equal(r.overview.searchEntry.get_text(), 'Application 3');
    assert.equal(r.stage.get_key_focus(), r.overview.searchEntry.clutter_text);
    assert.equal(firstView.actor.destroyed, true);
    assert.equal(r.overview.workspacesView._workspaces[0]._monitors.length, 2);
    assertBounds(r);
    r.resize(800,600); r.advance(0);
    assert.equal(r.overview.workspacesView._workspaces[0]._monitors.length, 1);
    assertBounds(r);
    r.finish();
});

test('large translated labels and a changed font scale reflow without clearing search', () => {
    const options = { width: 800, height: 600, fontScale: 1,
        translations: { Windows: 'Sehr lange übersetzte Fensterbezeichnung', Applications: 'Sehr lange Anwendungsbezeichnung' } };
    const r = setup(options);
    r.overview.showAppGrid(); r.advance(300);
    const columns = r.overview.appGrid._ncols;
    r.overview.searchEntry.set_text('2+2'); r.advance(170);
    options.fontScale = 2.5;
    r.overview._group.emit('style-changed');
    r.overview.appGrid._rowsBox.emit('style-changed');
    r.advance(0);
    assertBounds(r);
    assert.equal(r.overview.searchEntry.get_text(), '2+2');
    assert.ok(r.overview.appGrid._ncols < columns);
    r.finish();
});

test('hotplug during a view transition settles the latest view without a stale actor callback', () => {
    const r = setup();
    r.overview.showAppGrid();
    r.resize(1920,1080,[{x:0,y:0,width:1280,height:720},{x:1280,y:0,width:640,height:1080}]);
    r.advance(0);
    r.overview.showWorkspaces();
    r.overview.showAppGrid();
    r.advance(600);
    assert.equal(r.overview._viewMode, 'apps');
    assert.equal(r.overview.appGrid.actor.visible, true);
    assert.equal(r.overview.appGrid.actor.opacity, 255);
    assert.equal(r.overview.workspacesView.actor.visible, false);
    assert.equal(r.overview.searchResultsPanel.actor.visible, false);
    r.finish();
});

test('relayout is deferred while DND owns a window and resumed after drag end', () => {
    const r = setup();
    const view = r.overview.workspacesView;
    const originalWidth = r.overview.appGrid.actor.width;
    r.imports.ui.dnd.isDragging = () => true;
    view._dragSource = { metaWindow: {} };
    r.resize(800,600); r.advance(0);
    assert.equal(r.overview.appGrid.actor.width, originalWidth);
    assert.equal(r.overview._layoutPending, true);
    view._dragSource = null;
    view.emit('workspace-drag-ended'); r.advance(0);
    assert.equal(r.overview._layoutPending, false);
    assertBounds(r);
    r.finish();
});

test('queued theme/display relayout cannot access actors after disable', () => {
    const r = setup();
    r.resize(800,600);
    r.overview._group.emit('style-changed');
    assert.ok(r.overview._layoutLaterId);
    r.finish();
});

test('RTL app navigation follows visual left/right and still reaches the full catalog', () => {
    const r = setup({ rtl: true, translations: { Windows: 'النوافذ', Applications: 'التطبيقات' } });
    r.overview.showAppGrid(); r.advance(300);
    const grid = r.overview.appGrid;
    grid._focusButtonAt(0);
    grid._onButtonKeyPress(grid._buttons[0], { get_key_symbol: () => r.imports.gi.Clutter.KEY_Left, get_state: () => 0 });
    assert.equal(r.stage.get_key_focus()._overviewGridIndex, 1);
    grid._onButtonKeyPress(grid._buttons[1], { get_key_symbol: () => r.imports.gi.Clutter.KEY_Right, get_state: () => 0 });
    assert.equal(r.stage.get_key_focus()._overviewGridIndex, 0);
    grid.focusLast();
    assert.equal(r.stage.get_key_focus()._overviewGridIndex, 199);
    r.finish();
});

test('gettext supports bundled and Spices catalog paths and falls back to Cinnamon strings', () => {
    const manualPath = '/test path/extensions/modern-overview@mykesarria';
    const r = setup({ existingFiles: [manualPath + '/locale'], translations: { Applications: 'Aplicativos' },
        coreTranslations: { Restore: 'Restaurar' } });
    const bindings = [];
    r.imports.gettext.bindtextdomain = (domain, directory) => bindings.push([domain, directory]);
    r.modules.extension.init({path: manualPath});
    r.modules.extension.init({path: '/spices/modern-overview@mykesarria'});
    assert.deepEqual(bindings, [['modern-overview@mykesarria', manualPath + '/locale'],
        ['modern-overview@mykesarria', '/test-home/.local/share/locale']]);
    assert.equal(A.symbol(r, 'translate')('Applications'), 'Aplicativos');
    assert.equal(A.symbol(r, 'translate')('Restore'), 'Restaurar');
    assert.equal(A.symbol(r, 'translate')('Unknown message'), 'Unknown message');
    r.finish();
});

test('project selectors preserve adaptive backdrop and visible result selection', () => {
    const r = setup();
    // Adaptive backdrop uses theme-derived colors, not hardcoded values.
    // With the default dark palette (base=rgb(20,23,34)), the backdrop should
    // contain a gradient computed from mix(base, black, ...) values.
    assert.match(r.overview._backgroundShade.style, /background-gradient-direction: vertical/);
    assert.match(r.overview._backgroundShade.style, /background-gradient-start: rgba\(/);
    assert.match(r.overview._backgroundShade.style, /background-gradient-end: rgba\(/);
    assert.equal(r.overview.searchEntry.name, 'cmo-search-entry');
    assert.equal(r.overview.searchResultsPanel._card.style_class, 'cmo-search-card');
    r.overview.searchEntry.set_text('Application 1'); r.advance(170);
    const row = r.overview.searchResultsPanel._selectedResult;
    assert.ok(row.pseudoClasses.has('active'));
    assert.match(row.style, /background-color: rgba\(120,174,237/);
    const runtime = process.env.CMO_RUNTIME_ROOT || path.resolve(__dirname, '../dist/modern-overview@mykesarria');
    const text = ['overview.js','appGrid.js','appContextMenu.js','searchResults.js','stylesheet.css']
        .map(file => fs.readFileSync(path.join(runtime,file),'utf8')).join('\n');
    assert.doesNotMatch(text, /style_class: ['"](?:popup-menu-content|menu-search-entry|popup-menu-item appmenu)/);
    assert.match(text, /border-radius: 22px/);
    assert.doesNotMatch(text, /hint_text: ['"]|label: ['"](?:Janelas|Aplicativos)|text: ['"](?:Pesquisar|Abrir)/);
    r.finish();
});

test('theme changes import only colors without changing query, focus or bounds', () => {
    const options = { palette: {base:{red:20,green:23,blue:34,alpha:255},text:{red:247,green:248,blue:252,alpha:255}} };
    const r = setup(options);
    r.overview.searchEntry.set_text('Application'); r.overview._focusSearchEntry(); r.advance(170);
    const entry = r.overview.searchEntry;
    const row = r.overview.searchResultsPanel._selectedResult;
    const geometry = [entry.x,entry.y,entry.width,entry.height];
    const backdropBefore = r.overview._backgroundShade.style;
    options.palette = {base:{red:245,green:246,blue:248,alpha:80},text:{red:20,green:24,blue:30,alpha:255},accent:{red:150,green:55,blue:180,alpha:200}};
    for (let i = 0; i < 10; i++) r.themeContext.emit('changed');
    r.advance(0);
    // Entry and row colors update to the new palette
    assert.match(entry.style, /rgba\(245,246,248/);
    assert.match(row.style, /rgba\(150,55,180/);
    assert.deepEqual([entry.x,entry.y,entry.width,entry.height],geometry);
    // Backdrop adapts to the new (light) palette
    assert.notEqual(r.overview._backgroundShade.style, backdropBefore);
    assert.match(r.overview._backgroundShade.style, /background-gradient-direction: vertical/);
    assert.equal(entry.get_text(),'Application');
    assert.equal(r.stage.get_key_focus(),entry.clutter_text);
    assert.equal(r.overview.searchResultsPanel._selectedResult,row);
    r.themeContext.emit('changed');
    r.finish();
    assert.equal(r.themeContext._handlers.size,0);
    assert.equal(r.main.uiGroup.children.length,0);
});

test('missing theme colors retain the usable palette and native probing stays invisible', () => {
    const r = setup({missingThemeColors:true});
    assert.match(r.overview.searchEntry.style,/rgba\(20,23,34/);
    assert.ok(r.main.uiGroup.children.every(actor => !actor.visible ||
        (actor.opacity === 0 && actor.reactive === false)));
    r.finish();
});

test('a stale translation module produces actionable recovery before shell hooks are installed', () => {
    const r = createRuntime();
    A.owner(r, 'initTranslations').initTranslations = undefined;
    assert.throws(() => r.modules.extension.init({path:'/test'}), /cached modules.*log out and log in/);
    assert.equal(r.modalCount,0);
    assert.equal(r.shell.overlay_group.children.length,0);
    assert.equal(r.themeContext._handlers.size,0);
});
console.log(`Adaptive layout, i18n and theme regressions: PASS (${passed} scenarios; simulated Cinnamon runtime)`);
