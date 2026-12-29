# alpha33 crisp UI / pixel alignment

Native testing of alpha32 showed that the segmented `Janelas | Aplicativos` control could look softer or slightly pixelated even though it inherited the correct system font. The issue was geometric rather than a font-renderer failure. With 3 px switcher spacing, 3 px side padding and 1 px borders, the switcher chrome totaled 11 px. The two equal integer lanes therefore produced a 239 px control at the common 1920 px layout, and centering it placed the entire subtree at `x + 0.5`. Clutter then composited Pango text between stage pixels.

alpha33 uses 4 px switcher spacing so the chrome total is even, reduces navigation text from 14 px to 13 px bold, and rounds the main text-bearing Overview actors (search entry, segmented switcher, app grid and search results) to integer stage x/y/width/height. This also protects narrower or unusual resolutions where percentage-derived widths were fractional. Window previews still retain their compositor scaling behavior; this change is limited to UI chrome and does not alter window animation geometry.

The adaptive regression suite now verifies integer geometry at 1366x768, 1920x1080 and 2560x1440. Theme, translations, X11/Wayland guards, DND and motion timings are unchanged.
