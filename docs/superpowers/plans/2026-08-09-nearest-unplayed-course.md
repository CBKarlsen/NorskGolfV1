# Nearest Unplayed Course Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a floating button on `/kart` that flies the map to the closest golf club you have not played yet, advancing to the next-closest on each further tap.

**Architecture:** Pure ranking logic in a new `nearest.js` module (no React, no Leaflet — so Jest can import it), consumed by a `NearestButton` component rendered inside `<MapContainer>` in `MapView.js` where `useMap()` is available. No backend change: `MapView` already fetches `/api/courses` and `/api/rounds`.

**Tech Stack:** React 19, react-leaflet 5, Leaflet 1.9, MUI 7, Jest 27 (via CRA), Biome for lint/format.

## Global Constraints

- Formatting is Biome: **tabs** for indentation, **double quotes** for strings. `npm run lint` fixes; `npm run lint:ci` is what CI runs and fails instead of fixing.
- All user-facing copy is **Norwegian (bokmål)**.
- No new npm dependencies. `@mui/material`, `@mui/icons-material`, `react-leaflet` and `leaflet` are already installed.
- Never import from `react-leaflet` (directly or transitively) in a file that a test imports. It is ESM-only and CRA's Jest 27 cannot parse it — this is why the ranking logic gets its own module.
- All commands run from `frontend/`.
- Do not edit `backend/src/main/resources/static/` — it is generated output.

---

### Task 1: Ranking module (`nearest.js`)

**Files:**
- Create: `frontend/src/nearest.js`
- Test: `frontend/src/nearest.test.js`

**Interfaces:**
- Consumes: nothing — this task has no dependencies.
- Produces:
  - `haversineKm(a, b) → number` where `a` and `b` are `{ lat: number, lng: number }`. Returns great-circle distance in kilometres.
  - `nearestUnplayed(courses, rounds, pos, index) → { course, km } | null`.
    `courses` is the `/api/courses` array (objects with `id`, `name`, `latitude`, `longitude`); `rounds` is the `/api/rounds` array (objects with `courseId`); `pos` is `{ lat, lng }`; `index` is a non-negative integer, taken modulo the result count internally. Returns `null` when no unplayed course remains.

- [ ] **Step 1: Write the failing tests**

Create `frontend/src/nearest.test.js`:

```javascript
import { haversineKm, nearestUnplayed } from "./nearest";

const course = (id, latitude, longitude) => ({
	id,
	name: `Bane ${id}`,
	latitude,
	longitude,
});

const BERGEN = { lat: 60.39, lng: 5.32 };

test("haversineKm matches the real Bergen to Oslo distance", () => {
	const km = haversineKm(BERGEN, { lat: 59.91, lng: 10.75 });

	expect(km).toBeGreaterThan(295);
	expect(km).toBeLessThan(315);
});

test("ranks by true distance, not by raw coordinate delta", () => {
	// At 60 degrees north a degree of longitude is about half a degree of
	// latitude on the ground, so a naive delta sort would invert these two.
	const east = course(1, 60.39, 6.32); // 1.0 deg east  = about 55 km
	const north = course(2, 60.99, 5.32); // 0.6 deg north = about 67 km

	const hit = nearestUnplayed([north, east], [], BERGEN, 0);

	expect(hit.course.id).toBe(1);
	expect(hit.km).toBeLessThan(60);
});

test("skips courses you have already played", () => {
	const near = course(1, 60.4, 5.33);
	const far = course(2, 61.5, 5.32);

	const hit = nearestUnplayed([near, far], [{ courseId: 1 }], BERGEN, 0);

	expect(hit.course.id).toBe(2);
});

test("a repeated index walks outward and wraps back to the closest", () => {
	const courses = [
		course(1, 60.4, 5.33),
		course(2, 60.6, 5.33),
		course(3, 60.8, 5.33),
	];

	expect(nearestUnplayed(courses, [], BERGEN, 0).course.id).toBe(1);
	expect(nearestUnplayed(courses, [], BERGEN, 1).course.id).toBe(2);
	expect(nearestUnplayed(courses, [], BERGEN, 2).course.id).toBe(3);
	expect(nearestUnplayed(courses, [], BERGEN, 3).course.id).toBe(1);
});

test("returns null when every course is played", () => {
	const courses = [course(1, 60.4, 5.33)];

	expect(nearestUnplayed(courses, [{ courseId: 1 }], BERGEN, 0)).toBe(null);
});

test("ignores courses without usable coordinates", () => {
	const broken = { id: 1, name: "Uten posisjon", latitude: null, longitude: null };
	const real = course(2, 61.5, 5.32);

	const hit = nearestUnplayed([broken, real], [], BERGEN, 0);

	expect(hit.course.id).toBe(2);
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- --watchAll=false nearest.test.js`
Expected: FAIL — `Cannot find module './nearest' from 'src/nearest.test.js'`

- [ ] **Step 3: Write the implementation**

Create `frontend/src/nearest.js`:

```javascript
// Straight-line distance is enough to rank clubs by nearness. Anything better
// means a routing API and a key, and it would not change the top of the list.
const EARTH_RADIUS_KM = 6371;

const toRadians = (degrees) => (degrees * Math.PI) / 180;

export function haversineKm(a, b) {
	const dLat = toRadians(b.lat - a.lat);
	const dLng = toRadians(b.lng - a.lng);
	const lat1 = toRadians(a.lat);
	const lat2 = toRadians(b.lat);

	const h =
		Math.sin(dLat / 2) ** 2 +
		Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;

	return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

// Courses without coordinates are dropped rather than treated as distance zero,
// which would make a broken row the permanent "nearest" club.
export function nearestUnplayed(courses, rounds, pos, index = 0) {
	const played = new Set((rounds || []).map((r) => r.courseId));

	const ranked = (courses || [])
		.filter(
			(c) =>
				c &&
				!played.has(c.id) &&
				Number.isFinite(c.latitude) &&
				Number.isFinite(c.longitude),
		)
		.map((c) => ({
			course: c,
			km: haversineKm(pos, { lat: c.latitude, lng: c.longitude }),
		}))
		.sort((a, b) => a.km - b.km);

	if (ranked.length === 0) return null;

	return ranked[index % ranked.length];
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- --watchAll=false nearest.test.js`
Expected: PASS, 6 tests.

- [ ] **Step 5: Lint**

Run: `npm run lint`
Expected: no errors. If Biome reformats the new files, that is fine — include the reformatting in the commit.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/nearest.js frontend/src/nearest.test.js
git commit -m "Rank golf clubs by distance from a position"
```

---

### Task 2: The map button (`NearestButton`)

**Files:**
- Modify: `frontend/src/MapView.js`
- Test: none automated — see Step 6. jsdom has no geolocation and no layout, so a unit test here would assert only that a mock was called.

**Interfaces:**
- Consumes: `haversineKm` and `nearestUnplayed` from Task 1 (`./nearest`).
- Produces: nothing consumed by a later task. This is the last task.

- [ ] **Step 1: Add the imports**

In `frontend/src/MapView.js`, extend the React import on line 1 to include `useRef`:

```javascript
import { useEffect, useRef, useState } from "react";
```

Then add these alongside the existing MUI and local imports (Biome sorts imports, so `npm run lint` in Step 5 will place them; put them near their alphabetical neighbours):

```javascript
import MyLocationIcon from "@mui/icons-material/MyLocation";
import Fab from "@mui/material/Fab";
import Snackbar from "@mui/material/Snackbar";
import { haversineKm, nearestUnplayed } from "./nearest";
```

- [ ] **Step 2: Add the `NearestButton` component**

Insert this immediately after the existing `MapController` component (after line 45, before `function MapView`):

```javascript
// Rendered inside MapContainer so it can drive the map through useMap(), rather
// than threading a second focus prop through App.js next to the existing one.
function NearestButton({
	courses,
	rounds,
	markerRefs,
	pos,
	setPos,
	index,
	setIndex,
	onMessage,
}) {
	const map = useMap();

	const flyToNearest = (position) => {
		const hit = nearestUnplayed(courses, rounds, position, index);
		if (!hit) {
			onMessage("Du har spilt alle banene 🎉");
			return;
		}
		setIndex(index + 1);
		map.flyTo([hit.course.latitude, hit.course.longitude], 12, {
			animate: true,
			duration: 1.5,
		});
		markerRefs.current[hit.course.id]?.openPopup();
	};

	const handleClick = () => {
		// Reuse the position across taps: no second permission prompt, no second
		// wait on the GPS fix.
		if (pos) {
			flyToNearest(pos);
			return;
		}
		if (!navigator.geolocation) {
			onMessage("Fant ikke posisjonen din");
			return;
		}
		navigator.geolocation.getCurrentPosition(
			({ coords }) => {
				const next = { lat: coords.latitude, lng: coords.longitude };
				setPos(next);
				flyToNearest(next);
			},
			() => onMessage("Fant ikke posisjonen din"),
			{ maximumAge: 300000, timeout: 10000 },
		);
	};

	return (
		<Fab
			aria-label="Finn nærmeste uspilte bane"
			onClick={handleClick}
			sx={{
				position: "absolute",
				right: 16,
				bottom: 72, // clears the 56px fixed BottomNavigation in App.js
				zIndex: 1000, // Leaflet's own panes top out at 700
				bgcolor: "#2E7D32",
				color: "#fff",
				"&:hover": { bgcolor: "#1b5e20" },
			}}
		>
			<MyLocationIcon />
		</Fab>
	);
}
```

- [ ] **Step 3: Add the state and the marker refs**

Inside `MapView`, after the existing `const [closeTrigger, setCloseTrigger] = useState(0);` (line 60), add:

```javascript
	// --- Nearest-course State ---
	const [pos, setPos] = useState(null);
	const [nearestIndex, setNearestIndex] = useState(0);
	const [message, setMessage] = useState("");
	const markerRefs = useRef({});
```

In `handleSubmit`, inside the `if (res.ok)` branch, add the index reset directly after `setRounds(...)`:

```javascript
				setRounds((prev) => [...prev, newRound]);
				setNearestIndex(0); // the list the index walks just changed
				handleClose();
```

- [ ] **Step 4: Wire the button, the marker refs, the popup distance and the Snackbar**

**4a.** Inside `<MapContainer>`, directly after the `<ZoomControl position="topleft" />` line, add:

```javascript
					<NearestButton
						courses={courses}
						rounds={rounds}
						markerRefs={markerRefs}
						pos={pos}
						setPos={setPos}
						index={nearestIndex}
						setIndex={setNearestIndex}
						onMessage={setMessage}
					/>
```

**4b.** On the existing `<Marker>`, add a `ref` beside `key` so `openPopup()` can reach it:

```javascript
						<Marker
							key={course.id}
							ref={(m) => {
								markerRefs.current[course.id] = m;
							}}
							position={[course.latitude, course.longitude]}
							icon={isPlayed ? PlayedIcon : UnplayedIcon}
						>
```

**4c.** In the popup, directly after the course-name `<Typography>` and before the `{isPlayed ? (` block, add the distance line:

```javascript
									{pos && (
										<Typography
											variant="caption"
											sx={{ display: "block", color: "#757575", mb: 1 }}
										>
											{Math.round(
												haversineKm(pos, {
													lat: course.latitude,
													lng: course.longitude,
												}),
											)}{" "}
											km unna
										</Typography>
									)}
```

**4d.** Add the Snackbar as the last element inside the outer fragment, after the closing `</Dialog>`:

```javascript
			<Snackbar
				open={Boolean(message)}
				autoHideDuration={4000}
				onClose={() => setMessage("")}
				message={message}
				anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
				sx={{ bottom: 72 }}
			/>
```

- [ ] **Step 5: Run the existing suite and the linter**

Run: `npm test -- --watchAll=false`
Expected: PASS. `App.test.js` mocks `./MapView`, so nothing here should move — if `App.test.js` fails, the mock has been broken, not the feature.

Run: `npm run lint`
Expected: no errors after auto-format.

Run: `npm run lint:ci`
Expected: no errors. This is the gate CI applies.

- [ ] **Step 6: Verify by hand in a browser**

Start the backend (`cd backend && ./mvnw spring-boot:run`) and the frontend (`cd frontend && npm start`), then open `http://localhost:3000/kart`. Browsers only grant geolocation on a secure origin, and `localhost` counts as one.

Confirm, in order:

1. A green round button sits above the bottom navigation bar, bottom-right, and is not hidden behind the map or the nav bar.
2. First tap prompts for location permission. Allow it. The map flies to a **green (unplayed)** marker and its popup opens.
3. The popup shows a `NN km unna` line above the score box.
4. Second tap flies to a **different**, further club.
5. Tapping past the last club wraps back to the closest one. On a full account that is a long walk — instead check the wrap with `nearest.test.js`, which already pins it, and only confirm here that taps keep moving.
6. Reload, tap the button, and this time **deny** the permission prompt. A snackbar reads "Fant ikke posisjonen din" and the app stays usable.
7. Log out and repeat step 2 — the button still works, treating every course as unplayed.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/MapView.js
git commit -m "Add a map button that flies to the nearest unplayed club"
```

---

## Self-review notes

Spec sections and where they land: `nearest.js` and its coordinate-skip rule → Task 1; `NearestButton`, positioning, position caching, tap-to-advance, index reset → Task 2 Steps 2–4a; popup distance → Step 4c; denied/unavailable geolocation and the all-played case → the `onMessage` calls in Step 2 plus the Snackbar in Step 4d; logged-out behaviour → no code, verified in Step 6.7; testing split → Task 1 Step 1 and Task 2 Step 6.
