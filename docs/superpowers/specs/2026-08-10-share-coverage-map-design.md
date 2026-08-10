# Shareable coverage map

## Problem

GolfJakten measures a collection but gives you nothing to show for it. The
badges, the fylke rankings and the club count all live behind a login, on a
screen only you ever see. Fjelltoppjakten's growth comes from people posting
their map — the artifact is the advertisement.

`/oversikt` already knows everything such an artifact needs. What is missing is
a picture: one image, generated on demand, that renders Norway shaded by how
much of each fylke you have collected. A scratch map, in the travel sense —
the country fills in as you play it.

## Scope

Frontend only, plus one build-time script. No API, entity, DTO or migration
change. `/api/overview` already returns everything the card needs:
`regionStats` as `Map<String, RegionStat>` keyed by fylke name, plus
`totalPlayed`, `totalCourses` and `displayName` (`DashboardStats.java:7-18`).

## Design

### Why fylker and not pins

The obvious share card is the Leaflet map with your played clubs pinned. It was
rejected for three reasons: it needs a live tile layer (so the exported image
carries someone else's basemap and attribution), pins at country zoom are a
scatter of dots with no sense of *proportion*, and 182 markers on a 1080px
canvas is noise.

Fylker are the right unit because they are already the unit of the game.
`splitRegions` in `Overview.js` ranks them, `badges.js` has a "Hele Norge"
badge counting them, and there are 15 — few enough to read at thumbnail size,
many enough that the picture changes as you play. Coverage per fylke is
`playedCount / totalCount`, which the backend hands over directly.

### `scripts/build-norway-map.py` (new)

Build-time only, run by hand, following `scripts/build-club-list.py`. Fetches
the fylke boundaries from Geonorge, projects them, simplifies them, rounds the
coordinates, and writes `frontend/src/norway.js`. Responses are cached under
`scripts/.norway-cache/` (gitignored) so re-tuning the tolerance does not
re-download 6.7 MB.

The projection is a plain equirectangular fit — longitude and latitude scaled
linearly into the viewBox, with longitude multiplied by `cos(mean latitude)` so
Norway is not stretched sideways. This is not a survey instrument; it needs to
look like Norway on a phone screen. No map projection library.

Coordinates are rounded to one decimal in viewBox units and the geometry is
simplified until `norway.js` lands under roughly 50 KB. Norway's coastline is
pathological — the raw geometry is megabytes — so simplification is required,
not an optimisation.

**Fylke names in the GeoJSON must be normalised to match `golf_clubs.json`
exactly.** The script asserts the two key sets are equal and fails loudly
otherwise, so a mismatch is caught at build time rather than shipping a
permanently grey fylke.

#### The geodata risk — resolved, source confirmed

The concern was Norway's 2024 county un-merger: most published datasets are the
11-fylke 2020–2023 split, which would not match the 15 names in
`golf_clubs.json`. Kartverket's Geonorge `kommuneinfo` API serves the current
division and was verified against the club list directly:

- `GET /fylker` returns exactly 15 fylker, and the name sets match
  `golf_clubs.json` **exactly in both directions** — zero normalisation, no
  alias table
- `GET /fylker/{nr}/omrade` returns the boundary as GeoJSON in EPSG:4258
  (lon/lat, WGS84-equivalent), no API key, NLOD licence
- 6.7 MB raw across the 15, simplifying to **18.7 KB** of path strings at a
  0.8 px tolerance — well inside budget

As a projection sanity check, all 182 clubs were projected and point-in-polygon
tested against their own fylke: **181 of 182 land inside**. The miss is Drammen
Golfklubb, 3 px (~3.8 km) outside the simplified Buskerud outline at the
Drammensfjord boundary — simplification slack, not a data error, and irrelevant
here because the card draws no club markers.

The stylised-tile fallback is therefore not needed.

#### Known limitation: no islands

The `omrade` endpoint returns **one ring per fylke** — the mainland boundary,
with islands excluded. Nordland comes back as a single 4,768-point ring, so
Lofoten, Vesterålen and Senja are absent, as is every coastal skerry. The
OpenAPI spec confirms there is no generalisation or detail parameter to change
this (`utkoordsys` and `filtrer` are the only options).

Accepted rather than worked around. The rendered silhouette is unmistakably
Norway, the fylke borders are what carry the meaning on a choropleth, and at
1080 px most of the missing islands are smaller than `MIN_RING_AREA` would keep
anyway. Restoring them means moving to Kartverket's full *Administrative
enheter* dataset, which is a much heavier download in SOSI/GML — worth doing
only if the missing coastline actually bothers someone looking at the card.

### `frontend/src/norway.js` (generated, checked in)

```js
export const VIEWBOX = { width: 1080, height: 1350 };
export const NORWAY = { "Akershus": "M...", "Agder": "M...", ... };
```

Checked in rather than generated at build time: it changes only when Norway
does, CRA has no custom build step, and a committed file means the test suite
and CI need no Python.

Excluded from Biome via `files.includes` in `biome.json`. Generated output
should not be formatted by hand or by tooling — the alternative is teaching the
Python generator to reproduce Biome's line-breaking, which is a worse trade
than one ignore entry.

### `frontend/src/shareCard.js` (new)

Pure drawing logic, no React and no MUI imports.

```
fylkeColor(playedCount, totalCount) → css color string
drawCard(ctx, { regionStats, played, total, fylkerComplete, fylkerTotal, title, name })
```

`fylkeColor` implements the ramp:

- `playedCount === 0` → flat grey `#eceff1`
- otherwise → interpolate a green ramp from pale to the app's `#2E7D32`,
  by `playedCount / totalCount`

The discontinuity at the first club is deliberate. Straight interpolation makes
0/28 and 1/28 visually identical, but "I have been there at all" is the
emotionally significant step on a scratch map — it is the difference between a
blank and a start. Fully complete fylker additionally get a darker stroke, so
100% is distinguishable from 90% at thumbnail size where a shade difference is
not.

`totalCount === 0` returns the grey rather than dividing by zero. Unreachable
today (the backend groups by actual courses) but the same guard `fromDashboard`
already applies.

A fylke present in `regionStats` but absent from `NORWAY` is skipped, and one
present in `NORWAY` but absent from `regionStats` draws grey. Neither should
happen — the parity test below exists to keep it that way — but the card must
render rather than throw if the club list gains a fylke before the map does.

`drawCard` fills each path via `new Path2D(d)`, then draws the text block.

### `frontend/src/ShareMapDialog.js` (new)

Cloned from `BadgesDialog.js`, including its self-fetching pattern and the
`ponytail:` comment explaining it: one extra `/api/overview` request, only when
the dialog is actually opened, instead of lifting `Overview`'s state into
`App`.

Takes `{ open, onClose }` and nothing else. Every value on the card —
`displayName`, `totalPlayed`, `totalCourses`, `regionStats` — comes from the
single `/api/overview` response, so no props are threaded through `App.js` and
no second request is made for the user's name.

On open: fetch, then `await document.fonts.ready`, then draw to a canvas ref.

The font wait is load-bearing. Canvas text rendering does not wait for webfonts
the way DOM text does — drawing before the font resolves silently bakes a
system fallback into the exported PNG. That is the same class of bug `554ff59`
("Load the fonts we ask for instead of letting the OS pick") just fixed on the
live site, and here it would be invisible in the preview on any machine where
the font happened to be cached.

#### Why canvas rather than SVG

The intuitive route is to render an `<svg>` element, serialise it with
`XMLSerializer`, load that into an `Image`, and blit it to a canvas for export.
That path drags in font embedding: an SVG loaded as an image cannot reach the
page's webfonts, so the text in the exported card would fall back to a system
font — again, the `554ff59` bug, re-introduced through the back door.

Drawing directly to the canvas avoids it entirely. `Path2D` accepts the same
path strings an SVG `<path>` would, `ctx.fillText` uses the real loaded font,
there is no serialisation step, and the on-screen preview *is* the artifact
being exported.

#### Export

Fixed 1080×1350 backing store — a story aspect ratio — displayed at
`width: 100%`. Fixed dimensions rather than `devicePixelRatio` scaling means
the exported file is byte-identical across devices and there is no
high-DPI arithmetic anywhere in the drawing code.

`canvas.toBlob()` then:

- `navigator.share({ files: [file] })` when `navigator.canShare({files})` is
  true — the mobile path, and mobile is where this gets used
- otherwise an `<a download="golfjakten.png">` on an object URL

The object URL is revoked after the click.

### `App.js` (one edit)

A `Del kartet` `MenuItem` above `Merker` in the avatar menu, with the same
`setXOpen(true); handleMenuClose();` shape, plus the `<ShareMapDialog>` beside
`<BadgesDialog>`.

### Card contents

- The map, filling most of the canvas
- `stats.displayName`
- The rarity title from `badgeTitle(computeBadges(fromDashboard(stats)))`
- `"{totalPlayed} av {totalCourses} klubber"` and `"{fylkerComplete} av
  {fylkerTotal} fylker fullført"`

`fromDashboard` is reused rather than re-deriving the counts, so the numbers on
the card and the numbers behind the badges cannot drift apart. That drift is a
bug this codebase has already shipped once — a friend's club count on `/venner`
and your own on `/oversikt` were computed by different rules until the badge
work caught it.

**The title is hidden below rarity 4.** `badgeTitle` returns your rarest earned
badge, which for a new account is `1 klubb` (rarity 1) — a card headlining
"1 klubb" is not one anyone shares, and shipping a share feature whose default
output is faintly embarrassing suppresses the exact behaviour it exists to
cause. Rarity 4 is `10 klubber`, the first badge that represents visible
effort. Below it the card shows the counts alone, which is honest and still
looks fine.

No `golfjakten.no` wordmark, by explicit decision. Noted here because it was
the original argument for building this feature ahead of the other candidates —
without it the card is a personal artifact rather than a growth loop. Adding it
later is one `fillText` call.

## Error handling

| Case | Behaviour |
|---|---|
| `/api/overview` fails | "Kunne ikke hente kartet ditt.", no canvas — mirrors `BadgesDialog` |
| `navigator.share` absent or `canShare` false | Fall back to download |
| Share rejected with `AbortError` | Do nothing, silently. The user cancelled; that is not a failure and must not surface an error |
| `toBlob` yields null | Show the download button disabled rather than throwing |

## Testing

jsdom does not implement canvas, so the tests go where the logic is rather than
where the pixels are.

- **`shareCard.test.js`** — `fylkeColor`: zero played is grey, fully complete is
  the darkest green, a partial value lands between them, and `totalCount === 0`
  does not divide by zero.
- **`norway.test.js`** — the key set of `NORWAY` equals the set of counties in
  `golf_clubs.json`, asserted in *both* directions. This is six lines that kill
  the entire join-key bug class: a renamed or misspelled fylke otherwise
  produces a permanently grey region that no other test can see.
- **No canvas rendering test.** Asserting a sequence of `ctx` calls against a
  recording fake tests that the code calls the API it calls, which is not a
  fact worth pinning.

## Manual verification

Required, not optional — the last three frontend features each shipped a
runtime-layout defect that a clean unit run, a clean per-task review and a
clean whole-branch review all missed, because jsdom does not lay out. Every
interesting failure mode here is invisible to Jest by construction:

1. The canvas renders a recognisable Norway, not a blob or an empty box
2. Text uses the app font, not a system fallback — compare against the page
3. Fylke shading matches the numbers on `/oversikt`
4. `Del` opens the OS share sheet on a phone; `Last ned` saves a PNG on desktop
5. Cancelling the share sheet produces no error UI
6. A new account (rarity < 4) shows no title line and does not leave a gap
