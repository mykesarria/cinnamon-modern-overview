#!/usr/bin/env python3
"""Draw assets/spices/icon.png (needs pycairo): a search field over two windows."""
import math
import pathlib
import cairo

SIZE = 128
OUT = pathlib.Path(__file__).resolve().parent.parent / 'assets/spices/icon.png'


def rounded(cr, x, y, w, h, r):
    cr.new_sub_path()
    for cx, cy, start in ((x + w - r, y + r, -90), (x + w - r, y + h - r, 0), (x + r, y + h - r, 90), (x + r, y + r, 180)):
        cr.arc(cx, cy, r, math.radians(start), math.radians(start + 90))
    cr.close_path()


surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, SIZE, SIZE)
cr = cairo.Context(surface)
background = cairo.LinearGradient(0, 4, 0, 124)
background.add_color_stop_rgb(0, 0.20, 0.24, 0.33)
background.add_color_stop_rgb(1, 0.10, 0.12, 0.18)
rounded(cr, 4, 4, 120, 120, 28)
cr.set_source(background)
cr.fill()
# Search field
rounded(cr, 26, 20, 76, 16, 8)
cr.set_source_rgba(1, 1, 1, 0.92)
cr.fill()
cr.set_source_rgb(0.20, 0.24, 0.33)
cr.set_line_width(2.4)
cr.arc(36.5, 27, 3.6, 0, 2 * math.pi)
cr.stroke()
cr.move_to(39.4, 29.8)
cr.line_to(42.4, 32.6)
cr.stroke()
# Two window previews, the first one selected
for x, y, w, h, title, body in ((18, 48, 44, 32, (0.13, 0.62, 0.87), (1, 1, 1)), (68, 48, 42, 32, (0.55, 0.60, 0.70), (0.93, 0.94, 0.96)),
                                (43, 88, 42, 24, (0.55, 0.60, 0.70), (0.93, 0.94, 0.96))):
    rounded(cr, x, y, w, h, 5)
    cr.set_source_rgb(*body)
    cr.fill_preserve()
    cr.save()
    cr.clip()
    cr.rectangle(x, y, w, 8)
    cr.set_source_rgb(*title)
    cr.fill()
    cr.restore()
OUT.parent.mkdir(parents=True, exist_ok=True)
surface.write_to_png(str(OUT))
print(OUT)
