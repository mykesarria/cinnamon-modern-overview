// Per-frame phases: before-update -> before-paint (timelines+layout), before-paint -> after-paint (paint/submit).
(function () {
    const GLib = imports.gi.GLib, st = global.stage;
    if (global.__fp) for (const id of global.__fp.ids) try { st.disconnect(id); } catch (e) {}
    const fp = global.__fp = { ids: [], rec: false, frames: [], cur: null, results: [] };
    const now = () => GLib.get_monotonic_time() / 1000;
    fp.ids.push(st.connect('before-update', () => { if (fp.rec) fp.cur = { bu: now() }; }));
    fp.ids.push(st.connect('before-paint', () => { if (fp.rec && fp.cur && fp.cur.bp === undefined) fp.cur.bp = now(); }));
    fp.ids.push(st.connect('after-paint', () => { if (fp.rec && fp.cur) { fp.cur.ap = now(); } }));
    fp.ids.push(st.connect('after-update', () => { if (fp.rec && fp.cur) { fp.cur.au = now(); fp.frames.push(fp.cur); fp.cur = null; } }));
    fp.measure = function (kind, label) {
        fp.frames = []; fp.rec = true; const t0 = now();
        if (kind === 'open') Main.overview.show(); else Main.overview.hide();
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
            fp.rec = false;
            fp.results.push({ label, kind, frames: fp.frames.map(f => ({ bu: f.bu - t0, upd: (f.bp ?? f.au) - f.bu,
                paint: f.ap !== undefined && f.bp !== undefined ? f.ap - f.bp : 0, total: f.au - f.bu })) });
            return false;
        });
        return 'ok';
    };
    fp.dump = p => { GLib.file_set_contents(p, JSON.stringify(fp.results)); fp.results = []; return 'ok'; };
    return 'phases installed';
})()
