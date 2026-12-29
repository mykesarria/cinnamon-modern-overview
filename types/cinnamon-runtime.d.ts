// Cinnamon/CJS runtime boundary declarations for Modern Overview.
//
// The real Cinnamon API surface is dynamic and includes private shell objects.
// The consumed native surface is declared in cinnamon-ui.d.ts. The interfaces
// below also describe reversible hooks and capability-checked private fields.
/// <reference path="./cinnamon-ui.d.ts" />
declare const imports: CMO.CinnamonImports;
declare const global: CMO.Global;
declare function _(text: string): string;

declare namespace CMO {
    type OverviewState = 'closed' | 'workspaces' | 'apps' | 'search';
    type ActivationSequence = 'from-closed' | null;
    type RuntimeMethod = (...args: unknown[]) => unknown;

    interface ActivationControllerOptions {
        getState: () => OverviewState;
        showWorkspaces: () => void;
        showApps: () => void;
        hide: () => void;
        closedDoubleMs?: number;
        openSingleMs?: number;
        now?: () => number;
        schedule?: (ms: number, callback: () => void) => number;
        cancelSource?: (id: number) => void;
    }

    interface GlobalSettingsLike extends SignalEmitterLike {
        get_int(key: string): number;
        set_int(key: string, value: number): boolean;
        get_boolean(key: string): boolean;
        set_boolean(key: string, value: boolean): boolean;
    }

    interface CinnamonGlobal {
        log(message: string): void;
        logWarning(message: string): void;
        logError(message: string, error?: unknown): void;
        logError(error: Error): void;
        unset_cursor(): void;
        settings: GlobalSettingsLike;
        [key: string]: unknown;
    }

    interface GLibLike {
        get_monotonic_time(): number;
    }

    interface MainloopLike {
        timeout_add(ms: number, callback: () => boolean): number;
        idle_add(callback: () => boolean): number;
        source_remove(id: number): void;
    }

    interface XletSettingsLike extends SignalEmitterLike {
        isReady?: boolean;
        getValue(key: string): unknown;
        setValue?(key: string, value: unknown): void;
        finalize(): void;
    }

    interface SettingsModule {
        ExtensionSettings: new (bindObject: object, uuid: string) => XletSettingsLike;
    }

    interface OwnDescriptorRecord {
        hadOwn: boolean;
        descriptor: PropertyDescriptor | undefined;
    }

    interface SignalEmitterLike {
        connect(signalName: string, callback: (emitter: unknown, ...args: unknown[]) => void): number;
        disconnect(signalId: number): void;
        emit(signalName: string, ...args: unknown[]): void;
    }

    interface WorkspaceManagerDesktopLike extends Partial<SignalEmitterLike> {
        toggle_desktop?: RuntimeMethod;
        show_desktop?: RuntimeMethod;
        [key: string]: unknown;
    }

    interface OverviewLike extends SignalEmitterLike {
        visible: boolean;
        animationInProgress: boolean;
        isAppGridVisible: boolean;
        isSearchVisible: boolean;
        [key: string]: unknown;
    }

    type ModernOverviewLike = Overview;

    interface BridgeLike {
        enable(): void;
        disable(): void;
    }

    interface ActorLike {
        x: number;
        y: number;
        width: number;
        height: number;
        opacity: number;
        show(): void;
        remove_all_transitions(): void;
        set_position(x: number, y: number): void;
    }

    interface MonitorGeometry {
        x: number;
        y: number;
        width: number;
        height: number;
    }

    interface PanelLike extends SignalEmitterLike {
        panelId?: number;
        actor?: Actor | null;
        _leftBox?: Actor | null;
        _centerBox?: Actor | null;
        _rightBox?: Actor | null;
        height?: number;
        heightForZones?: number;
        monitor?: MonitorGeometry | null;
        monitorIndex?: number;
        toppanelHeight?: number;
        panelPosition?: number;
        getIsVisible?: () => boolean;
        getPanelZoneIconSize?: (zone: string, iconType: number) => number;
        _destroyed?: boolean;
        _disabled?: boolean;
        _autohideSettings?: unknown;
        _hidden?: boolean;
        _shouldShow?: boolean;
        _showHideTimer?: number;
        _modernOverviewMode?: boolean;
        _modernOverviewWasDisabled?: boolean;
        _updatePanelVisibility?: RuntimeMethod;
        _queueShowHidePanel?: RuntimeMethod;
        _setClipRegion?: (enabled: boolean) => unknown;
        disable?: () => unknown;
        [key: string]: unknown;
    }

    interface PanelRecord {
        panel: PanelLike;
        updateVisibility: OwnDescriptorRecord;
        queueVisibility: OwnDescriptorRecord;
        modernMode: OwnDescriptorRecord;
        modernWasDisabled: OwnDescriptorRecord;
        updateHook: RuntimeMethod;
        queueHook: RuntimeMethod;
        originalUpdateVisibility?: RuntimeMethod;
    }

    interface PanelManagerLike {
        panels?: Array<PanelLike | null | undefined>;
        getPanelsInMonitor?: (monitorIndex: number) => Array<PanelLike | null | undefined>;
        [key: string]: unknown;
    }

    interface LayoutManagerLike extends SignalEmitterLike {
        monitors?: MonitorGeometry[];
        primaryMonitor?: MonitorGeometry | null;
        updateChrome?: () => void;
    }

    interface MainLike {
        overview: OverviewLike;
        popup_rendering_actor: Actor | null;
        expo?: { visible: boolean } | null;
        panelManager: PanelManagerLike;
        layoutManager: LayoutManagerLike;
    }

    interface CinnamonModuleLike {
        get_file_contents_utf8_sync(path: string): string;
    }

    interface ConfigLike {
        PACKAGE_VERSION?: string;
    }

    interface EaseParams {
        x?: number;
        y?: number;
        opacity?: number;
        scale_x?: number;
        scale_y?: number;
        duration?: number;
        mode?: number;
        onComplete?: () => void;
        onStopped?: () => void;
        [key: string]: unknown;
    }

    interface AppSearchMetadata {
        app?: App;
        displayName: string;
        description: string;
        keywords: string;
        desktopId: string;
        name: string;
        descriptionSearch: string;
        keywordsSearch: string;
        idSearch: string;
        nameWords: string[];
        descriptionWords: string[];
        keywordWords: string[];
        idWords: string[];
        initials: string;
        compactName: string;
        searchText: string;
    }
}

interface String {
    format(...args: unknown[]): string;
}
