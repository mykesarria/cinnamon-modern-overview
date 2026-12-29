# Screens, themes and languages

How Modern Overview adapts to the display, the desktop theme and the session language, and the rules a change must keep. The longer notes of the alpha that introduced this: [history/ADAPTABILITY-ALPHA17.md](history/ADAPTABILITY-ALPHA17.md).

## Screens

- Every size comes from the monitor, its panels and the interface scale. The CSS lengths and the `St.Icon` sizes already follow the scale; sizes set in code go through `Constants.px()`.
- The grid computes its columns from the width available, the theme spacing and the measured labels, and mounts only the visible rows. The first and last rows have a margin inside the scrollable content, so the highlight of an application is never cut.
- Text follows the system's text size.
- A monitor or theme change is handled once per burst. It settles a running transition, keeps the query and the focus, and waits for the end of a window drag.
- A scroll with the wheel or the scrollbar never jumps back to the focused application.

## Theme

The extension takes **colors and icons** from the desktop theme, never shapes. Broad inheritance of theme CSS broke the layout in early versions.

- `assets/stylesheet.css` owns shapes, spacing, borders and fonts, through private `.cmo-*` classes.
- `src/theme.ts` reads the window, entry, selection and accent colors from GTK 3 style contexts, with invisible Cinnamon actors as a fallback, and then a built-in palette. It ignores transparent or malformed values.
- Text must reach a contrast of 4.5:1 and outlines 3:1 against what is painted behind them, on dark and light wallpapers.
- Colors are computed when the theme changes, not on hover or focus. A theme that turns light or dark while Overview is open is followed at once, without losing the query or the focus.
- Shadows are images in nine parts (`assets/shadows`, drawn by `scripts/make-shadows.py`). Do not use CSS `box-shadow`: St blurs it on the processor again after every map and every new size ([PERFORMANCE.md](../PERFORMANCE.md)).
- Menus use Cinnamon's own popup classes. Only the inner box is painted; the outer actor stays transparent.

## Languages

English is the source language. Complete catalogs: `ar`, `de`, `es`, `fr`, `pt` and `pt_BR`. The session decides the language; a message without a translation falls back to Cinnamon's catalog and then to English. Names and descriptions of applications come from their own files.

`constants.initTranslations()` binds the domain `modern-overview@mykesarria` to the `locale/` folder of the extension or, when installed from Cinnamon Spices, to `~/.local/share/locale`. It never changes Cinnamon's own text domain.

To add or update a translation:

1. After adding or changing a `_('Message')`, run `npm run translations`. It updates `po/modern-overview@mykesarria.pot` and names the catalogs that are behind.
2. Edit the catalog, or copy the template to `po/LANGUAGE.po` and set its `Language` header. Use UTF-8 and keep placeholders such as `%s`.
3. Run `npm run validate`. `npm run test:i18n` also looks the messages up through GJS; it needs those system locales.

The build helper handles singular messages without context and rejects anything else. Extend it before the first use of `ngettext` or `pgettext`. A review of the catalogs by native speakers is welcome.

In right-to-left sessions the layout, the arrows and the swipe direction are mirrored.

## Tests

`adaptive-regressions.js`, `accessibility-scale-regressions.js`, `grid-geometry-regressions.js`, `theme-menu-regressions.js`, `shadow-regressions.js` and `locale-regressions.py`. What was seen on real screens is in [TEST-MATRIX.md](TEST-MATRIX.md).
