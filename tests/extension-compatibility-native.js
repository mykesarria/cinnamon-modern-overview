// Run Cinnamon's installed loader against the real entry point without a shell session.
const GLib = imports.gi.GLib;
const GObject = imports.gi.GObject;
const ByteArray = imports.byteArray;
const ui = '/usr/share/cinnamon/js/ui/';
const read = path => ByteArray.toString(GLib.file_get_contents(path)[1]);
const source = read(ARGV[0] + '/extension.js');
const loaderPath = ui + 'extensionSystem.js';
if (!GLib.file_test(loaderPath, GLib.FileTest.EXISTS)) {
    print('SKIP Cinnamon loader contract: installed Cinnamon sources unavailable');
} else {
    testLoader();
}

function check(condition, message) { if (!condition) throw new Error(message); }

function testLoader() {
    const loaderSource = read(loaderPath);
    const loader = /^function finishExtensionLoad\([^\n]*\) \{[\s\S]*?^\}/m.exec(loaderSource);
    check(loader, 'Cinnamon loader contract unavailable');
    const config = read(ui + '../misc/config.js');
    const version = /\bPACKAGE_VERSION\s*=\s*['"]([^'"]+)['"]/.exec(config)?.[1];
    check(version, 'Installed Cinnamon version unavailable');
    const stockOverview = new Function('imports', read(ui + 'overview.js') + '\nreturn Overview.prototype;')({
        gi: {GObject}, ui: {workspacesView: {}}, signals: {
            addSignalMethods(proto) { Object.assign(proto, {connect() {}, disconnect() {}, emit() {}}); }
        }
    });

    for (const scenario of ['stock', 'missing API', 'hook failure']) {
        let hooks = 0;
        const errors = [], runningExtensions = [], extensionObj = {};
        const overview = Object.assign(Object.create(stockOverview), {visible: false});
        if (scenario === 'missing API') overview.toggle = null;

        class Bridge { enable() { hooks++; } disable() { hooks--; } }
        class PanelLauncher extends Bridge {
            enable() {
                super.enable();
                if (scenario === 'hook failure') throw new Error('native settings hook failure');
            }
        }
        const modules = {
            constants: {initTranslations() {}, translate(text) { return text; }, debugLog() {},
                isDebugEnabled: () => false, setDebugEnabled() {}},
            panelBridge: {PanelBridge: Bridge}, overviewBridge: {OverviewBridge: Bridge},
            panelLauncher: {PanelLauncherController: PanelLauncher},
            overview: {Overview: class { init() {} destroy() {} }},
            appCatalog: {releaseAppCatalog() {}}, theme: {release() {}}
        };
        const uuid = 'modern-overview@mykesarria';
        const mockImports = {
            misc: {config: {PACKAGE_VERSION: version}},
            extensions: {[uuid]: modules},
            ui: {main: {overview, panelManager: {panels: []},
                layoutManager: {connect() {}, disconnect() {}}, pushModal() {}, popModal() {}}}
        };
        const entry = new Function('imports', 'global', source + '\nreturn {init, enable, disable};')(
            mockImports, {logWarning() {}, log() {}});
        const load = new Function('Extension', 'getModuleByIndex', 'runningExtensions', 'extensionObj',
            loader[0] + '\nreturn finishExtensionLoad;')({
                extensions: [{uuid, moduleIndex: 0, module: entry, meta: {}, lockRole: () => true}],
                logError(message, error) { errors.push({message, error}); }
            }, () => entry, runningExtensions, extensionObj);

        const loaded = load(0);
        if (scenario === 'stock') {
            check(loaded && hooks === 3 && runningExtensions[0] === uuid && errors.length === 0,
                'Cinnamon announced success before hooks were ready');
        } else {
            check(!loaded && hooks === 0 && runningExtensions.length === 0 && errors.length === 1,
                'Cinnamon announced a failed activation or hooks leaked');
            const expected = {'missing API': /shell APIs are unavailable/,
                'hook failure': /native settings hook failure/};
            check(expected[scenario].test(String(errors[0].error)), 'Cinnamon lost the original error');
            check(errors[0].message.includes("'enable'"), 'Cinnamon lost the lifecycle failure context');
        }
        entry.disable();
        check(hooks === 0, 'hooks leaked after disable');
        print('PASS Cinnamon loader compatibility: ' + scenario);
    }
}
