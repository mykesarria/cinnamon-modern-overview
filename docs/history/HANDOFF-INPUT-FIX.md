# Window handoff and search-input pacing - alpha24-handoff-input1

## Windowed Overview entry and exit

The empty-workspace transition remains unchanged because its native session feel was already accepted. The windowed path now uses a different handoff: once exact compositor clones exist at the desktop window geometry, the Overview root stays opaque instead of fading from 0 to 255 on top of the still-visible real windows. The backdrop and clones carry the visible transition. This removes the double-image/late-disappearance phase that is especially noticeable on high-refresh displays.

Initial window placement uses 390 ms native Clutter easing. The search entry and Janelas/Aplicativos switcher are kept transparent until that window motion completes, then reveal over 110 ms. Window overlays (caption, focus border and close affordance) are held until the complete 500 ms opening handoff finishes. The reverse path keeps the root opaque while clones return to desktop geometry over 420 ms and hides the launcher chrome early. No JavaScript frame-by-frame animation loop is used.

Rapid close/reopen cancels the timer generation, reverses the native window motion and preserves one modal owner. Disabling animations still settles synchronously.

## Search typing

Previously the first `text-changed` event queued result construction as a low-priority idle. An idle can still run in the real gap between two physical key events, and creating themed result rows/icons there can hold the Cinnamon main thread. That is why the entry could paint `g`, appear stuck briefly, and then show the remaining characters together.

Result reconciliation is now a 160 ms trailing-edge debounce. Every new character cancels and replaces the pending render, so `Clutter.Text` can paint the typing burst first and only the latest query builds rows. Existing asynchronous file discovery remains separately delayed. Enter and arrow/result navigation flush the pending query synchronously before acting, so keyboard semantics do not gain the debounce delay.

Typing during the delayed window handoff also reveals the search entry immediately; interaction is never forced to wait for the decorative chrome reveal.

## Validation

The simulated regression suite covers direct clone handoff, delayed search/switcher chrome, delayed focus-outline reveal, opaque reverse handoff, interrupted transitions, disabled animations, trailing-edge search reconciliation, immediate Enter/navigation flush, and the earlier grid, thumbnail, menu, DND and keyboard behavior. Native compositor frame pacing still requires testing in Cinnamon, particularly at 120/144/165 Hz.
