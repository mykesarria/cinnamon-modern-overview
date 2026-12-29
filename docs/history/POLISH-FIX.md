# Switcher, motion and window-hover polish - alpha23-polish1

## Segmented view switcher

The switcher now computes its horizontal chrome (padding, border and spacing) first, then assigns both buttons the same integer lane width and recomputes the final container width from those lanes. This removes the one-pixel/fractional allocation drift that could make the Applications side look shifted. Each button now owns an explicit centered `St.Label`.

## Overview motion

Visibility timing is now 380 ms for entry and 320 ms for exit. Entry uses an ease-out cubic curve while exit keeps a balanced ease-in/out curve. Window movement during Overview layout is 300 ms, so the previews no longer finish substantially ahead of the parent transition. Foreground vertical travel is reduced to 6 px on entry and 4 px on exit to keep the slower transition subtle instead of floaty.

## Window pointer feedback

Window selection no longer waits for `PointerTracker.hasMoved()`. `enter-event` selects the preview immediately, while `motion-event` only restores pointer ownership after keyboard navigation has moved selection elsewhere. Leaving a preview uses a 90 ms grace solely to cross into its close button; moving directly into another preview selects the new one immediately. Border/close opacity transitions are reversible from their current opacity (60 ms in, up to 90 ms out), preventing stacked fades and delayed feedback.

## Validation

Three dedicated motion regressions exercise equal switcher lanes/centered labels, the longer visibility timing, and immediate window hover with the shortened leave grace. Together with the existing suites, 140 simulated scenarios pass. Native Cinnamon testing is still required for compositor frame pacing and subjective feel.
