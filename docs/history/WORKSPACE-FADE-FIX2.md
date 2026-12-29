# Workspace fade staging fix (alpha29)

This revision fixes a one-frame full-opacity flash when a pointer swipe starts
from an empty workspace toward an occupied workspace.

The cause was ordering, not duration: `_swipeScrollBegin()` marked scrolling
active and `_syncSwipePosition()` then mapped adjacent workspace actors while
their normal hidden baseline opacity was still 255.  The first fractional
scroll update corrected the alpha, but the occupied destination could already
have painted one fully opaque frame.

The swipe path now primes every non-anchor workspace at opacity 0 before it can
be mapped, applies position and opacity before toggling `visible` on every
scroll update, and stages hidden settle participants at opacity 0 before
showing them.  Outside an active pointer gesture, hidden workspaces still
restore their normal 255 baseline so keyboard/programmatic workspace motion is
unchanged.
