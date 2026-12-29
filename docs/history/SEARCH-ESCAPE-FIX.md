# Search Escape origin restoration — alpha49

> **Alpha50 note:** alpha49 restored Search to its origin but still treated Apps as a closing base surface. `alpha50-escape-routing1` supersedes that final step: Apps -> Escape now returns to Windows/Workspaces, and only Windows/Workspaces -> Escape closes the Overview. Alpha50 also routes Escape during `captured-event` so the hierarchy works in native Cinnamon, not only the stage-level harness.

`0.20.0-alpha49-search-escape1` changes Escape from a global close action into a hierarchical search action. Search is treated as a child surface of whichever base view started it.

- Workspaces -> Search -> Escape returns to Workspaces.
- Applications -> Search -> Escape returns to Applications.
- A second Escape from the restored base view closes the Overview normally.
- Escape during the 100 ms first-search readiness window cancels the queued search and never enters Search later.

The existing `_viewBeforeSearch` state is the source of truth. Escape cancels the activation sequence, queued search work and asynchronous result work, clears the entry without generating a second search cycle, restores the originating base view and focus, and explicitly restores Workspaces overlays when Search had not yet become visible.

The reverse Search -> base transition was also made symmetric with the existing base -> Search transition: the already-cleared empty search card is not remapped just to fade out. Only the originating base surface fades back in.

No timing constants, search provider ordering, App Grid behavior, window layout, panel launcher, DND or gettext catalogs changed. Alpha48 and alpha49 simulated Grid/Search and fluidity benchmark outputs are identical.
