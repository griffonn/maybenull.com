"""Outlines of the wordmark's letters, for the empire-mode renders.

Writes scripts/set/glyphs.json: JetBrains Mono ExtraBold contours for the letters of
"maybe?null", as lists of [op, x, y, ...] in font units (y up). The dot of the
"?" is left out, because in the set it is a ball.

    pip install fonttools brotli
    python scripts/set/make_glyphs.py <JetBrains Mono variable .woff2> scripts/set/glyphs.json
"""
import json
import sys

from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

src, out = sys.argv[1:3]
font = instantiateVariableFont(TTFont(src), {"wght": 800})
glyphs, cmap = font.getGlyphSet(), font.getBestCmap()


def contours(ch):
    pen = DecomposingRecordingPen(glyphs)
    glyphs[cmap[ord(ch)]].draw(pen)
    result, cur, at = [], [], None
    for op, args in pen.value:
        if op == "moveTo":
            cur, at = [["M", *args[0]]], args[0]
        elif op == "lineTo":
            cur.append(["L", *args[0]])
            at = args[0]
        elif op == "qCurveTo":
            pts = list(args)
            for i, c in enumerate(pts[:-1]):
                last = i == len(pts) - 2
                n = pts[-1] if last else ((c[0] + pts[i + 1][0]) / 2, (c[1] + pts[i + 1][1]) / 2)
                cur.append(["Q", *c, *n])
                at = n
        elif op == "curveTo":
            cur.append(["C", *args[0], *args[1], *args[2]])
        elif op in ("closePath", "endPath"):
            result.append(cur)
    return result


def box(c):
    xs = [v for s in c for v in s[1::2]]
    ys = [v for s in c for v in s[2::2]]
    return min(xs), min(ys), max(xs), max(ys)


data = {"advance": font["hmtx"][cmap[ord("m")]][0], "xHeight": font["OS/2"].sxHeight, "glyphs": {}}
for ch in "maybenul?":
    cs = contours(ch)
    if ch == "?":
        cs.sort(key=lambda c: box(c)[1])
        data["dot"] = box(cs.pop(0))
    data["glyphs"][ch] = cs
json.dump(data, open(out, "w"), separators=(",", ":"))
print({k: [box(c) for c in v] for k, v in data["glyphs"].items()}, data["dot"], data["advance"], data["xHeight"])
