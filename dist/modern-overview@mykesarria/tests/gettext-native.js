// Exercise the runtime gettext adapter without requiring Cinnamon's Clutter typelib.
const GLib = imports.gi.GLib;
const source = imports.byteArray.toString(GLib.file_get_contents(ARGV[0] + '/constants.js')[1]);
const environment = {
    gi: {
        Clutter: { AnimationMode: {} },
        GLib: { get_home_dir: () => ARGV[1] }
    },
    gettext: imports.gettext
};
const adapter = new Function('imports', source + '\nreturn {initTranslations, translate};')(environment);
adapter.initTranslations();
if (!imports.gettext.dgettext('modern-overview@mykesarria', ''))
    throw new Error('the header of the catalog tells that it exists');
const keys = [
    'Applications', 'Files', 'Window %d',
    'Panel shortcut', 'Show Applications button on the panel',
    'Use a custom icon and size', 'Icon', 'Icon size', 'Configure...',
    'Diagnostics', 'Enable debug logging', 'Run with dedicated GPU'
];
print(JSON.stringify(keys.map(key => adapter.translate(key))));
