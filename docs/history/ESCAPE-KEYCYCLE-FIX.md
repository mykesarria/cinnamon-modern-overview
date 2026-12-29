# Escape key-cycle routing — alpha51

`0.20.0-alpha51-escape-keycycle1` fixes the remaining native Escape regression that alpha50's press-only test still missed. The root cause is in `WorkspacesView`: it inherited a legacy `key-release-event` handler that closes `Main.overview` when the preceding workspace key press was not handled. Starting Search from Windows sets that internal handled state to false on the first printable key. Alpha50 then correctly consumed the Escape **press** and restored Windows, but focus moved back to `WorkspacesView` before the physical Escape **release** arrived. That release was therefore interpreted as a second close request and the whole Overview disappeared. Search started from Apps did not hit the same release handler, which exactly matches native behavior.

Alpha51 removes that duplicate Escape-close path from `WorkspacesView`. Escape hierarchy is now owned in one place by `Overview` on key press/capture: Search -> origin, Apps -> Windows, Windows -> close. `WorkspacesView` continues to handle window-navigation key presses, but no longer performs an independent close on key release.

The keyboard harness now models a complete Clutter key cycle: stage capture, focused-actor key press, stage bubble, then a separately routed key release to the actor that owns focus after the press. The new regression fails on alpha50 and passes on alpha51 for the exact sequence Windows -> type -> Search -> Escape press -> Windows -> Escape release. A subsequent fresh Escape cycle from Windows still closes normally.

No timer, animation, search-provider, layout, DND, panel or gettext behavior changes in this fix.
