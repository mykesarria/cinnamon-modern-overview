'use strict';
const { openCatalog } = require('./performance-fixture');

function configureWindows(r, count = 12, workspaceCount = 1) {
    let active = 0;
    const workspaces = Array.from({ length: workspaceCount }, (_, index) => Object.assign(new r.Emitter(), {
        index: () => index, list_windows: () => [],
        activate() {
            if (active === index) return;
            const from = active; active = index;
            r.shell.window_manager.emit('switch-workspace', from, index, index > from ? 1 : -1);
        },
        get_neighbor(direction) { return workspaces[Math.max(0, Math.min(workspaces.length - 1, index + (direction < 0 ? -1 : 1)))]; }
    }));
    r.shell.workspace_manager.n_workspaces = workspaceCount;
    r.shell.workspace_manager.get_workspace_by_index = index => workspaces[index];
    r.shell.workspace_manager.get_active_workspace = () => workspaces[active];
    r.shell.workspace_manager.get_active_workspace_index = () => active;
    r.workspace = workspaces[0];
    r.windowActors = [];
    r.cloneBuilds = 0;
    r.imports.misc.windowUtils.createWindowClone = () => {
        r.cloneBuilds++;
        return [{ actor: new r.Actor(), x: 0, y: 0 }];
    };
    r.imports.ui.dnd.makeDraggable = actor => {
        const drag = new r.Emitter();
        actor.connect('destroy', () => drag.disconnectAll());
        return drag;
    };
    r.main.isWindowActorDisplayedOnWorkspace = (actor, index) => actor.meta_window.get_workspace().index() === index;
    r.addWindow = (workspaceIndex = 0) => {
        const actor = new r.Actor();
        const sequence = r.windowActors.length;
        const win = Object.assign(new r.Emitter(), {
            title: 'Window ' + sequence, minimized: false,
            get_frame_rect: () => ({ x: 0, y: 0, width: 600, height: 400 }),
            get_buffer_rect: () => ({ x: 0, y: 0, width: 600, height: 400 }),
            get_monitor: () => 0, get_workspace: () => workspaces[workspaceIndex],
            get_stable_sequence: () => sequence, showing_on_its_workspace: () => true,
            is_on_all_workspaces: () => false, get_compositor_private: () => actor
        });
        actor.meta_window = win; actor.get_meta_window = () => win;
        r.windowActors.push(actor);
        return actor;
    };
    for (let index = 0; index < count; index++) r.addWindow(index % workspaceCount);
    r.shell.get_window_actors = () => r.windowActors.slice();
    r.workspaceSet = workspaces;
}
function openWindows(count = 12, workspaceCount = 1, root, settings = {}) {
    return openCatalog(600, root, r => { Object.assign(r.extensionSettingValues, settings); configureWindows(r, count, workspaceCount); });
}
module.exports = { configureWindows, openWindows };
