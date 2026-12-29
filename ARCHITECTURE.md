# Architecture

How the extension is built and which module owns what. Comparison with Cinnamon's own Overview, GNOME and KDE that led to these choices: [NATIVE-OVERVIEW-BASES.md](docs/history/NATIVE-OVERVIEW-BASES.md) (in Portuguese). Rules for changing it: [MAINTENANCE.md](docs/MAINTENANCE.md).

## Source and runtime

All thirty runtime modules compile in a single strict TypeScript project. Cinnamon still loads separate plain JavaScript modules through its CJS loader.

```text
src/*.ts + types/*.d.ts
    | one strict project, ES2021, module: preserve
    v
dist/modern-overview@mykesarria/*.js
    | explicit public var module members
    v
Cinnamon / CJS
```

Each source declares type-only exports describing its public runtime surface:

```ts
var Example = class Example {
    show(): void { /* implementation */ }
};
export type Module = { Example: typeof Example };
```

The public members in each Module contract must be top-level `var` bindings in both source and output. `scripts/check-module-exports.py` verifies this before publication and writes a runtime inventory; it never transforms generated JavaScript.

These exports isolate lexical scopes for TypeScript and disappear completely from JavaScript. `CMO.ExtensionModules` imports the real module types; a renamed/missing method or incompatible parameter can therefore fail compilation across files. `module: preserve`, `verbatimModuleSyntax` and explicit strict-mode directives preserve CJS output. Runtime imports/exports and CommonJS wrappers are forbidden by validation.

`useDefineForClassFields: false` avoids introducing native property descriptors. Fields initialized through the existing `_init()` entry points use definite-assignment annotations; each constructor invokes its initializer. Signal methods provided by Cinnamon are declared without emitting instance fields. WindowContextMenu retains the native PopupComboMenu prototype and explicitly invokes its initializer, preserving native setup order.

## Application modules

The application launcher is split by responsibility. Each module owns its own state and reaches the others through the shared `Extension` importer:

| Module | Owns |
|---|---|
| `appCatalog.ts` | The installed-application catalog cache and its `installed-changed` invalidation. `releaseAppCatalog()` is the single release point on disable: it also releases usage, pending app drops and the icon theme. |
| `appSearch.ts` | Search metadata, query preparation, direct and fuzzy scoring, `findAppMatches()` and `singleLine()`. |
| `appUsage.ts` | The local usage history (`~/.cache`) that ranks the apps you use among equal matches. |
| `appIcons.ts` | App icons validated against the current icon theme, the lookup cache and its theme signal. |
| `appActions.ts` | Activating and launching apps, placing a dropped app's window on its workspace, and listing an app's windows. |
| `appContextMenu.ts` | The single context menu shared by grid items and search results. |
| `appGrid.ts` | The virtualized grid view only. |

The dependency order is acyclic: `appIcons`, `appUsage`, `appSearch`, `appActions`, `appCatalog`, `appContextMenu`, `appGrid`. The test harness loads modules in that order because sibling bindings are read at module load.

## Overview modules

`overview.ts` keeps the Overview lifecycle and the views/switcher state machine. Self-contained parts live in their own modules as objects the Overview owns:

| Module | Owned as | Owns |
|---|---|---|
| `overviewBackdrop.ts` | `Overview._backdrop` | The `org.cinnamon.desktop.background` wallpaper source, the per-monitor `Meta.BackgroundActor`s of the current scene (on Cinnamon 6.8, which has no `Meta.Background`, the `Meta.create_background_for_monitor` actors over black, dimmed through their opacity), their dim level, the timeline that animates it and the veil/dim trade. It reads the tint actor and the solid-backdrop flag from the Overview. |
| `workspaceSwipe.ts` | `Overview._swipe` | The Windows view's scroll adjustment, the pointer drag captured on the stage, its physical release watch, the commit/cancel decision and the Cinnamon 6.8 touchpad swipe. Results are emitted on the Overview as `swipe-scroll-begin`/`swipe-scroll-end`. |
| `overviewScene.ts` | `Overview._scene` | The spare Windows view built while the Overview is closed, the signals that make it stale, its signature and the delayed rebuild. The launcher warm-up that follows a settled spare stays in the Overview. The spare is dormant (`WorkspacesView.dormant`): it ignores window events until `wake()` adopts it, because a laid-out preview could no longer zoom out from the desktop. |
| `overviewKeyboard.ts` | `Overview._keyboard` | Key handling on the stage and in the search entry, input-method composition, the search caret and focus moves between the search entry, the Windows view and the app grid. |

`Overview` keeps the public entry points (`setScrollAdjustment()`, `beginWorkspaceSwipe()`, `cancelWorkspaceSwipe()`, `workspaceScrollBegin/Update/End()`, `_focusSearchEntry()`, `_onStageKeyPress()` and the other handlers that are connected by name), so callers outside the Overview are unchanged. These modules load after `workspacesView` and before `overview`.

The views/switcher block (`_setBaseView()`, `_applyViewMode()`, the view actors and their transitions) stays in `overview.ts`. It is the Overview's core state machine and reads or writes about fifty Overview members; moving it would only turn them into host accessors.

## Window preview modules

`workspace.ts` keeps `Workspace` (one per workspace) and `WorkspaceMonitor` (window layout, keyboard selection, drop targets, the opening and closing motion of one monitor). The preview pieces it builds live apart:

| Module | Owns |
|---|---|
| `windowContextMenu.ts` | The window menu and the one-menu-at-a-time state: `openWindowMenu()`, `isContextMenuOpen()`, `closeContextMenu()`. |
| `windowClone.ts` | `WindowClone` (the live clone, privacy blur, hover scale, drag), `syncPrivacy()`, `makeOverviewDraggable()` and `WindowPositionFlags`. |
| `windowOverlay.ts` | `WindowOverlay`: app icon, caption, close button, border and the demands-attention state of one preview. |

They load in that order, before `workspace`. `workspace.ts` still exposes `WindowPositionFlags` for `workspacesView`.

## Search modules

`searchResults.ts` keeps the `SearchResults` panel: sections, rows, reconciliation, keyboard selection and the asynchronous file scan. The pure parts it calls live apart and load before it:

| Module | Owns |
|---|---|
| `searchFiles.ts` | File query parsing, scan limits, file name, parent and candidate scoring. |
| `searchActions.ts` | URI and web destinations, launching, copying, open-with entries and file/folder context actions. |
| `searchPlaces.ts` | The places (home, XDG folders, Trash, bookmarks, mounts) from Cinnamon's own `Main.placesManager`, their matching and themed file/place icons. |
| `searchCalculator.ts` | Detecting and evaluating arithmetic without `eval`. |

## Test access

Tests reach the extension through `tests/access.js`: `A.overview(r)` finds the Overview by its root actor name, `cmo-overview` (the native tools `tools/soak.js` and `scripts/benchmark-native.py` use the same name); `A.symbol(r, 'WindowClone')` finds a public binding in whichever module exports it; `A.owner(r, name)` returns that module to replace the binding in a test; `A.state(r, 'liveClones.size')` reads private module state; `A.backdrop/swipe/scene/keyboard(o)` reach the objects the Overview owns. `tests/access-policy.js` runs in `npm test` and `npm run validate` and rejects the direct forms in other test files. Moving a class between modules needs no test change; moving state between owners changes only `tests/access.js`.

## Contracts

- `types/cinnamon-ui.d.ts` describes the consumed Clutter/St, Meta, Gio, application, popup, event and signal APIs.
- `types/cinnamon-runtime.d.ts` describes reversible shell hooks, activation states and shared search metadata.
- `unknown` is reserved for external values requiring normalization, opaque native handles and dynamic integration boundaries. Internal app entries, view states, window slots and file candidates have concrete types.
- Private APIs still require runtime capability checks. These declarations describe what is used of Cinnamon 6.6 and 6.8; they are not a complete introspection binding or a compatibility guarantee for future Cinnamon releases.
- `strict: true` and `skipLibCheck: false` apply to every source and declaration. Validation rejects explicit `any` and `@ts-ignore`/`@ts-nocheck`/`@ts-expect-error` suppression directives.

## Lifecycle and ownership

`extension.enable()` creates panel hooks, the overview and its facade. Failures roll back acquired resources. Disable destroys Modern Overview while its facade and panel hooks remain available, then restores the stock methods and panels.

The facade (`overviewBridge.ts`) routes the stock Overview's public methods to Modern Overview, including the Cinnamon 6.8 gesture API (`gestureBegin/Update/End`) that `ui/gestures/actions.js` calls directly, and mirrors only the externally read fields (`visible`, `animationInProgress`, `isAppGridVisible`, `isSearchVisible`). While Modern Overview is visible it also points the public stock `workspacesView` field at one stable scroller so 6.8 touchpad workspace swipes reach it; the field's own descriptor is restored when Modern Overview closes or the bridge is disabled. Private stock fields such as `_shown` stay untouched. See [docs/CINNAMON-68-GESTURES.md](docs/CINNAMON-68-GESTURES.md).

The app catalog is shared across grid/search views. Its invalidation listener belongs to the enabled extension and is disconnected on disable/rollback. Per-view listeners, timers and pending file searches are released by each view. Workspace monitors own deferred window moves/retries. Focus callbacks are tracked so closing or disabling cancels them. Search-caret repairs are deferred until the native buffer mutation finishes; Clutter retains its end-of-buffer sentinel. Window layout leaves drag-owned actors alone until `drag-end`, including the snap-back interval after cancellation.

Base-view transitions assign focus directly to Workspaces or the app boundary. Search retains native text editing while a separate selected-result reference drives highlight and Enter. Result actions have one owner in SearchResults; the entry delegates activation instead of constructing a browser URL. Async file sections insert before Web without replacing existing buttons. Pending default-web activation is scoped to the current query and cancelled by navigation, query changes or teardown. Filesystem search owns at most one active directory enumerator; it is closed asynchronously and idempotently on normal completion, query cancellation or the independent adaptive deadline (up to 420 ms), including the interval between low-priority scoring slices. Removing the last preview updates the empty workspace without closing Overview.

Overview teardown isolates errors from individual views, logs them and continues releasing the remaining views. Animation generations and file-search generations prevent stale callbacks from updating newer or destroyed UI state. Repetitive defensive teardown goes through the small `lifecycle.ts` helper (`removeSource`, `disconnect`, `destroy`, `removeTransitions`) so GI cleanup semantics have one implementation. The helper owns no background work: it does not create timers, polling loops or frame callbacks. `overviewBridge.ts` and `panelBridge.ts` intentionally remain standalone because Cinnamon smoke/rollback paths load them in minimal contexts.

Modules reach each other through one `Extension` importer resolved at load: the extension's own importer from `imports.ui.extension.getCurrentExtension()` on Cinnamon 6.8, which Cinnamon clears on reload, or `imports.extensions[UUID]` on Cinnamon 6.6 and in tests. Sibling modules are read from it lazily, at first use. Do not read `imports.extensions[UUID]` directly: on 6.8 it is a second, never-cleared copy. See [docs/CINNAMON-68-GESTURES.md](docs/CINNAMON-68-GESTURES.md).

## Bounded rendering work

AppGrid retains logical indices and lightweight row containers, mounting only viewport/adjacent icons plus the focused or menu-source row. Native theme dimensions define row bounds; keyboard targets can mount before allocation. Scroll/style updates coalesce and disconnect on destroy. Search separates requested and rendered queries, cancels old provider work immediately, and performs one queued render per notification burst. Enter and navigation flush that render synchronously. The app-row cache retains only current matches and is cleared with the search view.

Workspace monitors coalesce resize layout requests and own their cancellation. Bulk overlay updates refresh focus once per monitor; inactive workspaces keep overlays hidden. The drag-owned actor is still excluded from workspace layout. Shared motion constants use native Clutter easing and Cinnamon animation settings, without JavaScript interpolation callbacks. See [PERFORMANCE.md](PERFORMANCE.md) for measurements.

## Build publication

`constants.ts` binds the extension gettext domain to `~/.local/share/locale`. English message IDs fall back to Cinnamon's shared vocabulary and then the original message. `po/` is the translation source; `scripts/translations.py` checks the template, placeholders and compiled GNU MO lookup before staged publication. Installation also copies only this domain's catalogs into the user's locale tree, for the extension itself and for Cinnamon's metadata UI.

Overview owns one coalesced monitor/theme layout callback. It settles interrupted view transitions, retains query/focus and defers monitor reconstruction until window DND ends. The Grid computes columns from theme insets, scrollbar width, UI scale and label measurement, while keeping its viewport mounting policy. A dedicated `theme.ts` adapter resolves colors from GTK window, entry and selected-row contexts, with invisible Cinnamon probes as fallback. Private `.cmo-*` CSS owns visible structure, fonts, borders and selection shapes. Coalesced GTK/Cinnamon callbacks update live color bindings and are disconnected on disable. See [ADAPTABILITY.md](docs/ADAPTABILITY.md) for the theme rules.

The build compiles and assembles a complete runtime in a temporary directory under the project. A lock serializes builders. The previous runtime is retained until successful assembly and restored if publication fails. Compilation, gettext and public-binding policy errors leave it untouched. This is a filesystem replacement step, not a live Cinnamon reload. The downloadable runtime archive keeps its validator for portable QA, while `install-runtime.sh` uses an explicit allowlist and copies only JavaScript modules, metadata, settings schema, stylesheet and locale catalogs into the user's Cinnamon extension directory.

The source lockfile fixes the compiler for reproducible validation; the dependency declaration continues following the latest stable TypeScript through explicit updates.

## Runtime invariants

- Preserve stock `Main.overview` object identity.
- Leave physical Overview shortcut registration to Cinnamon.
- Restore patched descriptors and shell integration on disable.
- Keep workspace adjustment values finite and workspace-index based.
- Keep generated code free of runtime ESM/CommonJS module syntax.
- Install only the user extension; never modify `/usr/share/cinnamon`.

## Launcher lifetime

A normal close destroys the window, workspace and background actors when the main loop is idle, after the desktop has its input back. One hidden launcher stays: the virtualized grid, the empty search panel, the entry and the view switcher. Disabling the extension, or a failed start, destroys it too. Search results are cleared on close.
