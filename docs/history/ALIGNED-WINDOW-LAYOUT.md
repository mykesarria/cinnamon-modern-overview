# Aligned window layout — alpha45

`0.20.0-alpha45-aligned-layout1` deliberately rolls back the adaptive/compact grid experiments from alpha43/alpha44 and returns to alpha42's square-ish, full-workarea slot topology. Native testing showed that optimizing row density or symmetry made previews either too sparse or too concentrated in the centre, and pushed wide monitors toward long horizontal rows that are harder to scan.

The layout contract is therefore simple again: `columns = ceil(sqrt(n))`, `rows = ceil(n / columns)`, slots consume 99% of the monitor workarea, and only the incomplete final row is horizontally centred. Four windows remain 2x2 even on ultrawide monitors; eight remain 3+3+2 across three vertical levels; eleven remain 4+4+3. This preserves the vertical reading rhythm and the larger, well-spread previews that worked better in alpha42.

The requested visual balancing is applied as a second pass rather than by changing grid topology. Each preview is first scaled inside its original alpha42 slot using its own overlay chrome measurements. Previews in the same visual row are then bottom-aligned to a shared baseline. Their app icons and title surfaces consequently line up horizontally even when source windows have different aspect ratios, while row/column count, slot centres, window order and overall use of the monitor remain unchanged.

The alignment pass writes only final x/y/scale targets during the existing synchronous relayout. It adds no actor, signal, timer, polling source, frame callback or animation. DND still owns the dragged actor, and the slot remains reserved while dragging. The Grid/Search and fluidity benchmark counters are byte-for-byte identical to alpha42.
