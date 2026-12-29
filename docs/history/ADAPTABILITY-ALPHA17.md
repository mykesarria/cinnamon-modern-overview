# Protected visuals, adaptive layout and language — alpha17-menu-contrast1

This revision keeps responsive geometry and gettext while narrowing theme integration to **colors and icons**. The alpha14 user report confirmed i18n but identified visual regressions from broad native CSS inheritance.

## Grid scroll boundaries - grid-bottom1

The first and last row actors carry symmetric margins sized for the 1.025 highlight scale plus two logical pixels of rounding allowance. These margins are inside the scrollable content, unlike the grid's CSS padding, which is outside StViewport's content clip. A one-row grid receives both margins on the same actor. The last row's margin contributes to the native scroll extent without changing inter-row spacing or creating spacer actors.

Virtualization and keyboard reveal use the same content-relative origin as the native adjustment. A change to page_size or upper coalesces a new focused-app reveal after allocation; a value-only mouse/scrollbar scroll never forces the view back to focus. Measurements and display scale refresh the two margins, and rebuilding cancels pending focus work. The new geometry suite models this native allocation contract but does not replace desktop visual verification.

## Appearance ownership

The background keeps the approved alpha16 gradient and opacity. Its color is derived from the GTK window palette: a frosted light surface for light themes and a deep shade for dark themes. No native menu class is attached to that layer.

`assets/stylesheet.css` owns search shape, padding, radii, border widths, typography, rows and window overlays. Visible widgets use private `.cmo-*` selectors. The search entry has 24px rounding and 22px horizontal padding; the search card uses 18px rounding. UI scale is applied once to pixel dimensions and native icon requests. Content remains panel/monitor-aware and constrained to the available screen; the Grid mounts viewport rows and scrolls the full catalog.

`theme.ts` resolves window, entry, selection and accent colors through GTK 3 style contexts, with invisible Cinnamon probes as a fallback. It does not copy theme alpha, images, border widths, padding or typography. The adapter ignores transparent/malformed values and has a usable fallback palette. Search, switcher, result cards and captions follow the GTK base light/dark colors. Selected text has a contrast check instead of assuming that every accent needs white text. Icon names/textures still resolve through the system icon theme.

The palette refreshes once per batch of GTK/Cinnamon theme changes. Actor bindings disappear on destruction; disable cancels refreshes, disconnects the signals and destroys both probe actors. Changing colors does not replace result rows, clear the query or move focus. Context menus use Cinnamon's native popup implementation with `St.Side.TOP`, which centers on the selected application and clamps to its monitor. The nested windows list remains Cinnamon's inline submenu, without top-level menu APIs applied to it.

The popup's outer positioning actor is transparent and explicitly suppresses native border images, gradients and shadows. Only its inner content box paints the rounded menu surface. The native separator row is transparent; its Cairo drawing area receives a single palette-colored 1px line. Native size limits remain intact through theme refreshes. App names, result titles, descriptions and menu labels receive direct foreground styles, so a theme's label color cannot override the selected button's contrast. Grid and search text colors are checked against the composite backdrop/card surfaces, including dark and light wallpaper samples. Every color string is cached at palette refresh; hover and focus perform no color calculations.

Window DND retains the existing 82% drag opacity. The native subsystem owns the held actor and snap-back animation. Only at `drag-end` does the extension return a surviving preview to opacity 255, so cancelled/rejected drops cannot leave it translucent. No real application window opacity is changed.

## Module compatibility

Public module functions use explicit `var` assignments in TypeScript. `scripts/check-module-exports.py` checks these against their Module contracts and generated output before publication; it does not rewrite JavaScript. `npm run test:modules` optionally evaluates all eleven modules and `extension.init` using CJS (or GJS) with stubbed shell APIs and actual gettext. It requires a pt_BR UTF-8 locale. See MIGRATION.md for the distinction between the user's effective workaround and the unproven root cause of the loading error.

## Gettext and contributing translations

All 37 interface/metadata messages use English gettext IDs. Included complete catalogs are `pt_BR`, `pt`, `es`, `fr`, `de` and `ar`. The session's locale selects the language automatically; shared Cinnamon translations and then English are the fallback for an untranslated message. App names/descriptions remain localized by their desktop entries. Changing the system session language takes effect after logging in again.

`constants.ts` binds domain `modern-overview@lhosty` to the installed extension's `locale/` directory. It never changes Cinnamon's global textdomain. The installer also copies this domain's MO files into the per-user locale directory so Cinnamon can translate extension metadata. Uninstall removes only this extension and its own catalogs.

1. Run `npm run translations` after adding or changing literal `_('Message')` calls. This regenerates `po/modern-overview@lhosty.pot` and reports stale catalogs.
2. Update existing catalogs, or copy the template to `po/LANGUAGE.po` and set its `Language` header. Use UTF-8 and preserve `%s`/`%d` format placeholders. Ordinary PO editors and GNU `msgmerge`/`msgfmt` can be used.
3. Run `npm run validate`. The build checks keys/placeholders, writes standard GNU MO files and verifies their lookup using Python's gettext reader. It needs only Python's standard library; translators do not need a new npm dependency.

The small build helper currently supports the singular, context-free messages used here. It explicitly rejects plural/context entries instead of silently compiling them incorrectly. Add compiler/extractor support alongside the first future use of `ngettext`/`pgettext`. Marking a translation fuzzy or leaving it empty intentionally uses fallback text. Current bundled catalogs are complete; linguistic review by native speakers is welcome.

After building, `npm run test:i18n` optionally checks the packaged files through real GJS gettext with six non-C locales. It requires GJS and those system locales, but no Cinnamon graphical session. The normal build/validation does not require GJS. Arabic also has simulated visual-direction keyboard coverage; actual shaping, bidirectional labels and input composition need a Cinnamon session check.

## Validation and remaining native checks

On 2026-09-14, 82 simulated scenarios passed: 16 UI/lifecycle, 4 DND, 3 caret, 6 keyboard, 13 workflow, 14 performance, 13 adaptive/theme/module-recovery and 13 GTK/menu contract cases. Nine display sizes at scales 1 and 2 remain covered, including notebook, portrait and ultrawide stress cases. Menu tests cover transformed positions, offset monitors, edge clamping, nested-window keyboard focus, one painted surface, native separators and cleanup. Theme tests exercise mounted Grid labels and app/file/calculator/web results across selection and live palette changes. The tested light, dark and blue/yellow-accent combinations meet 4.5:1 text contrast against their computed surfaces.

Earlier checks confirmed all six catalogs through native GJS gettext lookup and all eleven modules through GJS evaluation/public export/init with stubbed shell APIs. These checks do not paint Cinnamon CSS, rasterize text, exercise a real pointer grab or measure native FPS/latency.

On the Cinnamon 6.6.9 test session, disable the old extension, install the complete alpha17 runtime, log out/in and re-enable it. This avoids mixed cached modules after an in-place update. Verify the following:

| Session check | Expected behavior |
| --- | --- |
| Light, dark and custom Desktop themes | Same background transparency, search shape and window outlines; readable colors and visible accent/selection |
| Hold/release a window in place; rejected drop; Esc; accepted workspace move | Transparency only during the drag; surviving previews opaque afterwards |
| Switch theme while typing or changing views | Query and focus survive; no misplaced or reshaped components |
| Notebook, portrait, ultrawide, UI scale 1×/2× | Bounds fit; icons scale once; complete catalog remains reachable |
| Add/remove a monitor during animation or DND | No stale callbacks; held actor geometry remains owned by DND |
| Portuguese, English and Arabic session | Correct language/fallback, unchanged search actions and usable bidirectional text |
| Disable/re-enable repeatedly | No new JS/Pango/CSS errors, stuck grabs or stale theme callbacks |
| Right-click Grid app, including an app with several open windows | Menu stays anchored; only one background and a thin separator appear; nested list and keyboard highlighting work |
| Select app/file/calculator/web results, then switch light/dark/blue/yellow accents | Labels and descriptions remain readable in normal, hover and selected states; query and selection stay intact |

The alpha16 screenshot and logs confirm a running menu on Cinnamon 6.6.9, with visual defects corrected in this revision. Native visual validation of alpha17 is pending. Record theme, session type, resolution, scale and Cinnamon/Muffin version with any failed case. Historical reports remain in TESTING.md and MIGRATION.md.
