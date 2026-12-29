# Migration notes: alpha6 JS → alpha18-menu-focus2

## History

The archived alpha6 runtime is the original behavioral reference. alpha7 introduced generated TypeScript output, and alpha8-ts3 applied strict typing to the five integration modules. Their documented Cinnamon 6.6.9 checks belong to those earlier versions.

## alpha18-menu-focus2: app hover across native modal menus

The LMDE 7 report exposed an interaction that the no-op popup-manager stub did not represent. Cinnamon 6.6 blocks pointer events outside its active popup/source and transfers keyboard focus into the popup. A private manager subclass now permits app/result ENTER, LEAVE and MOTION while retaining native click dismissal and keyboard/scroll filtering. Source Grid buttons and app search rows hold a separate context-menu highlight, released on close, failed open, replacement and destruction. Native submenu navigation is unchanged.

The harness now models modal capture and focus transfer. Six regressions cover source highlighting, sibling hover with a window submenu, outside-click isolation, Escape and repeated teardown, failed opening and search selection. An optional check evaluates the locally installed PopupMenuManager code unchanged against the simulated actors. The performance test now keeps focus inside an open menu and explicitly releases restored source focus before asserting offscreen eviction, matching Cinnamon's native contract. Desktop visual confirmation remains pending.

## alpha17-menu-contrast1: one menu surface and label contrast

The alpha16 native screenshot exposed two painted menu containers and a separator row receiving the drawing area's color. The outer popup is now transparent, suppresses native images/gradients/shadows and preserves Cinnamon's size limits. Only the inner content box paints the rounded surface. The native separator drawing area receives explicit 1px Cairo gradient properties; its row stays transparent. This follows the [Cinnamon 6.6 popup and separator implementation](https://github.com/linuxmint/cinnamon/blob/6.6.9/js/ui/popupMenu.js).

App/result/menu labels now receive direct text colors rather than depending on parent inheritance. Normal/hover text also considers the translucent backdrop and card over light/dark wallpaper samples; selected text continues to use the accent's contrast. Result descriptions are less muted. All strings remain cached per theme refresh. Tests use mounted Grid labels and the actual app, calculator, file and web row builders, including a live theme change while selected. Native visual confirmation remains pending.

## alpha16-menu-theme1: GTK palette and native popup placement

The Grid context menu now calls `new PopupMenu.PopupMenu(sourceActor, St.Side.TOP)`. Cinnamon 6.6 uses the second parameter as an orientation; the earlier `0.5` plus third argument did not represent an alignment API and could leave the popup without a valid positioning branch. Cinnamon centers a top-oriented menu on its source actor and clamps it to the monitor. The new regression suite covers transformed source positions and negative/offset monitor coordinates.

The nested list of application windows is a `PopupSubMenu`, which is an inline scrollable container. It does not implement the top-level `setCustomStyleClass()` method. The correction leaves its native container intact and styles its actor through the theme adapter. Menu size constraints written by Cinnamon during opening are preserved when palette colors refresh.

Color resolution now prioritizes GTK's window, entry and selected-row contexts, then falls back to invisible Cinnamon probes. The extension keeps its own component geometry. Selected text uses measured contrast rather than a brightness threshold, and all interaction-state color strings are derived once per palette refresh.

## alpha15-themefix1: protected visuals and public module bindings

The user confirmed working i18n, but alpha14's broad native CSS inheritance produced visual regressions. The alpha13 backdrop is restored exactly: base rgba(5,7,14,0.84), vertical start rgba(27,31,48,0.72), end rgba(3,5,10,0.95). Visible components now use private project selectors. Only numeric RGB values cross from invisible native probes; theme alpha, images, padding, borders and fonts do not. The project controls opacity and dimensions, including the rounded search entry and window overlays. Native icons remain. Drag completion explicitly resets a retained clone to opacity 255, while leaving held and snap-back actors under native DND ownership.

The user's `var name = function name` changes are retained and completed in appGrid/workspace TypeScript. All public module members now follow that convention, enforced against source and generated output before publication. Private functions do not need conversion. There is no post-build rewriting. Source installation rebuilds when dependencies are available, avoiding installation of a stale dist after source changes.

The proposed explanation that strict CJS never exposes function declarations is not a general rule: [Cinnamon 6.6.9 export discovery explicitly recognizes functions](https://raw.githubusercontent.com/linuxmint/cinnamon/6.6.9/js/misc/fileUtils.js), and a local GJS strict-module check resolved both a declaration and a var function. A separate GJS experiment reproduced old module contents surviving a disk update in the same process, with the new function appearing after a fresh process. Cache/mixed runtime is therefore a plausible cause, not a proven diagnosis of the VM error. Keep reinstalling the complete package and logging out/in between code updates. The init guard now explains this recovery when the translation API is missing.

The supplied 09:40:53 session excerpt did not load Modern Overview, so its absence of errors was inconclusive. The 09:44:41 excerpt explicitly reports `[CMO][Extension] enabled runtime=6.6.9` and a loaded extension, confirming successful loading after the manual correction/restart. It does not isolate which change fixed the earlier failure or verify opening, DND, theme rendering or cleanup. The workflow installed before validation rebuilt dist, so the installed files can differ from the validated build.

Validation then included 69 simulated scenarios, stronger DND opacity assertions, color-only theme changes and fallback, stale-module diagnostics, source export guards and local GJS evaluation of all eleven generated modules/init with stubbed shell APIs. Six catalogs pass native gettext lookup. Native Cinnamon visual confirmation of alpha15 is pending.

## alpha14-adapt1: adaptive layout, gettext and native themes

Overview recalculates a panel-aware header and content area on monitor/theme changes while preserving its current view, query and focus. Grid columns use available width, native scrollbar/padding sizes, UI scale and measured label height. HiDPI spacing is converted back to logical CSS pixels before reuse. Empty workspace geometry remains positive in constrained areas. Monitor-count changes rebuild workspace previews; pending layout waits for DND to release the dragged clone, and view transitions are settled before replacing actors.

All interface text now uses English gettext message IDs. The extension binds its own domain without changing Cinnamon's global domain; six catalogs cover Brazilian/European Portuguese, Spanish, French, German and Arabic. Builds validate placeholders and produce standard MO files, with failure preserving the previous runtime. The installer also provides catalogs in the per-user locale tree for metadata translation.

Fixed palettes, borders and typography were removed in favor of native Cinnamon menu, entry, selection and window-preview styles. Extension CSS describes geometry only. Ten new simulated scenarios cover adaptation and lifecycle boundaries; local GJS verifies native gettext lookup for all six catalogs. The 600-app allocation workloads retain alpha13's counts. Native theme/monitor/language presentation remains to be checked on Cinnamon; see [ADAPTABILITY.md](ADAPTABILITY-ALPHA17.md).

## alpha13-perf1: bounded UI work and native motion

AppGrid keeps the complete logical catalog but mounts icons only around the viewport, retaining a focused row or open menu source until it can be released. Reserved row geometry supports immediate Home/End navigation; theme padding, spacing and measured row height avoid accumulated positioning errors at different scales. Search invalidates old asynchronous work immediately, groups consecutive text notifications into one idle update, and flushes the latest query on Enter/arrows. Matching app actors are reused with a cache bounded by the current result limit. Returning to the original query after a rapid edit restarts cancelled file discovery.

Window resize notifications coalesce per monitor; showing overlays refreshes keyboard selection once per monitor and skips inactive workspaces. DND ownership checks remain in place. Native Clutter quad/cubic curves and timings are shared in constants.ts, with a single parent fade during opening. Cinnamon retains animation-policy ownership.

Fourteen new simulated scenarios cover these boundaries. The allocation comparison and its native-measurement limits are documented in [PERFORMANCE.md](PERFORMANCE-UNTIL-1.0.0.md).

## alpha12-flow1: view focus, empty workspaces and result activation

The follow-up report identified three behavioral defects. Tab first focused Search through `_setBaseView()`, then deferred focusing the app boundary; completion of the opening animation could reset that focus again. A delayed shortcut-close could also outlive an explicit Tab navigation. Tab now cancels that close, focuses the destination directly and preserves the requested first/last boundary. A layout retry is needed only when focus assignment did not take effect, and cannot override subsequent typing or a different focus target. The opening animation preserves the user's current focus.

`WorkspaceMonitor._doRemoveWindow()` explicitly hid Overview when its last clone had been closed through the Overview. It now updates the empty-workspace placeholder and retains the open launcher. Existing explicit exit actions still work.

The search entry's Enter handler previously constructed a browser URL independently of the visible results. It now delegates to SearchResults' selected action. SearchResults tracks a default highlighted row separately from Clutter's text-editing focus, so the user can keep typing while Enter activates the first result. Arithmetic stays first, apps follow, asynchronously discovered files are inserted before Web, and explicit keyboard selection survives those insertions. URLs still open their destination. A default web activation waits for the pending local provider; query changes, explicit navigation and teardown cancel it. Arithmetic parsing and app matching reuse the existing bounded implementations.

Thirteen workflow scenarios cover opening/rapid Tab switches, empty catalogs and layout retries, closing all windows then launching an app, app/math activation, delayed files, stable explicit selection, web fallback, URLs and cancellation. The initial ten cases failed against alpha11 and pass with this change. The existing UI, DND, caret and keyboard suites also pass. Native focus/rendering and the calculator launch still require confirmation in Cinnamon 6.6.x.

## alpha11-keys1: non-text keys and the Unicode API contract

The alpha10 VM report still contained Pango cursor warnings. Pressing Alt or another modifier outside the search field moved focus into it and disrupted subsequent input; an already focused entry was unaffected. The previous caret-ordering correction did not resolve this trigger.

The stage handler incorrectly declared `get_key_unicode()` and `insert_unichar()` as numeric APIs. GI marshals their `gunichar` values as JavaScript strings, with an empty string representing zero. Comparing that value with numeric zero allowed non-text keys through; inserting the empty string marshals back to U+0000. See the [GJS input conversion](https://gnome.pages.gitlab.gnome.org/gjs/gi/arg-cache.cpp.gcov.html) and [empty-string conversion](https://gnome.pages.gitlab.gnome.org/gjs/gjs/jsapi-util-string.cpp.gcov.html). Local GJS 1.88.1 checks confirmed the string/empty-string mapping; local Clutter 18 introspection identified both consumed arguments/results as `UNICHAR`. These checks establish the binding contract, not a Cinnamon session result.

The source and declarations now use the string contract. Forwarding validates a single Unicode character before moving focus and rejects empty, NUL, control, line-break and malformed values. Ctrl, Alt and both Super modifier masks preserve shortcut handling; Shift and AltGr can still produce text. Plain Backspace returns to an existing query, while an empty query does not capture focus. Already focused text editing remains owned by Clutter.

The harness now models string-valued Unicode insertion instead of converting a numeric codepoint. Six keyboard scenarios cover modifier-only presses, control characters, shortcuts, Unicode/Shift/AltGr, native editing ownership and invalid input. The Alt regression failed against alpha10 and passes with this correction. The NUL insertion path is a plausible contributor to the Pango warning; confirming the warning has stopped still requires testing on the user's VM.

## alpha10-dnd1: drag geometry and caret corrections

The user reported working general visuals and navigation on 2026-09-08, but dragging a window back across workspaces could make it appear dropped while the pointer remained grabbed. The supplied session log also contained repeated `pango_layout_get_cursor_pos` warnings. This is a partial session result for alpha9-ts4, not a complete runtime sign-off.

The regression test reproduced workspace layout changing a held clone from pointer coordinates/scale to its workspace slot when returning to its original workspace. `positionWindows()` now reserves the slot while excluding the drag-owned actor from geometry writes. Drag start cancels leftover overview animations before native DND begins; overlays remain hidden during drag and snap-back, and normal layout resumes on `drag-end`. The existing deferred real-window move is preserved and tested. `[CMO][DND] begin` and `end` logs distinguish the drag lifecycle from workspace switching.

Caret normalization now waits for native text insertion/deletion to finish, coalesces requests, preserves Clutter's valid `-1` end-of-buffer sentinel, and cancels queued work during teardown. It avoids changing cursor indexes inside `text-changed`, where a later native insertion/deletion delta can change them again. The tests model this ordering using the [Clutter buffer signal implementation](https://raw.githubusercontent.com/GNOME/mutter/gnome-42/clutter/clutter/clutter-text-buffer.c) and [Clutter text cursor updates](https://raw.githubusercontent.com/GNOME/mutter/gnome-42/clutter/clutter/clutter-text.c). The supplied Pango warning still needs to be checked on the actual VM after this change.

Validation adds four DND scenarios (workspace round trips while holding, snap-back, pending animations, accepted drop) and three caret scenarios (Unicode insertion, deletion, repair/teardown) to the existing suites. These tests reproduce the previous defects in the simulated runtime; native rendering and pointer capture remain subject to session testing.

## alpha9-ts4: complete strict migration

All ten modules now compile together with full strictness and checked declarations. The remaining UI modules — `overview`, `workspacesView`, `workspace`, `appGrid` and `searchResults` — use typed classes and explicit state, callback and native-object contracts.

Type-only module exports replace isolated per-file compilation. Runtime exports remain top-level variables/functions for Cinnamon's loader. Actual module types now check cross-module calls instead of relying on duplicated permissive declarations. The activation state includes the existing Search state.

The TypeScript policy remains `latest`, with a lockfile recording compiler 7.0.2 for this revision. A failed compilation preserves the last complete installable runtime, and concurrent builders serialize publication.

## Corrections found during migration

- Track and disconnect the shared application-catalog invalidation listener on disable and partial-enable rollback. Search reuses the same complete metadata catalog.
- Cancel pending Tab/menu focus callbacks and deferred workspace-window operations when their owner is destroyed.
- Disconnect the one-shot workspace `showing` listener even if teardown occurs before it fires.
- Guard window overlays and search callbacks against access after destruction; make relevant cleanup methods idempotent.
- Add `Workspace.positionWindows()` delegation, previously called by WorkspacesView but missing from Workspace.
- Use native PopupComboMenu methods directly for keyboard actions; there is no child `menu` object on this popup. Track source-actor signals and release them on close/destroy.
- Destroy overview views before restoring the facade, so adjustment cleanup cannot mutate stock Overview state.
- Continue disposing other views if one view's cleanup fails, while recording the error.
- Handle missing optional theme/GTK data without generating undefined geometry values.

During the strict migration, search ranking, calculator semantics, layouts, native shortcut ownership and activation timings remained the reference behavior. Lifecycle fixes reduce retained work; no frame-rate or memory benchmark improvement is claimed. The later workflow changes are described above.

## Verification

`npm run validate` checks the whole strict project, generated syntax/metadata, CJS module compatibility, source policy, existing activation/bridge suites, 16 UI/lifecycle regression scenarios, and previous-package preservation on compiler failure. Tests load the generated JavaScript, including interactions between all modules.

The user session reports and subsequent fixes are recorded above. On 2026-09-09, alpha13-perf1 received a positive general-use/fluency report on Cinnamon 6.6.9, with validation passing in the VM and no errors or Pango warnings in the supplied filtered session excerpt. Four drag lifecycles have matching start/end records. This is a native smoke-test baseline; detailed scenario coverage and native performance captures remain separate. See [TESTING.md](TESTING-UNTIL-1.0.0.md) for the recorded evidence and remaining checks.
