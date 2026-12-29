# Alpha34 — adaptive search + medium-weight typography

Native Cinnamon testing of alpha33 exposed two UI issues that simulated geometry tests did not capture: compact labels rendered with `bold` looked too heavy/rough at the Overview's small text sizes, and the Search surface kept the full available workspace height even when only one result existed.

## Typography

Primary compact labels now use Pango/CSS weight **500 (Medium)** rather than `bold`/700. `Janelas | Aplicativos`, search-result titles, window captions and popup subtitles keep a clear hierarchy without forcing the heavy face. Search-result titles are 13 px; descriptions remain 12 px normal. The Overview continues to inherit the Cinnamon/system font.

## Adaptive Search surface

Search now receives both the available width and maximum available height. Its card height is recomputed from the current number of visible sections and result rows and is capped by the workspace area. One Web/app result therefore produces a compact floating card; more application/file/calculator results expand the card until the ScrollView reaches the available-height cap. Async file results trigger the same height reconciliation.

This is deliberately an immediate geometry update rather than a new height animation: no polling, per-frame JavaScript, blur or background worker was added.

## Validation

The adaptive suite now includes a regression proving that a single Web result remains compact, that additional results grow the card, and that dense results never exceed the available workspace. The complete simulated interaction suite covers **157 scenarios**. Native visual confirmation remains required.
