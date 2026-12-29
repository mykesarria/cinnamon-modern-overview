# Window caption layout and title surface — alpha42

`0.20.0-alpha42-window-caption1` is a focused follow-up to alpha41's larger application icon + title hierarchy. Native testing with several windows showed two UX/layout problems: the identity block below one preview could visually enter the preview row below it, and removing the old caption card also removed the useful theme-derived surface behind the window title.

Alpha42 keeps the **32 px application icon** visually free and restores the previous theme-derived raised surface **only around the title**. The outer identity container remains transparent. The title retains one-line Pango ellipsis, 12 px medium typography and centered placement; its compact 4 px × 9 px padding, 1 px theme-derived border, 9 px radius and restrained shadow reproduce the earlier visual language without placing a card behind the icon.

The overlap fix is structural rather than a larger arbitrary margin. Window slot calculation now reserves the identity block from preferred child geometry (icon + title + child spacing), even when St has not allocated the caption yet. It also reserves the existing 7 px preview-to-identity gap plus a 5 px row-clearance guard. This prevents the initial layout from using a temporary zero/partial caption height and subsequently painting the title into the next row. The title actor itself is explicitly width-bounded to its owning slot, so long titles ellipsize inside their own surface rather than escaping it.

Theme changes continue through the existing GTK/Cinnamon palette engine. A new `captionTitle` role reuses the raised surface/border calculations that previously styled the whole caption; the `caption` role remains transparent. No new gettext string, timer, polling loop, window clone, DND path, workspace rule or compositor effect is added.

Alpha41 and alpha42 produce identical simulated Grid/Search and fluidity work counters. The existing window-identity regression now additionally requires reserved vertical chrome and bounded title-surface width, while theme tests require the icon container to remain transparent and only the title surface to carry the theme-derived background/border.
