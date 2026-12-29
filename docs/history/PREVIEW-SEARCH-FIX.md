# Window preview and search focus correction - alpha22-preview-search1

## Window thumbnails

Cinnamon `WindowUtils.createWindowClone()` sizes a clone from the compositor actor while positioning it from the Meta buffer rectangle. During maximize/full-screen or monitor transitions those geometries can temporarily disagree. The Overview now normalises the primary clone to `MetaWindow.get_buffer_rect()`, clips every child to the logical frame, and enables `clip_to_allocation` on the clone container. This prevents a smaller/stale source allocation from occupying only part of a full-size thumbnail and revealing other overview actors through the remainder.

## Search keyboard model

The search entry remains the real keyboard-focus owner for the whole typing session. Search results use a virtual selected row independent of Clutter key focus. The first result is selected by default, so one Down moves to result two; Up/Down continue changing the virtual selection while text input and caret ownership remain in the entry. Enter still activates the selected result.

## Validation

The dedicated `window-search-regressions.js` suite checks a simulated 1280x720 compositor allocation against a 1936x1096 Meta buffer / 1920x1080 frame and verifies the search selection/focus contract. This does not replace visual testing on the user's compositor.
