#!/usr/bin/env python3
"""Build frontend/src/norway.js — one SVG path per fylke, for the share card.

Source is Kartverket's open Geonorge kommuneinfo API, which serves the current
(post-2024) 15-fylke division with names that already match golf_clubs.json
exactly. Raw geometry is ~7 MB of survey-grade coastline; this projects it to
the card's viewBox, throws away everything finer than a pixel, and writes the
result as plain path strings.

Run by hand when Norway's counties change, which is roughly never:

    python3 scripts/build-norway-map.py

Needs network. Nothing at build or test time depends on it — norway.js is
checked in.
"""

import json
import re
import math
import urllib.request
from pathlib import Path

API = "https://ws.geonorge.no/kommuneinfo/v1/fylker"
ROOT = Path(__file__).resolve().parent.parent
CLUBS = ROOT / "backend/src/main/resources/golf_clubs.json"
OUT = ROOT / "frontend/src/norway.js"

# Matches the card's canvas. Padding keeps the coastline off the edge.
WIDTH, HEIGHT, PAD = 1080, 1350, 24

# Both in projected units, i.e. roughly pixels on the 1080-wide card.
# Douglas-Peucker below one pixel is invisible; rings smaller than a few
# pixels square are specks, and Norway has thousands of them.
TOLERANCE = 0.8
MIN_RING_AREA = 3.0


CACHE = Path(__file__).resolve().parent / ".norway-cache"


def fetch(url):
    """Cached on disk — the geometry is ~7 MB and the script gets rerun while
    tuning TOLERANCE. Delete scripts/.norway-cache to refetch."""
    CACHE.mkdir(exist_ok=True)
    key = CACHE / (url.replace("/", "_").replace(":", "") + ".json")
    if not key.exists():
        with urllib.request.urlopen(url, timeout=120) as r:
            key.write_bytes(r.read())
    return json.loads(key.read_text())


def rings(geometry):
    """Every ring in a Polygon or MultiPolygon, outer and inner alike.

    Holes are drawn as ordinary rings rather than subtracted. At this scale a
    fylke's interior lakes read as detail, not as holes, and SVG's even-odd
    fill would need the winding order to be trustworthy — which, across a
    dataset this size, it is not.
    """
    coords = geometry["coordinates"]
    if geometry["type"] == "Polygon":
        coords = [coords]
    return [ring for polygon in coords for ring in polygon]


class Projection:
    """Equirectangular, with longitude squeezed by cos(mean latitude).

    Not a survey projection — it only has to look like Norway on a phone.
    Without the cosine term the country comes out absurdly wide, because a
    degree of longitude at 65°N is under half a degree of latitude.
    """

    def __init__(self, points):
        lons = [p[0] for p in points]
        lats = [p[1] for p in points]
        self.lon0, self.lat0 = min(lons), max(lats)  # top-left of the extent
        self.squeeze = math.cos(math.radians((min(lats) + max(lats)) / 2))

        span_x = (max(lons) - min(lons)) * self.squeeze
        span_y = max(lats) - min(lats)
        self.scale = min((WIDTH - 2 * PAD) / span_x, (HEIGHT - 2 * PAD) / span_y)
        # Centre whatever the uniform scale did not fill.
        self.dx = (WIDTH - span_x * self.scale) / 2
        self.dy = (HEIGHT - span_y * self.scale) / 2

    def __call__(self, lon, lat):
        x = (lon - self.lon0) * self.squeeze * self.scale + self.dx
        # Screen y grows downward, latitude grows upward.
        y = (self.lat0 - lat) * self.scale + self.dy
        return x, y


def simplify(points, tolerance):
    """Douglas-Peucker. Iterative, because Norway's coastline is deep enough
    to blow a recursive implementation's stack."""
    if len(points) < 3:
        return points

    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]

    while stack:
        start, end = stack.pop()
        ax, ay = points[start]
        bx, by = points[end]
        dx, dy = bx - ax, by - ay
        span = math.hypot(dx, dy)

        worst, worst_i = 0.0, None
        for i in range(start + 1, end):
            px, py = points[i]
            if span == 0:
                d = math.hypot(px - ax, py - ay)
            else:
                # Perpendicular distance from point to the segment's line.
                d = abs(dy * px - dx * py + bx * ay - by * ax) / span
            if d > worst:
                worst, worst_i = d, i

        if worst_i is not None and worst > tolerance:
            keep[worst_i] = True
            stack.append((start, worst_i))
            stack.append((worst_i, end))

    return [p for p, k in zip(points, keep) if k]


def area(points):
    """Unsigned shoelace area, for dropping specks."""
    a = 0.0
    for i in range(len(points)):
        x0, y0 = points[i]
        x1, y1 = points[(i + 1) % len(points)]
        a += x0 * y1 - x1 * y0
    return abs(a) / 2


def main():
    fylker = fetch(API)
    print(f"{len(fylker)} fylker from Geonorge")

    counties = {c["county"] for c in json.loads(CLUBS.read_text())}
    names = {f["fylkesnavn"] for f in fylker}
    if names != counties:
        raise SystemExit(
            "fylke names do not match golf_clubs.json — a mismatch here would "
            f"ship a permanently grey region.\n  only in API:   {sorted(names - counties)}\n"
            f"  only in clubs: {sorted(counties - names)}"
        )

    geometries = {}
    for f in sorted(fylker, key=lambda f: f["fylkesnummer"]):
        name, nr = f["fylkesnavn"], f["fylkesnummer"]
        geometries[name] = rings(fetch(f"{API}/{nr}/omrade")["omrade"])
        print(f"  {nr} {name:18} {len(geometries[name])} rings")

    # One projection for the whole country, fitted to the real extent so the
    # map is not hardcoded to today's coordinates.
    project = Projection([p for rs in geometries.values() for r in rs for p in r])

    paths = {}
    for name, raw in geometries.items():
        parts = []
        for ring in raw:
            ring = [project(lon, lat) for lon, lat in ring]
            ring = simplify(ring, TOLERANCE)
            if len(ring) < 3 or area(ring) < MIN_RING_AREA:
                continue
            d = "M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in ring) + "Z"
            parts.append(d)
        if not parts:
            raise SystemExit(f"{name} simplified away to nothing")
        paths[name] = "".join(parts)

    body = ",\n".join(f'\t{json.dumps(n, ensure_ascii=False)}: "{d}"' for n, d in sorted(paths.items()))
    OUT.write_text(
        "// Generated by scripts/build-norway-map.py from Kartverket's Geonorge\n"
        "// kommuneinfo API (NLOD). Do not edit by hand — rerun the script.\n"
        "//\n"
        "// Keys are fylke names and must stay identical to the counties in\n"
        "// golf_clubs.json; norway.test.js asserts that in both directions.\n\n"
        f"export const VIEWBOX = {{ width: {WIDTH}, height: {HEIGHT} }};\n\n"
        f"export const NORWAY = {{\n{body}\n}};\n"
    )

    # The projection silently producing a blob in a corner is the failure mode
    # here, so state the extent rather than trusting it.
    drawn = [
        tuple(map(float, pair.split()))
        for d in paths.values()
        for pair in re.findall(r"-?[\d.]+ -?[\d.]+", d)
    ]
    xs, ys = [p[0] for p in drawn], [p[1] for p in drawn]
    print(
        f"\nextent x {min(xs):.0f}..{max(xs):.0f} of {WIDTH}"
        f"   y {min(ys):.0f}..{max(ys):.0f} of {HEIGHT}"
    )

    kb = OUT.stat().st_size / 1024
    print(f"{OUT.relative_to(ROOT)}  {kb:.1f} KB")
    for name, d in sorted(paths.items(), key=lambda kv: -len(kv[1]))[:3]:
        print(f"  largest: {name} {len(d) / 1024:.1f} KB")


if __name__ == "__main__":
    main()
