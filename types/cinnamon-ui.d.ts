// Structural contracts for the Cinnamon 6.6 APIs used by this extension.
// These describe the consumed surface, not the entire introspection library.
// GObject construction properties and opaque native handles stay unknown;
// application state, method results and event payloads have concrete types.
declare namespace CMO {
    type ViewMode = 'workspaces' | 'apps' | 'search';
    type AppEntry = AppSearchMetadata & { app: App };
    interface PointerTracker { hasMoved(): boolean; }
    type Overview = import('../src/overview').Overview;
    type WorkspacesView = import('../src/workspacesView').WorkspacesView;
    type Workspace = import('../src/workspace').Workspace;
    type WorkspaceMonitor = import('../src/workspace').WorkspaceMonitor;
    type WindowClone = import('../src/windowClone').WindowClone;
    type WindowOverlay = import('../src/windowOverlay').WindowOverlay;
    type AppGrid = import('../src/appGrid').AppGrid;
    type SearchResults = import('../src/searchResults').SearchResults;
    type ExtensionModules = {
        activationController: import('../src/activationController').Module;
        constants: import('../src/constants').Module;
        lifecycle: import('../src/lifecycle').Module;
        theme: import('../src/theme').Module;
        overviewBackdrop: import('../src/overviewBackdrop').Module;
        workspaceSwipe: import('../src/workspaceSwipe').Module;
        overviewScene: import('../src/overviewScene').Module;
        overviewKeyboard: import('../src/overviewKeyboard').Module;
        overview: import('../src/overview').Module;
        overviewBridge: import('../src/overviewBridge').Module;
        panelBridge: import('../src/panelBridge').Module;
        panelLauncher: import('../src/panelLauncher').Module;
        workspacesView: import('../src/workspacesView').Module;
        windowContextMenu: import('../src/windowContextMenu').Module;
        windowClone: import('../src/windowClone').Module;
        windowOverlay: import('../src/windowOverlay').Module;
        workspace: import('../src/workspace').Module;
        appSearch: import('../src/appSearch').Module;
        appUsage: import('../src/appUsage').Module;
        appIcons: import('../src/appIcons').Module;
        appActions: import('../src/appActions').Module;
        appCatalog: import('../src/appCatalog').Module;
        appContextMenu: import('../src/appContextMenu').Module;
        appGrid: import('../src/appGrid').Module;
        searchFiles: import('../src/searchFiles').Module;
        searchActions: import('../src/searchActions').Module;
        searchPlaces: import('../src/searchPlaces').Module;
        searchCalculator: import('../src/searchCalculator').Module;
        searchResults: import('../src/searchResults').Module;
    };

    interface SignalEmitter<Self = unknown> {
        // Signal signatures vary by native class; callers annotate payloads at
        // the connection point when the native metadata cannot infer them.
        connect<Args extends unknown[]>(name: string, callback: (emitter: Self, ...args: Args) => unknown): number;
        disconnect(id: number): void;
        emit(name: string, ...args: unknown[]): void;
    }
    interface SignalManager {
        connect<Self, Args extends unknown[]>(object: SignalEmitter<Self>, name: string,
            callback: (emitter: Self, ...args: Args) => unknown): void;
        disconnectAllSignals(): void;
    }
    interface Event {
        keyval?: number;
        type(): number;
        get_source(): Actor | null;
        set_source(actor: Actor): void;
        get_button(): number;
        get_coords(): [number, number];
        get_time(): number;
        get_key_symbol(): number;
        get_key_code(): number;
        get_state(): number;
        // GI gunichar values marshal as strings; U+0000 becomes ''.
        get_key_unicode(): string;
        get_flags(): number;
        get_scroll_direction(): number;
    }
    interface Adjustment extends SignalEmitter<Adjustment> {
        value: number;
        lower: number;
        upper: number;
        page_size: number;
        page_increment: number;
        step_increment: number;
        run_dispose(): void;
        ease(value: number, params: EaseParams): void;
        get_transition(name: string): Transition | null;
        remove_transition(name: string): void;
    }
    interface Transition {
        stop(): void;
        get_duration(): number;
        get_elapsed_time(): number;
        set_cubic_bezier_progress?(start: GraphenePoint, end: GraphenePoint): void;
    }
    interface GraphenePoint { x: number; y: number }
    interface ThemeNode {
        get_font(): { to_string(): string };
        get_background_color(): { red: number; green: number; blue: number; alpha: number };
        get_foreground_color(): { red: number; green: number; blue: number; alpha: number };
        get_length(name: string): number;
        get_padding(side: number): number;
        get_border_width(side: number): number;
    }
    interface BindConstraint { set_offset(offset: number): void }
    interface Actor extends SignalEmitter<Actor> {
        x: number; y: number; width: number; height: number;
        margin_top: number; margin_bottom: number;
        opacity: number; scale_x: number; scale_y: number;
        translation_x: number; translation_y: number;
        visible: boolean; mapped: boolean; reactive: boolean; can_focus: boolean;
        clip_to_allocation: boolean; style_class: string;
        background_color: unknown;
        content?: unknown;
        allocation: ActorBox;
        _delegate?: unknown;
        _overviewWindowActor?: boolean;
        _overviewPassDismissClick?: boolean;
        track_hover?: boolean;
        hover?: boolean;
        name?: string | null;
        sync_hover?(): void;
        set_content?(content: unknown): void;
        add_constraint(constraint: BindConstraint): void;
        bind_property(sourceProperty: string, target: object, targetProperty: string, flags: number): unknown;
        accessible_name?: string;
        label_actor?: Actor | null;
        get_accessible?(): AtkObject | null;
        _spacing?: number;
        _overlap?: number;
        has_pointer: boolean;
        has_allocation(): boolean;
        x_expand: boolean;
        y_align: number;
        _overviewApp?: App;
        _overviewGridIndex?: number;
        _overviewActivate?: () => void;
        _overviewResultIndex?: number;
        _overviewSearchIndex?: number;
        _overviewUpdateState?: () => void;
        _overviewResetState?: () => void;
        _overviewFilePath?: string;
        _overviewOpenContext?: (pointer?: [number, number] | null) => void;
        _overviewSetContextMenuOpen?: (open: boolean) => void;
        _overviewAppContext?: { app: App; actor: Actor };
        add_actor(actor: Actor): void;
        add_effect(effect: GLSLEffect): void;
        remove_effect(effect: GLSLEffect): void;
        add(actor: Actor, params: Record<string, unknown>): void;
        child_set(actor: Actor, params: Record<string, unknown>): void;
        remove_actor(actor: Actor): void;
        add_child(actor: Actor): void;
        remove_child(actor: Actor): void;
        destroy(): void;
        destroy_all_children(): void;
        show(): void; hide(): void; show_all(): void;
        get_parent(): Actor | null;
        get_children(): Actor[];
        get_first_child(): Actor | null;
        get_next_sibling(): Actor | null;
        get_n_children(): number;
        get_transformed_position(): [number, number];
        transform_stage_point?(x: number, y: number): [boolean, number, number];
        get_transformed_size(): [number, number];
        get_position(): [number, number];
        get_size(): [number, number];
        get_height(): number;
        get_allocation_box(): ActorBox;
        get_theme_node(): ThemeNode;
        /** St.Widget only: resolves a hidden widget's style now instead of at its first map. */
        ensure_style?(): void;
        get_stage(): Stage | null;
        event(event: Event, capture: boolean): boolean;
        get_paint_visibility(): boolean;
        is_finalized(): boolean;
        set_can_focus(enabled: boolean): void;
        queue_redraw(): void;
        insert_child_below(actor: Actor, sibling: Actor | null): void;
        contains(actor: Actor | null): boolean;
        set_position(x: number, y: number): void;
        set_size(width: number, height: number): void;
        set_width(width: number): void; set_height(height: number): void;
        set_scale(x: number, y: number): void;
        set_pivot_point(x: number, y: number): void;
        set_clip(x: number, y: number, width: number, height: number): void;
        remove_clip(): void;
        set_style(style: string | null): void;
        get_style(): string | null;
        set_style_class_name(name: string): void;
        add_style_class_name(name: string): void;
        remove_style_class_name(name: string): void;
        add_style_pseudo_class(name: string): void;
        remove_style_pseudo_class(name: string): void;
        has_style_pseudo_class(name: string): boolean;
        set_child(actor: Actor): void;
        set_x_align(align: number): void;
        set_y_align(align: number): void;
        set_child_above_sibling(child: Actor, sibling: Actor | null): void;
        set_child_below_sibling(child: Actor, sibling: Actor | null): void;
        raise(actor: Actor | null): void; raise_top(): void; lower_bottom(): void;
        grab_key_focus(): void;
        navigate_focus(from: Actor | null, direction: number, wrap: boolean): boolean;
        ease(params: EaseParams): void;
        remove_all_transitions(): void;
        remove_transition(name: string): void;
        get_transition(name: string): Transition | null;
        get_preferred_width(height: number): [number, number];
        get_preferred_size(): [number, number, number, number];
        get_preferred_height(width: number): [number, number];
        queue_relayout(): void;
        // Available in Muffin 6.x for compositor-side texture caching hints.
        set_offscreen_redirect?(mode: number): void;
    }
    interface ActorBox { x1: number; y1: number; x2: number; y2: number; }
    interface Text extends Actor {
        ellipsize: number;
        text: string;
        cursor_position: number;
        selection_bound: number;
        cursor_visible: boolean;
        cursor_color: unknown;
        cursor_size: number;
        max_length: number;
        set_max_length(length: number): void;
        set_text(text: string): void;
        get_text(): string;
        set_ellipsize(mode: number): void;
        set_line_wrap(enabled: boolean): void;
        set_line_wrap_mode?(mode: number): void;
        set_single_line_mode(enabled: boolean): void;
        set_cursor_visible(visible: boolean): void;
        set_cursor_position(position: number): void;
        set_selection_bound(position: number): void;
        set_selection(start: number, end: number): void;
        get_cursor_position(): number;
        get_selection_bound(): number;
        get_selection?: () => string | null;
        insert_unichar(character: string): void;
        get_layout(): { get_text(): string };
    }
    interface Label extends Actor { clutter_text: Text; text: string; set_text(text: string): void; }
    interface GIcon { get_names?: () => string[]; }
    interface Icon extends Actor {
        icon_size: number;
        gicon?: GIcon | null;
        get_gicon(): GIcon | null;
        get_icon_type(): number;
        set_icon_size(size: number): void;
        set_icon_name(name: string): void;
        set_icon_type(type: number): void;
    }
    interface Entry extends Actor { _menu?: Popup; _menuManager?: PopupManager; set_primary_icon(icon: Actor): void; get_hint_actor(): Actor | null; clutter_text: Text; get_text(): string; set_text(text: string): void; }
    interface ScrollView extends Actor {
        set_policy(horizontal: number, vertical: number): void;
        get_vscroll_bar(): { get_adjustment(): Adjustment | null; get_preferred_width(height: number): [number, number] };
    }
    interface Stage extends Actor { get_key_focus(): Actor | null; set_key_focus(actor: Actor | null): void; get_actor_at_pos?(mode: number, x: number, y: number): Actor | null; }
    interface WindowActor extends Actor {
        meta_window: MetaWindow;
        get_meta_window(): MetaWindow;
        get_texture?(): unknown;
    }
    interface MetaWindow extends SignalEmitter<MetaWindow> {
        title: string;
        minimized: boolean;
        maximized_horizontally: boolean;
        maximized_vertically: boolean;
        urgent: boolean;
        demands_attention: boolean;
        _delegate?: WindowClone | null;
        get_frame_rect(): MonitorGeometry;
        get_buffer_rect(): MonitorGeometry;
        get_compositor_private(): WindowActor | null;
        get_workspace(): MetaWorkspace | null;
        get_monitor(): number;
        get_title(): string;
        get_stable_sequence(): number;
        get_pid(): number;
        get_startup_id(): string | null;
        get_user_time(): number;
        get_maximized(): number;
        showing_on_its_workspace(): boolean;
        is_above?(): boolean;
        is_on_all_workspaces(): boolean;
        is_skip_taskbar(): boolean;
        is_override_redirect(): boolean;
        is_attached_dialog(): boolean;
        get_transient_for(): MetaWindow | null;
        change_workspace(workspace: MetaWorkspace): void;
        move_to_monitor(index: number): void;
        activate(time: number): void;
        can_close?(): boolean;
        can_minimize?(): boolean;
        can_maximize?(): boolean;
        delete(time: number): void;
        minimize(): void;
        unminimize(): void;
        maximize(flags: number): void;
        unmaximize(flags: number): void;
        stick(): void; unstick(): void;
    }
    interface MetaWorkspace extends SignalEmitter<MetaWorkspace> {
        index(): number;
        get_neighbor(direction: number): MetaWorkspace;
        activate(time: number): void;
        list_windows(): MetaWindow[];
    }
    interface AppInfo {
        get_name(): string;
        get_display_name(): string;
        get_description(): string | null;
        get_generic_name?(): string | null;
        get_id(): string;
        get_keywords(): string[] | null;
        get_string(key: string): string | null;
        list_actions(): string[];
        get_action_name(action: string): string;
        launch_action(action: string, context: unknown): void;
        launch?(files: File[], context: AppLaunchContext): boolean;
        should_show(): boolean;
        get_icon(): unknown;
    }
    interface App extends SignalEmitter<App> {
        get_nodisplay(): boolean;
        get_state(): number;
        get_keywords(): string;
        get_n_windows(): number;
        get_name(): string;
        get_id(): string;
        get_description(): string | null;
        get_generic_name?(): string | null;
        get_app_info(): AppInfo | null;
        get_windows(): MetaWindow[];
        create_icon_texture(size: number): Actor;
        create_icon_texture_for_window(size: number, window: MetaWindow): Actor;
        activate_full(workspace: number, time: number): void;
        activate(): void;
        activate_window(window: MetaWindow, time: number): void;
        open_new_window(workspace: number): void;
        can_open_new_window(): boolean;
        launch_offloaded(time: number, uris: string[], workspace: number): void;
        request_quit(): void;
    }
    interface LaunchData {
        lookup_value(key: string, type: null): {
            get_int32(): number;
            get_string(): [string, number];
        } | null;
    }
    interface AppLaunchContext extends SignalEmitter<AppLaunchContext> {
        set_timestamp(timestamp: number): void;
        set_workspace(workspace: MetaWorkspace): void;
    }
    interface MenuDirectory { iter(): MenuIterator; get_is_nodisplay(): boolean; }
    interface MenuEntry { get_app_info(): AppInfo; get_desktop_file_id(): string; }
    interface MenuIterator {
        next(): number;
        get_directory(): MenuDirectory | null;
        get_entry(): MenuEntry | null;
    }
    interface AppSystem extends SignalEmitter<AppSystem> {
        get_tree(): { get_root_directory(): MenuDirectory | null };
        lookup_app(id: string): App | null;
        get_all(): App[];
    }
    interface RecentInfo {
        get_gicon(): unknown;
        get_uri(): string; get_display_name(): string;
        get_modified(): number; get_visited(): number;
        exists(): boolean; is_local(): boolean;
    }
    interface PopupItem extends SignalEmitter<PopupItem> {
        actor: Actor; label: Label;
        addActor(actor: Actor, params: Record<string, unknown>): void;
        setSensitive(sensitive: boolean): void;
    }
    interface Popup extends SignalEmitter<Popup> {
        actor: Actor; box: Actor; isOpen: boolean; sourceActor?: Actor | null;
        addMenuItem(item: PopupItem): void;
        open(animate?: boolean, onComplete?: () => void): void;
        close(animate?: boolean, onComplete?: () => void): void;
        toggle(): void;
        destroy(): void;
        setActiveItem(index: number): void;
        _init(actor: Actor): void;
    }
    interface PopupMenu extends Popup {
        setCustomStyleClass(style: string): void;
        // Native positioning (Cinnamon 6.6/6.8 popupMenu.js): stage x of the
        // menu's horizontal center, or -1 to center on the source.
        _slidePosition: number;
        sideFlipped: boolean;
        _calculatePosition(): [number, number];
    }
    interface PopupManager {
        addMenu(menu: Popup): void;
        _shouldBlockEvent(event: Event): boolean;
        _onEventCapture(actor: Actor, event: Event): boolean;
        grabbed: boolean;
        _activeMenu: Popup | null;
    }
    interface PopupModule {
        PopupMenu: new (actor: Actor, orientation: number) => PopupMenu;
        PopupComboMenu: { new (actor: Actor): Popup; prototype: Popup };
        PopupMenuItem: new (label: string) => PopupItem;
        PopupIconMenuItem: new (label: string, icon: string, type: number) => PopupItem;
        PopupSubMenuMenuItem: new (label: string) => PopupItem & { menu: Popup };
        PopupSeparatorMenuItem: new () => PopupItem;
        PopupMenuManager: new (owner: { actor: Actor }) => PopupManager;
    }
    interface Cancellable { cancel(): void; is_cancelled(): boolean; }
    interface MetaBackground {
        set_color(color: unknown): void;
        set_gradient(shading: number, color: unknown, secondColor: unknown): void;
        set_file(file: File, style: number): void;
    }
    interface MetaBackgroundImage extends SignalEmitter<MetaBackgroundImage> { is_loaded(): boolean; }
    interface MetaBackgroundActor extends Actor {
        brightness: number; vignette_sharpness: number;
        set_background(background: MetaBackground): void;
        set_vignette(enabled: boolean, brightness: number, sharpness: number): void;
    }
    interface Timeline extends SignalEmitter<Timeline> {
        start(): void; stop(): void; get_progress(): number; set_progress_mode(mode: number): void;
    }
    interface GioSettings extends SignalEmitter<GioSettings> { get_string(key: string): string; }

    interface AsyncResult { readonly __asyncResult: unique symbol; }
    interface FileInfo {
        get_icon(): unknown;
        get_name(): string; get_display_name(): string; get_file_type(): number;
        get_is_hidden(): boolean; get_is_symlink(): boolean;
        get_attribute_uint64(name: string): number;
        get_attribute_uint32?(name: string): number;
        get_content_type?(): string | null;
    }
    interface FileEnumerator {
        has_pending(): boolean;
        close(cancellable: Cancellable | null): boolean;
        next_files_async(count: number, priority: number, cancellable: Cancellable, callback: (enumerator: FileEnumerator, result: AsyncResult) => void): void;
        next_files_finish(result: AsyncResult): FileInfo[];
        close_async(priority: number, cancellable: Cancellable | null, callback: ((enumerator: FileEnumerator, result: AsyncResult) => void) | null): void;
        close_finish(result: AsyncResult): boolean;
    }
    interface File {
        load_contents_async(cancellable: Cancellable, callback: (file: File, result: AsyncResult) => void): void;
        load_contents_finish(result: AsyncResult): [boolean, Uint8Array, string];
        get_path(): string | null; get_uri(): string;
        get_basename?(): string | null;
        replace_contents_bytes_async?(bytes: unknown, etag: string | null, makeBackup: boolean, flags: number, cancellable: Cancellable | null, callback: (file: File, result: AsyncResult) => void): void;
        replace_contents_finish?(result: AsyncResult): boolean;
        delete_async?(priority: number, cancellable: Cancellable | null, callback: (file: File, result: AsyncResult) => void): void;
        delete_finish?(result: AsyncResult): boolean;
        delete?(cancellable: Cancellable | null): boolean;
        query_info?(attributes: string, flags: number, cancellable: Cancellable | null): FileInfo;
        is_native?(): boolean;
        get_child(name: string): File;
        query_info_async(attributes: string, flags: number, priority: number, cancellable: Cancellable, callback: (file: File, result: AsyncResult) => void): void;
        query_info_finish(result: AsyncResult): FileInfo;
        enumerate_children_async(attributes: string, flags: number, priority: number, cancellable: Cancellable, callback: (file: File, result: AsyncResult) => void): void;
        enumerate_children_finish(result: AsyncResult): FileEnumerator;
    }
    interface DragSource { app?: App; metaWindow?: MetaWindow; realWindow?: WindowActor; actor?: Actor; inDrag?: boolean; _draggable?: Draggable | null; }
    interface DragMotionEvent { source: DragSource; dragActor: Actor; targetActor: Actor | null; x: number; y: number; }
    interface DragMonitor { dragMotion(event: DragMotionEvent): number; }
    interface Draggable extends SignalEmitter<Draggable> {
        _dragOrigParent?: Actor | null;
        _dragOrigX?: number;
        _dragOrigY?: number;
        _dragOrigScale?: number;
        _dragOrigOpacity: number;
        _animationInProgress?: boolean;
        _dragInProgress?: boolean;
        _eventsGrabbed?: boolean;
        _dragActor?: Actor;
        _buttonDown?: boolean;
        _dragStartX: number;
        _dragStartY: number;
        _maybeStartDrag(event: Event): boolean;
        startDrag(x: number, y: number, event: Event): void;
        _updateDragPosition(event: Event): boolean;
        _dragComplete(): void;
    }
    interface DndModule {
        makeDraggable(actor: Actor, params?: Record<string, unknown>): Draggable;
        isDragging(): boolean;
        addDragMonitor(monitor: DragMonitor): void;
        removeDragMonitor(monitor: DragMonitor): void;
        DragMotionResult: { CONTINUE: number; MOVE_DROP: number; COPY_DROP: number };
    }
    interface AppletTooltipLike {
        preventShow?: boolean;
        hide(): void;
        destroy?(): void;
    }
    interface CoreApplet extends SignalEmitter<CoreApplet> {
        actor: Actor;
        panel: PanelLike | null;
        instance_id: number;
        locationLabel: string;
        _uuid: string | null;
        _meta: { name: string; path: string; [key: string]: unknown } | null;
        _order: number;
        _newOrder: number | null;
        _panelLocation: Actor | null;
        _newPanelId: number | null;
        _newPanelLocation: Actor | null;
        _zoneString: string | null;
        _draggable: Draggable;
        _panelEditModeChangedId: number;
        _applet_context_menu: Popup;
        _applet_tooltip: AppletTooltipLike;
        setAllowedLayout(layout: string): void;
        getAllowedLayout(): string;
        setOrientation(orientation: number): void;
        set_applet_tooltip(text: string, useMarkup?: boolean): void;
        finalizeContextMenu(): void;
        on_applet_clicked(event?: Event): void;
        _getPanelInfo(instanceId?: number): void;
        _onDragEnd(draggable?: Draggable, time?: number, success?: boolean): void;
        _onDragCancelled(): void;
        on_panel_height_changed_internal(): void;
        on_panel_icon_size_changed_internal(): void;
        on_panel_icon_size_changed(size?: number): void;
        getPanelIconSize(iconType?: number): number;
    }
    interface IconApplet extends CoreApplet {
        _applet_icon: Icon | null;
        set_applet_icon_name(name: string): void;
        set_applet_icon_symbolic_name(name: string): void;
        set_applet_icon_path(path: string): void;
        set_applet_icon_symbolic_path(path: string): void;
    }
    interface AppletModule {
        Applet: { new (orientation: number, panelHeight: number, instanceId: number): CoreApplet; prototype: CoreApplet };
        IconApplet: { new (orientation: number, panelHeight: number, instanceId: number): IconApplet; prototype: IconApplet };
        TextIconApplet: { new (orientation: number, panelHeight: number, instanceId: number): CoreApplet; prototype: CoreApplet };
        AllowedLayout: { HORIZONTAL: string; VERTICAL: string; BOTH: string };
    }
    interface Display extends SignalEmitter<Display> {
        focus_window: MetaWindow | null;
        sort_windows_by_stacking?(windows: MetaWindow[]): MetaWindow[];
        get_keybinding_action(code: number, state: number): number;
        get_monitor_index_for_rect(rect: MonitorGeometry): number;
    }
    interface Global extends CinnamonGlobal {
        stage: Stage;
        overlay_group: Actor;
        window_group: Actor;
        settings: GlobalSettingsLike;
        display: Display;
        window_manager: SignalEmitter;
        workspace_manager: SignalEmitter & {
            n_workspaces: number;
            get_active_workspace_index(): number;
            get_active_workspace(): MetaWorkspace;
            get_workspace_by_index(index: number): MetaWorkspace;
            toggle_desktop?(time: number): void;
            show_desktop?(time: number): void;
        };
        screen_width: number; screen_height: number; ui_scale: number;
        stage_input_mode: number;
        get_current_time(): number;
        get_pointer(): [number, number, number];
        get_window_actors(): WindowActor[];
        create_app_launch_context(): AppLaunchContext;
        reparentActor(actor: Actor, parent: Actor): void;
        sync_pointer(): void;
    }
    type OverviewFacade = OverviewLike & Pick<Overview, 'show' | 'hide' | 'toggle' | 'showAppGrid' | 'toggleAppGrid' | 'toggleAppsLauncher' | 'setScrollAdjustment' | 'beginWorkspaceSwipe' | 'cancelWorkspaceSwipe'> & SignalEmitter;
    interface Layout extends SignalEmitter {
        monitors: MonitorGeometry[];
        primaryMonitor: MonitorGeometry;
        primaryIndex: number;
        findMonitorIndexAt(x: number, y: number): number;
        updateChrome(): void;
        _chrome: { updateRegions(): void };
    }
    interface MainRuntime {
        placesManager: { getBookmarks(): PlaceInfo[]; getMounts(): PlaceInfo[]; connect(name: 'places-updated', callback: () => void): number; disconnect(id: number): void };
        overview: OverviewFacade;
        expo: { visible: boolean };
        /** Cinnamon 6.8 with its own lock screen. */
        screensaverController?: { active: boolean };
        layoutManager: Layout;
        panelManager: PanelManagerLike & {
            enterOverviewMode(): void;
            leaveOverviewMode(): void;
            getOverviewMonitorGeometry(index: number): MonitorGeometry;
        };
        uiGroup: Actor;
        switcherGroup?: Actor;
        popup_rendering_actor: Actor | null;
        animations_enabled: boolean;
        modalCount: number;
        gpu_offload_supported: boolean;
        xdndHandler: SignalEmitter;
        wm: { actionMoveWorkspaceDown(): void; actionMoveWorkspaceUp(): void; showWorkspaceOSD(): void };
        pushModal(actor: Actor, timestamp?: number, options?: number, mode?: number, onDismiss?: () => void): boolean;
        popModal(actor: Actor): void;
        activateWindow(window: MetaWindow, time?: number, workspaceIndex?: number): void;
        moveWindowToNewWorkspace(window: MetaWindow, switchTo: boolean): void;
        isInteresting(window: MetaWindow): boolean;
        isWindowActorDisplayedOnWorkspace(actor: WindowActor, workspaceIndex: number): boolean;
        getWorkspaceName?(index: number): string;
        notify(title: string, message?: string): void;
        createFullScreenBackground?: () => Actor;
    }
    type NativeActorConstructor<T extends Actor = Actor> = new (properties?: Record<string, unknown>) => T;
    interface AtkObject { set_name(name: string): void; set_role(role: number): void; emit?(signal: string, text: string): void; }
    interface StModule {
        ThemeContext: { get_for_stage(stage: Stage): SignalEmitter };
        Widget: NativeActorConstructor & { get_default_direction(): number };
        Bin: NativeActorConstructor; BoxLayout: NativeActorConstructor;
        Button: NativeActorConstructor; Icon: NativeActorConstructor<Icon>;
        Label: NativeActorConstructor<Label>;
        Entry: NativeActorConstructor<Entry>;
        ScrollView: NativeActorConstructor<ScrollView>;
        Adjustment: new (properties: Record<string, unknown>) => Adjustment;
        Side: { TOP: number; BOTTOM: number; LEFT: number; RIGHT: number };
        IconType: { FULLCOLOR: number; SYMBOLIC: number };
        Align: { START: number; MIDDLE: number };
        TextDirection: { RTL: number };
        ClipboardType: { CLIPBOARD: number };
        Clipboard: { get_default(): { set_text(type: number, text: string): void } };
    }
    interface ClutterModule {
        PickMode: { REACTIVE: number };
        BindConstraint: new (properties: { source: Actor; coordinate: number }) => BindConstraint;
        BindCoordinate: { X: number; Y: number; WIDTH: number; HEIGHT: number };
        Actor: NativeActorConstructor; Group: NativeActorConstructor;
        Rectangle: NativeActorConstructor; Text: NativeActorConstructor<Text>;
        BinLayout: new () => unknown;
        Color: new (properties: Record<string, unknown>) => unknown;
        Timeline: new (properties: { duration: number }) => Timeline;
        EVENT_STOP: boolean;
        ActorAlign: { CENTER: number; FILL: number; START: number };
        AnimationMode: { EASE_IN_OUT_QUAD: number; EASE_IN_OUT_SINE: number; EASE_IN_QUAD: number; EASE_OUT_CUBIC: number; EASE_OUT_EXPO: number; EASE_OUT_QUAD: number };
        // Named FLAG_INPUT_METHOD up to Cinnamon 6.6.
        EventFlags: { INPUT_METHOD?: number; FLAG_INPUT_METHOD?: number };
        EventType: { BUTTON_PRESS: number; BUTTON_RELEASE: number; ENTER: number; KEY_PRESS: number; KEY_RELEASE: number; LEAVE: number; MOTION: number };
        ModifierType: { BUTTON1_MASK: number; CONTROL_MASK: number; MOD1_MASK: number; MOD4_MASK: number; SHIFT_MASK: number; SUPER_MASK: number };
        ScrollDirection: { DOWN: number; UP: number };
        OffscreenRedirect?: { AUTOMATIC_FOR_OPACITY: number; ALWAYS: number; ON_IDLE: number };
        Settings?: { get_default(): { double_click_time: number } };
        get_current_event(): Event | null;
        KEY_BackSpace: number; KEY_Down: number; KEY_End: number; KEY_Escape: number; KEY_F10: number;
        KEY_Home: number; KEY_ISO_Left_Tab: number; KEY_KP_Down: number; KEY_KP_End: number; KEY_KP_Enter: number;
        KEY_KP_Home: number; KEY_KP_Left: number; KEY_KP_Page_Down: number; KEY_KP_Page_Up: number;
        KEY_KP_Right: number; KEY_KP_Up: number; KEY_Left: number; KEY_M: number; KEY_Menu: number;
        KEY_Page_Down: number; KEY_Page_Up: number; KEY_Return: number; KEY_Right: number; KEY_Tab: number;
        KEY_Up: number; KEY_m: number; KEY_space: number; KEY_w: number;
    }
    interface GtkColor { red: number; green: number; blue: number; alpha: number; }
    interface GtkStyleContext extends SignalEmitter {
        set_path(path: GtkWidgetPath): void;
        set_parent(parent: GtkStyleContext): void;
        set_state(state: number): void;
        add_class(name: string): void;
        lookup_color(name: string): [boolean, GtkColor | null];
        get_background_color(state: number): GtkColor;
        get_color(state: number): GtkColor;
    }
    interface GtkWidgetPath {
        append_type(type: unknown): number;
        iter_set_object_name(index: number, name: string): void;
        iter_add_class(index: number, name: string): void;
    }
    interface GtkSettings extends SignalEmitter {
        gtk_enable_animations: boolean;
        gtk_dnd_drag_threshold: number;
    }
    interface GtkIconTheme extends SignalEmitter {
        has_icon(name: string): boolean;
        lookup_icon(name: string, size: number, flags: number): unknown | null;
    }
    interface GtkModule {
        WidgetPath: new () => GtkWidgetPath;
        StyleContext: new () => GtkStyleContext;
        Window: { $gtype: unknown }; Entry: { $gtype: unknown }; TreeView: { $gtype: unknown };
        StateFlags: { NORMAL: number; SELECTED: number };
        DirectionType: { UP: number; DOWN: number };
        PolicyType: { AUTOMATIC: number; NEVER: number };
        IconTheme: { get_default(): GtkIconTheme | null };
        Settings: { get_default(): GtkSettings | null };
    }
    interface MetaModule {
        LaterType: { BEFORE_REDRAW: number };
        later_add(type: number, callback: () => boolean): number;
        later_remove(id: number): void;
        Window: { prototype: MetaWindow };
        Workspace: { prototype: MetaWorkspace };
        ButtonFunction: { CLOSE: number };
        KeyBindingAction: { CLOSE: number; WORKSPACE_DOWN: number; TOGGLE_WINDOW_SELECTION?: number };
        MaximizeFlags: { HORIZONTAL: number; VERTICAL: number };
        MotionDirection: { LEFT: number; RIGHT: number };
        X11BackgroundActor: { new_for_display(display: Display): Actor };
        Background: new (properties: { meta_display: Display }) => MetaBackground;
        BackgroundActor: new (properties: { meta_display: Display; monitor: number }) => MetaBackgroundActor;
        BackgroundImageCache?: { get_default(): { load(file: File): MetaBackgroundImage } };
        create_background_for_monitor?: (display: Display, monitorIndex: number) => Actor | null;
        disable_unredirect_for_display(display: Display): void;
        enable_unredirect_for_display(display: Display): void;
        is_wayland_compositor(): boolean;
        prefs_get_button_layout(): { left_buttons: number[]; right_buttons: number[] };
        prefs_get_workspaces_only_on_primary(): boolean;
    }
    interface CinnamonModule extends CinnamonModuleLike {
        GLSLEffect: new () => GLSLEffect;
        SnippetHook: { FRAGMENT: number };
        AppSystem: { get_default(): AppSystem };
        DocSystem: { get_default(): { get_all(): RecentInfo[] } };
        WindowTracker: { get_default(): { get_window_app(window: MetaWindow): App | null; is_window_interesting(window: MetaWindow): boolean } };
        StageInputMode: { FULLSCREEN: number; NORMAL: number };
        AppState?: { STOPPED: number; STARTING: number; RUNNING: number };
        ActionMode?: { OVERVIEW: number };
        get_event_state(event: Event): number;
    }
    interface GLSLEffect {
        enabled: boolean;
        _init(): void;
        get_uniform_location(name: string): number;
        set_uniform_float(location: number, components: number, values: number[]): void;
        add_glsl_snippet(hook: number, declarations: string, code: string, replace: boolean): void;
    }
    interface GObjectModule {
        registerClass<T>(klass: T): T;
        registerClass<T>(metadata: { GTypeName: string }, klass: T): T;
        signal_lookup(name: string, type: unknown): number;
        signal_query(id: number): { n_params: number };
        type_is_a(type: unknown, isA: unknown): boolean;
        TYPE_OBJECT: unknown;
        BindingFlags: { SYNC_CREATE: number };
    }
    interface GioModule {
        Cancellable: new () => Cancellable;
        Settings: new (properties: { schema_id: string }) => GioSettings;
        File: { new_for_path(path: string): File; new_for_uri(uri: string): File };
        FileQueryInfoFlags: { NOFOLLOW_SYMLINKS: number };
        FileType: { DIRECTORY: number };
        app_info_launch_default_for_uri(uri: string, context: unknown): boolean;
        IOErrorEnum: { NOT_FOUND: number };
        FileCreateFlags?: { NONE: number; REPLACE_DESTINATION: number };
        ThemedIcon?: { new_from_names(names: string[]): unknown };
        AppInfo?: {
            get_default_for_type(type: string, mustSupportUris: boolean): GioAppInfo | null;
            get_recommended_for_type(type: string): GioAppInfo[];
            launch_default_for_uri_async?(uri: string, context: unknown, cancellable: Cancellable | null,
                callback: (source: unknown, result: AsyncResult) => void): void;
            launch_default_for_uri_finish?(result: AsyncResult): boolean;
        };
        DBus?: { session: { call(name: string, path: string, iface: string, method: string, parameters: unknown, replyType: unknown, flags: number, timeout: number, cancellable: Cancellable | null, callback: (connection: { call_finish(result: AsyncResult): unknown }, result: AsyncResult) => void): void } };
        DBusCallFlags?: { NONE: number };
        content_type_guess?(filename: string | null, data: Uint8Array | null): [string, boolean];
        content_type_get_icon?(type: string): unknown;
    }
    interface GioAppInfo {
        get_id(): string | null;
        get_name(): string;
        launch(files: File[], context: unknown): boolean;
        should_show?(): boolean;
    }
    interface GioError extends Error {
        matches(domain: unknown, code: number): boolean;
    }
    // ui/placesManager.js: `id` is "bookmark:" or "mount:" and the URI.
    interface PlaceInfo {
        id: string;
        name: string;
        iconFactory(size: number): Actor;
    }
    interface GLibModule extends GLibLike {
        FileTest: { EXISTS: number };
        PRIORITY_LOW: number;
        PRIORITY_DEFAULT: number;
        PRIORITY_HIGH: number;
        PRIORITY_DEFAULT_IDLE: number;
        /** Schedule a callback at the given priority (default: PRIORITY_DEFAULT_IDLE). */
        idle_add(priority: number, callback: () => boolean | void): number;
        UserDirectory: { DIRECTORY_DESKTOP: number; DIRECTORY_DOCUMENTS: number; DIRECTORY_DOWNLOAD: number; DIRECTORY_MUSIC: number; DIRECTORY_PICTURES: number; DIRECTORY_VIDEOS: number };
        get_home_dir(): string;
        get_user_config_dir?(): string;
        get_user_cache_dir?(): string;
        spawn_async?(workingDirectory: string | null, argv: string[], envp: string[] | null, flags: number, childSetup: null): [boolean, number];
        SpawnFlags?: { SEARCH_PATH: number };
        Variant?: new (signature: string, value: unknown) => unknown;
        path_get_dirname?(path: string): string;
        get_real_time?(): number;
        mkdir_with_parents?(path: string, mode: number): number;
        file_set_contents?(path: string, contents: string | Uint8Array): boolean;
        Bytes?: new (data: Uint8Array) => unknown;
        get_language_names?(): string[];
        get_user_special_dir(directory: number): string | null;
        path_get_basename(path: string): string;
        path_is_absolute(path: string): boolean;
        file_test(path: string, test: number): boolean;
    }
    interface UtilModule {
        spawn(argv: string[]): number | undefined;
        trySpawn(argv: string[]): number | undefined;
        getDesktopActionIcon(action: string): string | null;
    }
    interface CinnamonImports {
        byteArray: { toString(bytes: Uint8Array): string; fromString(text: string): Uint8Array };
        gettext: {
            bindtextdomain(domain: string, directory: string): void;
            dgettext(domain: string, message: string): string;
            gettext(message: string): string;
        };
        gi: {
            St: StModule; Clutter: ClutterModule; Gtk: GtkModule;
            Graphene: { Point: new (properties: GraphenePoint) => GraphenePoint };
            Pango: { EllipsizeMode: { END: number; NONE: number; START: number }; WrapMode: { WORD_CHAR: number } };
            Atk?: { Role: { PUSH_BUTTON: number } };
            Meta: MetaModule; Cinnamon: CinnamonModule; Gio: GioModule; GLib: GLibModule; GObject: GObjectModule;
            CMenu: { TreeItemType: { INVALID: number; DIRECTORY: number; ENTRY: number } };
        };
        ui: { extension: { Type: { EXTENSION: object }; unloadExtension(uuid: string, type: object, deleteConfig: boolean): void; getCurrentExtension?: () => { uuid: string; imports?: ExtensionModules | null } | null }; cinnamonEntry: { addContextMenu(entry: Entry): void }; environment: { adjustAnimationTime(duration: number): number }; layout?: { readonly __file__?: string }; main: MainRuntime; dnd: DndModule; popupMenu: PopupModule; settings: SettingsModule; applet: AppletModule; appletManager: { appletsLoaded: boolean; promises: Promise<unknown>[] } };
        mainloop: MainloopLike & { idle_add(callback: () => boolean | void, priority?: number): number };
        signals: { addSignalMethods(prototype: object): void };
        misc: {
            signalManager: { SignalManager: new () => SignalManager };
            config: ConfigLike;
            util: UtilModule;
            pointerTracker: { PointerTracker: new () => { hasMoved(): boolean } };
            gridNavigator: { nextIndex(count: number, columns: number, current: number, symbol: number): number };
            windowUtils: { createWindowClone(window: MetaWindow, x: number, y: number, transients: boolean): Array<{ actor: Actor; x: number; y: number }> };
        };
        extensions: { 'modern-overview@mykesarria': ExtensionModules };
    }
}
