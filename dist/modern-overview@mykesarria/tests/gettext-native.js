// Exercise the runtime gettext adapter without requiring Cinnamon's Clutter typelib.
const GLib = imports.gi.GLib;
const source = imports.byteArray.toString(GLib.file_get_contents(ARGV[0] + '/constants.js')[1]);
const environment = {
    gi: {
        Clutter: { AnimationMode: {} },
        GLib: { get_home_dir: () => ARGV[2], file_test: GLib.file_test, FileTest: GLib.FileTest }
    },
    gettext: imports.gettext
};
const adapter = new Function('imports', source + '\nreturn {initTranslations, translate};')(environment);
adapter.initTranslations({path: ARGV[1]});
const keys = [
    'Applications', 'Files', 'Window %d',
    'Panel shortcut', 'Show Applications button on the panel',
    'Use a custom icon and size', 'Icon', 'Icon size', 'Configure...',
    'Diagnostics', 'Enable debug logging', 'Run with dedicated GPU'
];
print(JSON.stringify(keys.map(key => adapter.translate(key))));
