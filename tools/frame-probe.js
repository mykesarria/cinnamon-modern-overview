// Evaluated inside Cinnamon (org.Cinnamon.Eval). Installs global.__p.
(function () {
    const GLib = imports.gi.GLib;
    if (global.__p) { try { global.stage.disconnect(global.__p.id); } catch (e) {} }
    const p = global.__p = { paints: [], rec: false, results: [] };
    p.id = global.stage.connect('after-paint', () => { if (p.rec) p.paints.push(GLib.get_monotonic_time()); });
    // kind: 'open' | 'close'. Records 600 ms of paints, then appends a result.
    p.measure = function (kind, label) {
        p.paints = []; p.rec = true;
        const t0 = GLib.get_monotonic_time();
        if (kind === 'open') Main.overview.show(); else Main.overview.hide();
        const t1 = GLib.get_monotonic_time();
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 600, () => {
            p.rec = false;
            p.results.push({ label, kind, callMs: (t1 - t0) / 1000,
                paintsMs: p.paints.map(t => (t - t0) / 1000) });
            return false;
        });
        return 'ok';
    };
    p.dump = function (path) { GLib.file_set_contents(path, JSON.stringify(p.results)); p.results = []; return 'dumped'; };
    return 'probe installed';
})()
