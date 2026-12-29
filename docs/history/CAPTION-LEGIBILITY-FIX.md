# alpha27-caption-legibility1: clearer window captions

This release keeps the alpha26 window-entry/exit motion unchanged and only improves the identification strip below each window preview.

- Window application icons grow from 16 to 20 logical pixels. Cinnamon/Clutter still applies the monitor UI scale, so this remains appropriate on HiDPI displays.
- Caption text grows from 12 to 13 px, with a small matching increase in spacing and padding.
- The workspace layout already measures the caption actor dynamically, so the larger caption participates in the existing geometry instead of being painted outside the reserved area.
- No translatable strings were added or changed.
- Theme ownership is unchanged: `Theme.bind(caption, 'caption')` still derives the caption palette from the active GTK system theme, and live theme-change bindings remain intact.
