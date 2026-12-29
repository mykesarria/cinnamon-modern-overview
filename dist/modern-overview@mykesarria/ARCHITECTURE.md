# Modern Overview runtime architecture

This directory contains generated ES2021 JavaScript loaded by Cinnamon/CJS. All thirty canonical TypeScript sources and their API declarations compile as one strict project. Type-only exports are erased; Cinnamon sees the explicit public var module bindings.

Runtime invariants:

- Preserve stock `Main.overview` object identity and native shortcut ownership.
- Delegate Overview behavior through `overviewBridge.js` and integrate panels reversibly through `panelBridge.js`.
- Keep DND adjustments finite and workspace-index based. Reserve the dragged clone's layout slot without changing its geometry until native drag-end.
- Defer caret repair until native text updates complete, preserve end-of-buffer sentinels, and cancel queued repairs on teardown.
- Bound mounted app icons to the viewport and preserve focused/menu-source rows. Keep logical keyboard indices for the complete catalog.
- Coalesce search rendering, flush the latest query for Enter/navigation, and retain only current matching app rows.
- Coalesce window resize layouts and use shared native easing with Cinnamon animation policy.
- Adapt monitor/theme geometry without clearing the query; defer relayout during window DND and settle transitions before replacing workspace actors.
- Resolve window, entry and selection colors through GTK, falling back to invisible native probes; use gettext for session language. Private CSS owns visible shape, spacing, typography and borders. Restore preview opacity when DND ends.
- Release view listeners, focus/deferred callbacks and pending file searches on teardown; filesystem search explicitly owns and asynchronously closes its active directory enumerator across completion, cancellation and deadline paths; shared defensive cleanup uses the zero-policy `lifecycle.js` helper.
- Release the shared app catalog on extension disable and failed-enable rollback.
- Destroy the modern views while their facade exists, then restore stock behavior.
- Keep runtime files free of Node/CommonJS and ESM module wrappers.

A normal close destroys the window, workspace and background actors at idle and keeps one hidden launcher. Disable and rollback dispose of it too. Recent documents are scored in small low-priority slices that can be cancelled.

The private APIs used are those of Cinnamon 6.6 and 6.8. The automated tests simulate them; how it looks and how smoothly it runs can only be checked in a Cinnamon session.
