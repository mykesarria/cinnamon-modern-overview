# 0.20.0-alpha.56 — search lifecycle hardening and repository cleanup

Alpha.56 is a narrow pre-RC hardening release built on alpha.55. It does not change the approved motion profile, DND behavior, layout or theme/i18n behavior.

## FileEnumerator ownership across the independent search deadline

Alpha.55 added an independent filesystem-search deadline so a backend that never returns cannot hold a pending Enter indefinitely. One lifecycle edge remained: if Gio had already returned a `FileInfo[]` and the result scorer yielded to a low-priority idle, the directory `FileEnumerator` stayed open between slices. If the global search deadline expired in that exact interval, the idle was cancelled but no Gio operation was necessarily still in flight to close the enumerator.

Alpha.56 gives that object explicit ownership:

- `SearchResults` tracks the active `FileEnumerator` while a directory is being processed;
- `_cancelFileSearch()` closes an active enumerator asynchronously before cancelling the search token;
- the independent deadline closes an enumerator parked between scoring slices before publishing partial results;
- `_closeEnumerator()` is idempotent through a `WeakSet`, so normal completion, cancellation and late callbacks cannot close the same backend twice;
- a late callback cannot clear or interfere with a newer search's active enumerator.

Closing remains asynchronous with `GLib.PRIORITY_LOW`; no synchronous filesystem close is added to Cinnamon's compositor thread.

A new regression fires the deadline while a `FileInfo` processing idle is pending, verifies that `close_async()` is called exactly once, then invokes stale work to confirm that no second close occurs.

## Search budget wording

Filesystem search uses an adaptive time budget based on query length: shorter queries use smaller budgets and the largest budget is 420 ms. Documentation therefore describes the independent deadline as **up to 420 ms**, rather than implying a fixed 420 ms delay for every query.

## Source tree organization

The repository root again contains only the five current project documents:

- `README.md`
- `CHANGELOG.md`
- `ARCHITECTURE.md`
- `TESTING.md`
- `PERFORMANCE.md`

Current secondary documentation remains under `docs/`; historical alpha reports are under `docs/history/`. Legacy alpha6 runtime notes were moved out of `assets/`, and the old screenshot in `scratch/` was preserved under `docs/history/assets/`. Python bytecode/cache files are removed, ignored by Git and explicitly excluded by the packaging script.
