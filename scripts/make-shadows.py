#!/usr/bin/env python3
"""Draw assets/shadows/*.png, the nine-part shadows used by src/theme.ts.

Each image is the shadow of the smallest box of its kind: its corners keep
their size and its middle row and column stretch. The falloff, a power of a
Gaussian, is fitted to screenshots of what St 6.6 paints for the CSS box-shadow
named in each line (mean squared error under one grey level).
REACH goes with SHADOW_REACH in src/theme.ts, REACH + half box with the
.cmo-shadow-* rules in assets/stylesheet.css. Usage: scripts/make-shadows.py
"""
import math
import pathlib
import struct
import zlib

# kind: reach beyond the box, corner radius, half of the box, offset down, sigma,
# power, alpha (the CSS alpha times the opacity of the surface casting it)
KINDS = {
    "entry": (23, 22, 25, 4, 4.16, 1.8, 0.12),                   # 0 4px 8px
    "entry-focus": (23, 22, 25, 5, 9.0, 2.0, 0.15),              # 0 5px 18px
    "switcher": (9, 17, 18, 3, 3.12, 1.5, 0.09 * 0.88),          # 0 3px 6px
    "menu": (33, 16, 34, 9, 14.4, 2.4, 0.18),                    # 0 9px 24px
    "title": (9, 9, 11, 2, 3.36, 1.4, 0.13 * 0.93),              # 0 2px 7px
    "close": (9, 16, 15, 2, 3.78, 1.6, 0.14 * 0.96),             # 0 2px 7px
}
OUT = pathlib.Path(__file__).resolve().parent.parent / "assets" / "shadows"


def coverage(x, y, half, radius):
    """Antialiased coverage of a rounded box centred on 0,0."""
    dx, dy = abs(x) - (half - radius), abs(y) - (half - radius)
    outside = math.hypot(max(dx, 0), max(dy, 0)) + min(max(dx, dy), 0) - radius
    return min(1, max(0, 0.5 - outside))


def shadow(kind, scale):
    reach, radius, half, offset, sigma, power, alpha = KINDS[kind]
    half_box = half * scale + 0.5
    middle = (reach + half) * scale
    size, sigma = 2 * middle + 1, sigma * scale
    span = math.ceil(3 * sigma)
    kernel = [math.exp(-(i * i) / (2 * sigma * sigma)) for i in range(-span, span + 1)]
    total = sum(kernel)
    kernel = [value / total for value in kernel]

    def blurred(line):
        return [sum(weight * line[at + i - span] for i, weight in enumerate(kernel)
                    if 0 <= at + i - span < size) for at in range(size)]

    corner = min(radius * scale, half_box)
    rows = [blurred([coverage(x - middle, y - middle - offset * scale, half_box, corner)
                     for x in range(size)]) for y in range(size)]
    columns = [blurred(column) for column in zip(*rows)]
    return [[round(255 * alpha * value ** power) for value in row] for row in zip(*columns)]


def png(rows):
    def chunk(name, body):
        return struct.pack(">I", len(body)) + name + body + struct.pack(">I", zlib.crc32(name + body))
    raw = b"".join(b"\0" + b"".join(bytes((0, 0, 0, value)) for value in row) for row in rows)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", len(rows[0]), len(rows), 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for name in KINDS:
        for scale in (1, 2):
            (OUT / f"{name}{'-2x' if scale == 2 else ''}.png").write_bytes(png(shadow(name, scale)))
