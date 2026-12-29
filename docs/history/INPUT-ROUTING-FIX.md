# Native shortcut routing recursion fix — alpha48

`0.20.0-alpha48-input-routing1` is a corrective follow-up to alpha47. Alpha47 removed the 300 ms stable-open shortcut delay, but its immediate-close callback called the public `Overview.hide()` method from inside `ActivationController.activate()`. On Cinnamon 6.6.x, the same native Overview key event is still current while that callback runs, so `hide()` classified it as another native Overview action and called `ActivationController.activate()` again. The cycle repeated until JavaScript hit `RangeError: Maximum call stack size exceeded`.

That stack overflow explains why the failure looked broader than one shortcut: it occurred while the Overview still owned a modal input grab, so after the exception the current Overview instance could appear to have broken buttons/input until Cinnamon or the extension was reloaded.

Alpha48 separates action routing from the actual close implementation. Public `hide()` remains responsible for recognizing Cinnamon's native modal keybinding path. Once an action has already been classified by `ActivationController`, the controller calls `_hideNow()` directly. `_hideNow()` performs the existing DND guard, close animation, modal synchronization and button-press cleanup without re-reading the current Clutter event. Mouse/button closes also enter `_hideNow()` after a single public routing check.

The alpha47 responsiveness goal is preserved: stable Workspaces/Search still begins close in the same shortcut event, the 500 ms desktop double-activation window for Applications remains unchanged, and the next-idle window-hover behavior is retained.

A new integrated UI/lifecycle regression opens the Overview, lets the desktop double-activation window expire, forces the native modal-hide route and requires the physical action to be classified exactly once. The same scenario on alpha47 reproducibly throws `RangeError: Maximum call stack size exceeded`; alpha48 closes normally and releases all actors, timers and modal grabs.
