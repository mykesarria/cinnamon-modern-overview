// Native soak for Modern Overview. Installed into the running Cinnamon with
// org.Cinnamon.Eval by tools/soak.py; it then drives itself from the main
// loop and writes progress to ~/.cache/cmo-soak.json after every checkpoint.
//
// One round: open/close Windows, Apps with a scroll, search (type, clear,
// Apps, Windows), a workspace switch and back, and an opening reversed
// twice. Every checkpoint runs a full GC first, then records Cinnamon's RSS,
// actors under the Overview group and on the whole stage, Main.modalCount
// and the errors caught so far.
(() => {
    const GLib = imports.gi.GLib;
    const Mainloop = imports.mainloop;
    const Main = imports.ui.main;
    const System = imports.system;
    const OPTIONS = __SOAK_OPTIONS__;
    const OUT = GLib.get_home_dir() + '/.cache/cmo-soak.json';

    if (globalThis.__cmoSoak && globalThis.__cmoSoak.running)
        return 'already running';

    const state = globalThis.__cmoSoak = {
        running: true, stop: false, round: 0, rounds: OPTIONS.rounds, started: GLib.get_monotonic_time() / 1000,
        checkpoints: [], errors: [], modalLeaks: 0, finished: false,
        // A grab held by someone else (a locked screen) is not a leak.
        modalBaseline: Main.modalCount
    };

    // The Overview's root actor is named 'cmo-overview' (see tests/access.js).
    const overview = () => (Main.switcherGroup ?? global.overlay_group).get_children()
        .find(actor => actor.name === 'cmo-overview')?._delegate || null;
    const countActors = actor => {
        if (!actor) return 0;
        let total = 1;
        for (const child of actor.get_children()) total += countActors(child);
        return total;
    };
    const rssMiB = () => {
        const [, bytes] = GLib.file_get_contents('/proc/self/status');
        const match = /VmRSS:\s+(\d+)/.exec(imports.byteArray.toString(bytes));
        return match ? Math.round(Number(match[1]) / 102.4) / 10 : null;
    };
    const write = () => {
        try {
            GLib.file_set_contents(OUT, JSON.stringify(state));
        } catch (e) {}
    };

    const steps = [];
    const act = (delay, label, fn) => steps.push({ delay, label, fn });
    const originalWorkspace = global.workspace_manager.get_active_workspace_index();
    const workspaceCount = global.workspace_manager.n_workspaces;

    const buildRound = index => {
        act(0, 'open', o => o.show());
        act(OPTIONS.open, 'close', o => o.hide());
        act(OPTIONS.close, 'apps', o => o.toggleAppGrid());
        act(OPTIONS.open, 'apps-scroll', o => {
            const adjustment = o.appGrid?._scrollView?.vscroll?.adjustment;
            if (adjustment) adjustment.value = adjustment.value > 0 ? 0 : Math.min(200, adjustment.upper - adjustment.page_size);
        });
        act(300, 'close-apps', o => o.hide());
        act(OPTIONS.close, 'open-search', o => o.show());
        const word = index % 2 ? 'fire' : 'term';
        for (let i = 1; i <= word.length; i++)
            act(i === 1 ? OPTIONS.open : 90, 'type', o => { o._focusSearchEntry(); o.searchEntry.set_text(word.slice(0, i)); });
        act(500, 'clear', o => o.searchEntry.set_text(''));
        act(400, 'to-apps', o => o._setBaseView('apps', true));
        act(500, 'to-windows', o => o._setBaseView('workspaces', true));
        act(500, 'close-search', o => o.hide());
        if (workspaceCount > 1) {
            act(OPTIONS.close, 'open-ws', o => o.show());
            act(OPTIONS.open, 'ws-next', () => global.workspace_manager
                .get_workspace_by_index((originalWorkspace + 1) % workspaceCount).activate(global.get_current_time()));
            act(800, 'ws-back', () => global.workspace_manager
                .get_workspace_by_index(originalWorkspace).activate(global.get_current_time()));
            act(800, 'close-ws', o => o.hide());
        }
        act(OPTIONS.close, 'reverse-open', o => o.show());
        act(120, 'reverse-close', o => o.hide());
        act(80, 'reverse-reopen', o => o.show());
        act(900, 'reverse-final', o => o.hide());
        // Checked once the close has finished: hide() keeps the grab until then.
        act(OPTIONS.close, 'modal-check', () => {
            if (Main.modalCount !== state.modalBaseline) state.modalLeaks++;
        });
    };

    const checkpoint = () => {
        System.gc();
        const o = overview();
        state.checkpoints.push({
            round: state.round,
            seconds: Math.round((GLib.get_monotonic_time() / 1000 - state.started) / 100) / 10,
            rssMiB: rssMiB(),
            overviewActors: countActors(o?._group),
            stageActors: countActors(global.stage),
            modalCount: Main.modalCount,
            errors: state.errors.length
        });
        write();
    };

    let index = 0;
    const next = () => {
        if (state.stop) { finish('stopped'); return; }
        if (index >= steps.length) {
            state.round++;
            if (state.round % OPTIONS.checkpoint === 0 || state.round === OPTIONS.rounds) {
                // Let the deferred teardown and the spare rebuild finish first.
                Mainloop.timeout_add(OPTIONS.settle, () => {
                    checkpoint();
                    if (state.round >= OPTIONS.rounds) finish('done');
                    else startRound();
                    return false;
                });
                return;
            }
            startRound();
            return;
        }
        const step = steps[index++];
        Mainloop.timeout_add(Math.max(1, step.delay), () => {
            const o = overview();
            try {
                if (!o) throw new Error('Modern Overview not found');
                step.fn(o);
            } catch (e) {
                state.errors.push({ round: state.round, step: step.label, error: String(e) });
            }
            next();
            return false;
        });
    };
    const startRound = () => {
        steps.length = 0;
        index = 0;
        buildRound(state.round);
        next();
    };
    const finish = reason => {
        try { overview()?.hide(); } catch (e) {}
        state.running = false;
        state.finished = reason;
        write();
    };

    Mainloop.timeout_add(OPTIONS.settle, () => { checkpoint(); startRound(); return false; });
    write();
    return 'started';
})()
