# Nearest unplayed course

## Problem

The map answers "where have I been". It does not answer the question the
collection game actually provokes — *where do I go next?* With 182 clubs on a
country-sized map, finding the closest one you have not collected means panning
and zooming and reading marker colours by eye. The information is all on screen
already; it is just not reachable in one tap.

## Scope

Frontend only. `MapView.js` already fetches both halves of the answer:
`/api/courses` carries `latitude`/`longitude`, and `/api/rounds` carries the
`courseId` of everything you have played. No API, entity, DTO or migration
change.

## Design

### `nearest.js` (new)

Two pure functions, no React and no Leaflet imports:

```
haversineKm(a, b) → number
nearestUnplayed(courses, rounds, pos, index) → { course, km } | null
```

`nearestUnplayed` drops every course with a matching round, sorts the rest by
distance from `pos` ascending, and returns the entry at `index % length`.
Returns `null` when nothing is left, which is the "you have played them all"
signal. `index` is taken modulo the list length by the function itself, so the
caller can increment forever without bounds-checking.

This lives in its own file rather than inside `MapView.js` because `MapView.js`
imports react-leaflet, which is ESM-only and therefore `jest.mock`-ed away in
every test that touches it (see CLAUDE.md). A test importing `MapView` to reach
the sorting logic would not run. Same split as `badges.js` / `badges.test.js`.

Courses missing coordinates are skipped rather than sorted as distance zero.
The curated club list has coordinates for every entry today, but a null pair
would otherwise silently become the permanent "nearest" club.

### `NearestButton` in `MapView.js`

A component rendered **inside** `<MapContainer>`, so it can call `useMap()` and
fly the map directly. That avoids threading a second focus prop through
`App.js`, which already owns `mapFocus` for the Overview → map jump; the two
mechanisms stay independent.

An MUI `Fab` with `MyLocationIcon`, absolutely positioned at `right: 16`,
`bottom: 72`, `zIndex: 1000`. Leaflet's own panes sit at 400–700 so the button
needs to clear them; `bottom: 72` clears the 56px `BottomNavigation`, which is
`position: fixed` and therefore overlaps the bottom of the map container.
`ZoomControl` is `topleft`, so there is no collision.

On click:

1. If no position is cached, `navigator.geolocation.getCurrentPosition` with
   `{ maximumAge: 300000, timeout: 10000 }` and store the result in state. Taps
   two and three reuse it — no second permission prompt, no second GPS wait.
2. `nearestUnplayed(courses, rounds, pos, index)`, then `map.flyTo` to that
   course and `openPopup()` on its marker via a `useRef({})` of marker refs.
3. `setIndex(i => i + 1)`, so repeated taps walk outward through the nearby
   clubs and wrap around to the closest.

`index` resets to 0 when a round is saved, since the list it indexes into just
changed.

### Distance in the popup

Once a position is known, each course popup gains a `14 km unna` line. It falls
out of the state we already hold and costs one conditional; without it the fly
lands on a marker with no indication of how far you just travelled.

## Edge cases

- **Geolocation denied, unavailable or timed out** — MUI `Snackbar`:
  *"Fant ikke posisjonen din"*. The button stays enabled; permission can be
  granted later without a reload.
- **Every course played** — `nearestUnplayed` returns `null`, same Snackbar
  component with *"Du har spilt alle banene 🎉"*.
- **Logged out** — the map is public and `rounds` is `[]`, so every course is
  unplayed and the button means "nearest course". No separate branch, no
  login prompt.

## Testing

`nearest.test.js` covers the logic that can break silently: played courses are
excluded, ordering is by true distance rather than raw coordinate delta,
`index` wraps, an empty result returns `null`, and courses without coordinates
are skipped.

The button itself is not unit-tested. jsdom has no geolocation and no layout,
so a test would assert only that a mock was called — see the badge work, where
exactly that kind of coverage still missed a rendering bug. Manual check
instead: on `/kart`, tap the button and confirm the map flies to a green
(unplayed) marker with its popup open, and that a second tap moves to a
different, further club.

## Not doing

- **A distance radius or "within 50 km" filter.** The nearest club is the
  nearest club; if it is 200 km away that is itself the useful answer.
- **Live position tracking (`watchPosition`).** A one-shot fix on tap is what
  the question needs, and a watch drains battery for a screen that is usually
  open for seconds.
- **Routing or travel time.** Straight-line distance ranks the candidates
  correctly nearly always, and anything better means an external API and a key.
- **Persisting position.** It is cached in component state for the session
  only. Storing a user's location server-side is a privacy cost with no feature
  behind it.

## Follow-on

The distance rule written here is the same one a GPS-verified check-in needs
(candidate 3 on the feature list). This ships the geometry and the permission
flow; verification later adds only the threshold and a decision about the
clubs already marked unverified.
