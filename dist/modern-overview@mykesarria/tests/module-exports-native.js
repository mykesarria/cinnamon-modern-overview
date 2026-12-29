// Run through GJS's Function constructor with Cinnamon 6.6's export discovery.
// Shell APIs are stubs: this tests evaluation/exports, not rendering or enable.
const GLib = imports.gi.GLib;
const ByteArray = imports.byteArray;
const Gettext = imports.gettext;
const read = name => ByteArray.toString(GLib.file_get_contents(ARGV[0] + '/' + name)[1]);
const inventory = JSON.parse(read('module-exports.json'));
const modules = {};
function Popup() {}
const mockImports = {
    gi: { Clutter: { AnimationMode: { EASE_OUT_CUBIC: 1, EASE_OUT_QUAD: 2 } },
        St: { Widget: class {} }, Gtk: {}, Meta: {}, Gio: {}, GLib,
        GObject: { registerClass: klass => klass },
        Cinnamon: { GLSLEffect: class {}, SnippetHook: { FRAGMENT: 1 } } },
    gettext: Gettext,
    ui: { main: {}, dnd: {}, popupMenu: { PopupComboMenu: Popup, PopupMenuManager: Popup },
        applet: { IconApplet: class {} }, settings: {} },
    mainloop: {}, lang: {}, signals: { addSignalMethods() {} },
    misc: { config: { PACKAGE_VERSION: '6.6.9' }, util: {}, pointerTracker: {}, gridNavigator: {}, windowUtils: {} },
    extensions: { 'modern-overview@mykesarria': modules }
};
for (const name of ['constants','lifecycle','theme','activationController','overviewBridge','panelBridge',
    'panelLauncher','windowContextMenu','windowClone','windowOverlay','workspace','workspacesView','appIcons','appUsage','appSearch','appActions','appCatalog','appContextMenu','appGrid','searchFiles','searchActions','searchPlaces','searchCalculator','searchResults','overviewBackdrop','workspaceSwipe','overviewScene','overviewKeyboard','overview','extension']) {
    let source = "'use strict';" + read(name + '.js') + ';';
    const declarations = /^(?:'use strict';){0,}(const|var|let|function|class)\s+([a-zA-Z0-9_$]+)/gm;
    const result = {};
    for (const match of source.matchAll(declarations))
        source += `exports.${match[2]} = typeof ${match[2]} !== 'undefined' ? ${match[2]} : null;`;
    modules[name] = new Function('imports','global','exports',source + 'return exports;')(mockImports,{},result);
    for (const [member,kind] of Object.entries(inventory[name])) {
        const value = modules[name][member];
        if (value === undefined || value === null || kind === 'function' && typeof value !== 'function')
            throw new Error(name + '.' + member + ' is not exported correctly');
    }
}
modules.extension.init({ path: ARGV[0] });
if (Object.keys(inventory).length !== Object.keys(modules).length)
    throw new Error('Native module test inventory must cover every runtime module');
if (modules.constants.translate('Applications') !== 'Aplicativos')
    throw new Error('The exported gettext adapter did not resolve its catalog');
print('GJS module evaluation/public exports and extension.init: PASS (' +
    Object.keys(modules).length + ' modules; simulated shell APIs)');
