# Grid bottom clipping fix

Version: 0.20.0-alpha18-grid-bottom1
Base: supplied 0.20.0-alpha18-menu-focus2
Date: 2026-09-14

## Changes

- Reserve an internal bottom margin on the final row as well as the existing first-row margin. Margins follow measured row height and UI scale; a single-row grid gets both.
- Use content-relative row coordinates for virtualization and keyboard reveal. StViewport excludes CSS padding from adjustment upper and page_size.
- Retry focused-app reveal after native upper/page-size changes. Coalesce pending work, cancel it on rebuild/destruction, and leave ordinary wheel/scrollbar scrolling independent of keyboard focus.
- Preserve app dimensions, stylesheet, grid columns, virtualized icon loading, source-menu selection, hover feedback, translations and existing window/overview logic. Changes in other generated modules only reflect equivalent TypeScript helper-variable emission.

## Validation

All 98 simulated behavior scenarios passed, including ten new Grid geometry cases. Eight of these ten cases failed against the supplied runtime. All eleven TypeScript modules pass strict checking; runtime syntax, CJS-compatible module output, six translation catalogs and failed-build preservation also pass.

The 600-app allocation benchmark is unchanged: 410 actors at first Grid opening; zero new actors on ten view round trips. Typing and coalesced-typing counters are also unchanged. These are simulated work counters, not native performance measurements.

Build environment: Node.js 22.16.0; TypeScript 5.8.3 through the existing CMO_TSC maintainer override. The original dependency policy and TypeScript 7.0.2 lock entries are unchanged. No native Cinnamon/CJS session was available; desktop visual validation is still required.

## Install and retest

Disable Modern Overview, extract either the source package (which includes generated runtime) or the runtime-only package, and run `bash install.sh` in its extracted directory. Log out and back in so Cinnamon reloads the modules, then enable Modern Overview.

Scroll fully down and check the complete final row, including hover, keyboard selection and an app menu. Test End then Home, an incomplete final row, display scaling, larger fonts and resolution changes. Existing menu behavior should remain intact.

## Relevant implementation contracts

Cinnamon 6.6.9: `src/st/st-viewport.c`, allocation of content_box and adjustment upper/page-size; `src/st/st-box-layout.c`, StViewport inheritance. Muffin 6.6: `clutter/clutter/clutter-actor.c`, preferred height including margins for fixed-height actors.
