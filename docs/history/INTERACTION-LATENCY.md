# Interaction latency polish — alpha47

`0.20.0-alpha47-interaction-latency1` is a focused follow-up to the alpha46 RC candidate. It removes two fixed waits that were still perceptible during daily use without changing the approved Overview layout or motion profile.

## Overview shortcut close

The 500 ms sequence after opening from the desktop is preserved because it is the only interval needed to recognize the established double-activation shortcut that opens Applications. After that sequence expires (or explicit interaction cancels it), an Overview action while Workspaces/Search is stably open is no longer ambiguous: it closes immediately. The previous 300 ms `from-open` timer has been removed from the interaction path. Apps keeps its established asymmetric action (`Apps -> Workspaces`).

This means the key press begins the existing native 250/300 ms close animation in the same event instead of waiting 300 ms before any visual response.

## Window pointer focus

Window focus already painted the incoming border immediately, but pointer leave retained a fixed 90 ms grace before releasing the old overlay. That grace protected the sibling close button, but it made traversal across window gaps feel as though focus lagged behind the pointer on high-refresh displays.

Alpha47 replaces the millisecond grace with one main-loop idle. Cinnamon therefore gets a chance to deliver the matching enter event to the overlapping close button or the next window, but blank-space leave resolves at the next idle with no fixed wall-clock delay. When selection changes to another window, the old focus border is hidden immediately in that same selection change and the new border is already painted. Only secondary affordances keep short native easings: close-button fade-in is 32 ms, fade-out up to 45 ms, and the application-icon emphasis is 50 ms.

No polling, per-frame JavaScript, new actor, compositor shader, background worker or new dependency is introduced.
