# 0.20.0-alpha.55 — DND transfer continuity and diagnostics

Alpha.54 correctly restored Cinnamon's native drag actor geometry and staged the destination clone before it could paint stale coordinates, but it still classified that destination clone as a newly-created application window. `positionWindows()` therefore applied the normal new-window grow/fade path (`scale 0 -> final`) after a successful workspace/monitor transfer. In native use this looked like the preview disappeared at drop and was then "born" again from a corner/center before settling.

Alpha.55 separates window identity from window location. `WorkspacesView` keeps a weak identity set of MetaWindow objects that already existed when the view was created or were observed later. When the same MetaWindow appears in another workspace/monitor, the replacement clone is staged transparent, laid out directly at its final Overview slot, and revealed at final scale. Only genuinely new application windows keep the grow/fade entrance animation.

Window chrome ownership is also per preview instead of per monitor layout. A transferred clone that already has stable geometry can regain hover border/caption/close feedback immediately while neighbouring previews continue their short native rearrangement animation. Moving previews still suppress their own chrome until their geometry settles, preserving alpha.54's no-early-outline contract.

The patch adds no polling, per-frame JavaScript, daemon, new runtime dependency or motion timing change. Alpha.54 and alpha.55 produce byte-identical Grid/Search, fluidity and first-search benchmark outputs in the simulated harness.

The runtime package now also contains `diagnose-extension.sh`. It creates a privacy-conscious text report with Cinnamon/Muffin/session versions, monitor geometry, relevant panel/display settings, GPU identification, installed extension metadata and recent `[CMO]` log lines. It intentionally avoids window titles, browser history and user document paths. The diagnostic script stays in the extracted runtime package and is not copied into the installed Cinnamon extension directory.
