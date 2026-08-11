# Shareable coverage map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Del kartet" dialog that renders Norway shaded by how much of each fylke you have collected, and exports it as a single PNG to share.

**Architecture:** `frontend/src/norway.js` (already generated and committed) holds one SVG path string per fylke. A new `shareCard.js` holds the pure logic — the colour ramp, the title rule, and a `drawCard` that paints those paths onto a 2D canvas context via `Path2D`. A new `ShareMapDialog.js` fetches `/api/overview` when opened, draws to a canvas, and exports it with `canvas.toBlob` → `navigator.share`, falling back to a download link. `App.js` gains one menu item.

**Tech Stack:** React 19, MUI 7, CRA (react-scripts 5, jest 27), Biome. No new dependencies.

## Global Constraints

- **No new npm dependencies.** Everything here is native browser API or already installed.
- **All user-facing copy is Norwegian.** Existing examples: `Merker`, `Lukk`, `Kunne ikke hente merkene dine.`
- **Biome formatting: tabs, double quotes.** Run `npm run lint` from `frontend/` before committing. `src/norway.js` is excluded from Biome (generated) — do not reformat it.
- **`frontend/src/norway.js` is generated output.** Never hand-edit. It is rebuilt by `python3 scripts/build-norway-map.py`.
- **Fetches use same-origin relative paths.** `/api/overview`, no base URL.
- **jsdom has no canvas.** `HTMLCanvasElement.prototype.getContext` returns `null` and `Path2D` / `URL.createObjectURL` / `canvas.toBlob` do not exist. Every test touching the dialog must stub them; every code path must tolerate `getContext` returning `null`.
- **Run tests from `frontend/`:** `npm test -- --watchAll=false`. Filter by FILE, not test name: `npm test -- --watchAll=false --testPathPattern=shareCard`. Do not use `-t "substring"` to check a task — it silently skips every test whose name lacks the substring, which reads as a pass.

## File Structure

| File | Responsibility |
|---|---|
| `frontend/src/norway.js` | **Exists, generated.** `VIEWBOX` + `NORWAY` (fylke name → SVG path string). |
| `frontend/src/norway.test.js` | **New.** Guards that `NORWAY`'s keys match the counties in `golf_clubs.json`. |
| `frontend/src/shareCard.js` | **New.** `fylkeColor`, `cardTitle`, `drawCard`. No React, no MUI. |
| `frontend/src/shareCard.test.js` | **New.** Unit tests for the two pure functions. |
| `frontend/src/ShareMapDialog.js` | **New.** Dialog, fetch, canvas, export. |
| `frontend/src/ShareMapDialog.test.js` | **New.** Fetch/draw/export behaviour with a stubbed canvas. |
| `frontend/src/App.js` | **Modify.** One `MenuItem` + one dialog instance. |

Task order follows the dependency chain: the map guard first (it protects data everything else reads), then the pure functions, then the component that composes them, then the wiring.

---

### Task 1: Lock the generated map to the club list

`norway.js` is generated from a different source than `golf_clubs.json`. If those two ever disagree on a fylke name, the card silently renders that region grey forever — no error, no failing test, and nothing on screen that looks broken. This test is the entire defence.

**Files:**
- Create: `frontend/src/norway.test.js`
- Read only: `frontend/src/norway.js`, `backend/src/main/resources/golf_clubs.json`

**Interfaces:**
- Consumes: `NORWAY`, `VIEWBOX` from `./norway`
- Produces: nothing — this task is a guard

- [ ] **Step 1: Write the failing test**

Create `frontend/src/norway.test.js`:

```js
import clubs from "../../backend/src/main/resources/golf_clubs.json";
import { NORWAY, VIEWBOX } from "./norway";

// The card joins three files on the fylke name: golf_clubs.json decides which
// counties exist, the backend groups regionStats by that same value, and
// norway.js is generated from Kartverket. A mismatch renders a permanently grey
// region — no error, nothing obviously broken on screen. Hence both directions.
test("every fylke in the club list has a shape, and vice versa", () => {
	const counties = [...new Set(clubs.map((c) => c.county))].sort();
	const shapes = Object.keys(NORWAY).sort();

	expect(shapes).toEqual(counties);
});

test("every shape is a closed path inside the viewBox", () => {
	for (const [fylke, d] of Object.entries(NORWAY)) {
		expect(`${fylke}: ${d.slice(0, 1)}`).toBe(`${fylke}: M`);
		expect(`${fylke}: ${d.slice(-1)}`).toBe(`${fylke}: Z`);

		const xs = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1]));
		const ys = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[2]));
		expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
		expect(Math.max(...xs)).toBeLessThanOrEqual(VIEWBOX.width);
		expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
		expect(Math.max(...ys)).toBeLessThanOrEqual(VIEWBOX.height);
	}
});
```

Note the `${fylke}: ` prefixes — when this fails you want to know *which* fylke, and Jest's diff on a bare `"M"` vs `"L"` will not tell you.

- [ ] **Step 2: Run the test**

Run from `frontend/`: `npm test -- --watchAll=false --testPathPattern=norway`

Expected: PASS. This is a guard over already-committed data, so it should pass immediately. If it fails, the generated file and the club list have genuinely diverged — rerun `python3 scripts/build-norway-map.py` from the repo root and investigate rather than editing the test.

Importing `golf_clubs.json` from outside `src/` was verified to work under CRA's Jest before this plan was written. CRA's `ModuleScopePlugin` does block out-of-`src` imports, but only for modules in the webpack build graph, and test files are not in it.

- [ ] **Step 3: Run the whole suite, the build, and lint**

```bash
cd frontend && npm test -- --watchAll=false && npm run build && npm run lint:ci
```

Expected: all pass. The `npm run build` is here specifically because this task adds the repo's only cross-directory import — it confirms the production bundle is unaffected, which CI would otherwise be the first to discover.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/norway.test.js
git commit -m "Pin the generated fylke map to the club list

The card joins norway.js to regionStats on the fylke name. A mismatch
renders a grey region rather than an error, so nothing else would catch it."
```

---

### Task 2: The colour ramp

**Files:**
- Create: `frontend/src/shareCard.js`
- Create: `frontend/src/shareCard.test.js`

**Interfaces:**
- Consumes: nothing
- Produces: `fylkeColor(playedCount, totalCount) → string` (a CSS colour), and the constant `UNPLAYED`

- [ ] **Step 1: Write the failing test**

Create `frontend/src/shareCard.test.js`:

```js
import { fylkeColor, UNPLAYED } from "./shareCard";

const green = (c) => Number(c.match(/rgb\((\d+), (\d+), (\d+)\)/)[2]);

test("a fylke you have never played is grey, not the palest green", () => {
	expect(fylkeColor(0, 28)).toBe(UNPLAYED);
});

test("one club out of many is already green", () => {
	// The jump at the first club is the point: straight interpolation would make
	// 0/28 and 1/28 indistinguishable, and "I have been there at all" is the
	// step that matters on a scratch map.
	expect(fylkeColor(1, 28)).not.toBe(UNPLAYED);
});

test("a completed fylke is the darkest green", () => {
	expect(fylkeColor(28, 28)).toBe("rgb(46, 125, 50)");
});

test("more coverage is darker", () => {
	// Green channel descends as the colour deepens toward #2E7D32.
	expect(green(fylkeColor(1, 28))).toBeGreaterThan(green(fylkeColor(14, 28)));
	expect(green(fylkeColor(14, 28))).toBeGreaterThan(green(fylkeColor(28, 28)));
});

test("a fylke with no courses does not divide by zero", () => {
	expect(fylkeColor(0, 0)).toBe(UNPLAYED);
});

test("more played than total clamps instead of overshooting the ramp", () => {
	expect(fylkeColor(30, 28)).toBe("rgb(46, 125, 50)");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --watchAll=false --testPathPattern=shareCard`
Expected: FAIL — `Cannot find module './shareCard'`

- [ ] **Step 3: Write minimal implementation**

Create `frontend/src/shareCard.js`:

```js
// Untouched fylker sit off the ramp entirely. Interpolating from a pale green
// would make 0/28 and 1/28 the same colour to the eye, and the first club in a
// county is the most significant step the card can show.
export const UNPLAYED = "#eceff1";

const RAMP_FROM = [200, 230, 201]; // #C8E6C9
const RAMP_TO = [46, 125, 50]; // #2E7D32, the app's green

export function fylkeColor(playedCount, totalCount) {
	if (!totalCount || !playedCount) return UNPLAYED;

	const share = Math.min(playedCount / totalCount, 1);
	const [r, g, b] = RAMP_FROM.map((from, i) =>
		Math.round(from + (RAMP_TO[i] - from) * share),
	);

	return `rgb(${r}, ${g}, ${b})`;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --watchAll=false --testPathPattern=shareCard`
Expected: PASS, all six.

- [ ] **Step 5: Commit**

```bash
cd frontend && npm run lint
git add frontend/src/shareCard.js frontend/src/shareCard.test.js
git commit -m "Add the coverage colour ramp for the share card"
```

---

### Task 3: The card title rule

**Files:**
- Modify: `frontend/src/shareCard.js`
- Modify: `frontend/src/shareCard.test.js`

**Interfaces:**
- Consumes: `badgeTitle`, `computeBadges`, `fromDashboard` from `./badges`; `TIERS` shape is `{ name, color, Icon, ... }`
- Produces: `cardTitle(badges) → tier object | null`

**Design note — this changed during planning.** The spec said the card shows the rarity *title*. `badgeTitle` returns the rarest earned **badge**, whose `label` is numeric (`"25 klubber"`). Printing that next to `"47 av 182 klubber"` puts two different club counts on one card, and the smaller one looks like a stale bug. So the card shows the badge's **tier name** — `Sølv`, `Gull`, `Legendarisk` — which reads as a rank and cannot contradict the stats line.

This also restates the rarity floor in the domain's own vocabulary: `TIERS` puts rarity 1–3 in `Bronse` and rarity 4 starts `Sølv`, so "hide below rarity 4" and "hide Bronse" are exactly the same rule. Implement it as the tier check — it is the same behaviour and does not hardcode the number 4 next to a table that already encodes it.

- [ ] **Step 1: Write the failing test**

Append to `frontend/src/shareCard.test.js`:

```js
import { cardTitle } from "./shareCard";
import { computeBadges, fromDashboard } from "./badges";

const titleFor = (stats) =>
	cardTitle(computeBadges(fromDashboard(stats)));

const oslo = { Oslo: { playedCount: 0, totalCount: 3, courses: [] } };

test("a brand new collection gets no title", () => {
	// Rarest earned is "1 klubb" — bronse. A card headlining that is not one
	// anyone shares, and the whole point of the feature is that people share it.
	expect(titleFor({ totalPlayed: 1, roundCount: 0, regionStats: oslo })).toBeNull();
});

test("no badges at all gets no title", () => {
	expect(titleFor({ totalPlayed: 0, roundCount: 0, regionStats: oslo })).toBeNull();
});

test("ten clubs earns a silver title", () => {
	expect(
		titleFor({ totalPlayed: 10, roundCount: 0, regionStats: oslo }).name,
	).toBe("Sølv");
});

test("a finished collection is legendary", () => {
	expect(
		titleFor({
			totalPlayed: 182,
			roundCount: 300,
			regionStats: { Oslo: { playedCount: 3, totalCount: 3, courses: [] } },
		}).name,
	).toBe("Legendarisk");
});

test("the title carries a colour to draw with", () => {
	expect(
		titleFor({ totalPlayed: 10, roundCount: 0, regionStats: oslo }).color,
	).toMatch(/^#/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --watchAll=false --testPathPattern=shareCard`
Expected: FAIL — `cardTitle is not a function`

- [ ] **Step 3: Write minimal implementation**

Add to `frontend/src/shareCard.js`, with the import at the top of the file:

```js
import { badgeTitle } from "./badges";
```

```js
// The card shows the tier name, not the badge label. badgeTitle's labels are
// numeric ("25 klubber"), and printing that beside the real club count puts two
// different numbers on one card — the smaller one reads as a bug.
//
// Bronse is hidden because it is the first few clubs. TIERS already encodes
// where that band ends, so this checks the tier rather than repeating the
// rarity number next to the table that defines it.
export function cardTitle(badges) {
	const best = badgeTitle(badges);
	return best && best.tier.name !== "Bronse" ? best.tier : null;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test -- --watchAll=false --testPathPattern=shareCard`
Expected: PASS, all five.

- [ ] **Step 5: Commit**

```bash
cd frontend && npm run lint
git add frontend/src/shareCard.js frontend/src/shareCard.test.js
git commit -m "Show a tier name on the card, and only above bronse

badgeTitle's labels are numeric, so printing one next to the real club
count puts two different counts on the same card."
```

---

### Task 4: Draw the card, and show it in a dialog

**Files:**
- Modify: `frontend/src/shareCard.js`
- Create: `frontend/src/ShareMapDialog.js`
- Create: `frontend/src/ShareMapDialog.test.js`

**Interfaces:**
- Consumes: `fylkeColor`, `cardTitle` from `./shareCard`; `NORWAY`, `VIEWBOX` from `./norway`; `computeBadges`, `fromDashboard` from `./badges`
- Produces: `drawCard(ctx, data) → void`; default export `ShareMapDialog({ open, onClose })`

`drawCard` gets no test of its own — asserting a sequence of canvas calls only proves the code calls the API it calls. Its two real decisions (the colour and the title) are already tested as pure functions in Tasks 2 and 3. The dialog test below covers that drawing happens at all.

- [ ] **Step 1: Write the failing test**

Create `frontend/src/ShareMapDialog.test.js`:

```js
import { render, screen } from "@testing-library/react";
import ShareMapDialog from "./ShareMapDialog";

// jsdom implements no canvas at all: getContext returns null, and Path2D does
// not exist. Both are stubbed rather than pulling in the `canvas` package,
// which is a native build for no test value.
function stubCanvas() {
	const ctx = {
		calls: [],
		fillStyle: "",
		font: "",
		textAlign: "",
		fillRect: jest.fn(),
		fill: jest.fn(),
		fillText: jest.fn(function (text) {
			this.calls.push(text);
		}),
		measureText: jest.fn(() => ({ width: 100 })),
	};
	HTMLCanvasElement.prototype.getContext = jest.fn(() => ctx);
	global.Path2D = class {
		constructor(d) {
			this.d = d;
		}
	};
	return ctx;
}

const overview = (extra) => ({
	displayName: "Casper",
	totalPlayed: 47,
	totalCourses: 182,
	roundCount: 60,
	regionStats: {
		Oslo: { playedCount: 3, totalCount: 3, courses: [] },
		Agder: { playedCount: 0, totalCount: 11, courses: [] },
	},
	...extra,
});

const resolves = (body) =>
	jest.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve(body) }));

test("does not fetch until it is opened", () => {
	stubCanvas();
	global.fetch = jest.fn();

	render(<ShareMapDialog open={false} onClose={() => {}} />);

	expect(global.fetch).not.toHaveBeenCalled();
});

test("draws one shape per fylke and the stats line", async () => {
	const ctx = stubCanvas();
	global.fetch = resolves(overview());

	render(<ShareMapDialog open onClose={() => {}} />);

	await screen.findByRole("button", { name: "Del" });
	// 15 fylker in norway.js, each filled once.
	expect(ctx.fill).toHaveBeenCalledTimes(15);
	expect(ctx.calls).toContain("47 av 182 klubber");
	expect(ctx.calls).toContain("Casper");
	expect(global.fetch).toHaveBeenCalledWith("/api/overview");
});

test("counts only fully collected fylker as complete", async () => {
	const ctx = stubCanvas();
	global.fetch = resolves(overview());

	render(<ShareMapDialog open onClose={() => {}} />);

	await screen.findByRole("button", { name: "Del" });
	// Oslo is 3/3, Agder is 0/11.
	expect(ctx.calls).toContain("1 av 2 fylker fullført");
});

test("a bronze collection draws no title line", async () => {
	const ctx = stubCanvas();
	global.fetch = resolves(overview({ totalPlayed: 1, roundCount: 0 }));

	render(<ShareMapDialog open onClose={() => {}} />);

	await screen.findByRole("button", { name: "Del" });
	expect(ctx.calls).not.toContain("Bronse");
	expect(ctx.calls).not.toContain("Sølv");
});

test("shows the error copy when the fetch fails, instead of hanging on the spinner", async () => {
	stubCanvas();
	global.fetch = jest.fn(() => Promise.reject(new Error("network down")));

	render(<ShareMapDialog open onClose={() => {}} />);

	expect(
		await screen.findByText("Kunne ikke hente kartet ditt."),
	).toBeInTheDocument();
	expect(screen.queryByRole("button", { name: "Del" })).not.toBeInTheDocument();
});

test("reopening after a failure shows the spinner again, not the stale error", async () => {
	stubCanvas();
	global.fetch = jest.fn(() => Promise.reject(new Error("network down")));
	const { rerender } = render(<ShareMapDialog open onClose={() => {}} />);
	await screen.findByText("Kunne ikke hente kartet ditt.");

	global.fetch = jest.fn(() => new Promise(() => {}));
	rerender(<ShareMapDialog open={false} onClose={() => {}} />);
	rerender(<ShareMapDialog open onClose={() => {}} />);

	expect(screen.getByRole("progressbar")).toBeInTheDocument();
	expect(
		screen.queryByText("Kunne ikke hente kartet ditt."),
	).not.toBeInTheDocument();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --watchAll=false --testPathPattern=ShareMapDialog`
Expected: FAIL — `Cannot find module './ShareMapDialog'`

- [ ] **Step 3: Add `drawCard` to `shareCard.js`**

Add the imports at the top of `frontend/src/shareCard.js`:

```js
import { NORWAY, VIEWBOX } from "./norway";
```

Then append:

```js
// The right-hand third of the canvas is open sea below Finnmark — Norway leans
// hard to the west — so the text block lives there without a scrim over the map.
const TEXT_RIGHT = VIEWBOX.width - 64;
const TEXT_MAX_WIDTH = 380;
const FONT = '"Roboto", "Helvetica", "Arial", sans-serif';

// Google display names are arbitrary length and the gap next to the coastline
// is fixed, so shrink rather than let a long name run over Trøndelag.
function fitText(ctx, text, weight, size) {
	let px = size;
	ctx.font = `${weight} ${px}px ${FONT}`;
	while (px > 24 && ctx.measureText(text).width > TEXT_MAX_WIDTH) {
		px -= 2;
		ctx.font = `${weight} ${px}px ${FONT}`;
	}
}

export function drawCard(ctx, { regionStats, name, title, played, total, fylkerComplete, fylkerTotal }) {
	ctx.fillStyle = "#ffffff";
	ctx.fillRect(0, 0, VIEWBOX.width, VIEWBOX.height);

	for (const [fylke, d] of Object.entries(NORWAY)) {
		const stat = regionStats?.[fylke];
		ctx.fillStyle = fylkeColor(stat?.playedCount ?? 0, stat?.totalCount ?? 0);
		ctx.fill(new Path2D(d));
	}

	ctx.textAlign = "right";

	ctx.fillStyle = "#333333";
	fitText(ctx, name ?? "", 700, 52);
	ctx.fillText(name ?? "", TEXT_RIGHT, 880);

	if (title) {
		ctx.fillStyle = title.color;
		fitText(ctx, title.name, 700, 34);
		ctx.fillText(title.name, TEXT_RIGHT, 934);
	}

	const clubs = `${played} av ${total} klubber`;
	const fylker = `${fylkerComplete} av ${fylkerTotal} fylker fullført`;

	ctx.fillStyle = "#2E7D32";
	fitText(ctx, clubs, 700, 40);
	ctx.fillText(clubs, TEXT_RIGHT, 1040);

	ctx.fillStyle = "#888888";
	fitText(ctx, fylker, 400, 32);
	ctx.fillText(fylker, TEXT_RIGHT, 1092);
}
```

- [ ] **Step 4: Write the dialog**

Create `frontend/src/ShareMapDialog.js`:

```js
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Typography from "@mui/material/Typography";
import { useEffect, useRef, useState } from "react";
import { computeBadges, fromDashboard } from "./badges";
import { VIEWBOX } from "./norway";
import { cardTitle, drawCard } from "./shareCard";

// ponytail: fetches its own stats, like BadgesDialog. Everything on the card —
// displayName, totalCourses, regionStats — is in that one response, so the
// dialog needs no props beyond open/onClose.
function ShareMapDialog({ open, onClose }) {
	const [stats, setStats] = useState(null);
	const canvasRef = useRef(null);

	useEffect(() => {
		if (!open) return;

		setStats(null);
		let cancelled = false;
		fetch("/api/overview")
			.then((res) => (res.ok ? res.json() : Promise.reject()))
			.then((body) => {
				if (!cancelled) setStats(body);
			})
			.catch(() => {
				if (!cancelled) setStats("error");
			});

		return () => {
			cancelled = true;
		};
	}, [open]);

	useEffect(() => {
		if (!stats || stats === "error") return;

		let cancelled = false;
		// Canvas text does not wait for webfonts the way DOM text does. Drawing
		// early bakes a system fallback into the exported PNG, invisibly on any
		// machine where the font is already cached.
		Promise.resolve(document.fonts?.ready).then(() => {
			const ctx = cancelled ? null : canvasRef.current?.getContext("2d");
			if (!ctx) return;

			const counts = fromDashboard(stats);
			drawCard(ctx, {
				regionStats: stats.regionStats,
				name: stats.displayName,
				title: cardTitle(computeBadges(counts)),
				played: stats.totalPlayed,
				total: stats.totalCourses,
				fylkerComplete: counts.fylkerComplete,
				fylkerTotal: counts.fylkerTotal,
			});
		});

		return () => {
			cancelled = true;
		};
	}, [stats]);

	const failed = stats === "error";

	return (
		<Dialog
			open={open}
			onClose={onClose}
			fullWidth
			maxWidth="xs"
			slotProps={{ paper: { sx: { borderRadius: 3 } } }}
		>
			<DialogTitle sx={{ fontWeight: 700, color: "#2E7D32", pb: 0.5 }}>
				Del kartet
			</DialogTitle>

			<DialogContent sx={{ pb: 2 }}>
				{!stats ? (
					<Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
						<CircularProgress color="success" size={28} />
					</Box>
				) : failed ? (
					<Typography variant="body2" color="text.secondary">
						Kunne ikke hente kartet ditt.
					</Typography>
				) : (
					<canvas
						ref={canvasRef}
						width={VIEWBOX.width}
						height={VIEWBOX.height}
						style={{ width: "100%", display: "block" }}
					/>
				)}
			</DialogContent>

			<DialogActions sx={{ p: 2 }}>
				<Button onClick={onClose} color="inherit">
					Lukk
				</Button>
				{stats && !failed && (
					<Button variant="contained" color="success">
						Del
					</Button>
				)}
			</DialogActions>
		</Dialog>
	);
}

export default ShareMapDialog;
```

- [ ] **Step 5: Run the tests**

Run: `npm test -- --watchAll=false --testPathPattern=ShareMapDialog`

Expected: all six PASS.

- [ ] **Step 6: Run the whole suite and lint**

```bash
cd frontend && npm test -- --watchAll=false && npm run lint
```

Expected: everything passes. `npm run lint` may reformat; re-run `npm run lint:ci` to confirm clean.

- [ ] **Step 7: Commit**

```bash
git add frontend/src/shareCard.js frontend/src/ShareMapDialog.js frontend/src/ShareMapDialog.test.js
git commit -m "Draw the coverage card and show it in a dialog

Draws to canvas rather than serialising an SVG: an SVG loaded as an image
cannot reach the page's webfonts, so the exported text would silently fall
back to a system font."
```

---

### Task 5: Export the card

**Files:**
- Modify: `frontend/src/ShareMapDialog.js`
- Modify: `frontend/src/ShareMapDialog.test.js`

**Interfaces:**
- Consumes: `canvasRef` from Task 4
- Produces: nothing new for other tasks

- [ ] **Step 1: Write the failing test**

Append to `frontend/src/ShareMapDialog.test.js`:

```js
import userEvent from "@testing-library/user-event";

function stubExport() {
	const blob = new Blob(["png"], { type: "image/png" });
	HTMLCanvasElement.prototype.toBlob = jest.fn((cb) => cb(blob));
	global.URL.createObjectURL = jest.fn(() => "blob:fake");
	global.URL.revokeObjectURL = jest.fn();
	return blob;
}

const openCard = async () => {
	render(<ShareMapDialog open onClose={() => {}} />);
	return screen.findByRole("button", { name: "Del" });
};

test("shares the PNG when the browser can share files", async () => {
	stubCanvas();
	stubExport();
	global.fetch = resolves(overview());
	navigator.canShare = jest.fn(() => true);
	navigator.share = jest.fn(() => Promise.resolve());

	await userEvent.click(await openCard());

	expect(navigator.share).toHaveBeenCalled();
	expect(global.URL.createObjectURL).not.toHaveBeenCalled();
});

test("falls back to a download when sharing is unavailable", async () => {
	stubCanvas();
	stubExport();
	global.fetch = resolves(overview());
	navigator.canShare = undefined;
	navigator.share = undefined;

	await userEvent.click(await openCard());

	expect(global.URL.createObjectURL).toHaveBeenCalled();
	expect(global.URL.revokeObjectURL).toHaveBeenCalled();
});

test("cancelling the share sheet is silent, not a download", async () => {
	stubCanvas();
	stubExport();
	global.fetch = resolves(overview());
	navigator.canShare = jest.fn(() => true);
	navigator.share = jest.fn(() =>
		Promise.reject(Object.assign(new Error("cancelled"), { name: "AbortError" })),
	);

	await userEvent.click(await openCard());

	// The user said no. Downloading anyway would be the app overruling them.
	expect(global.URL.createObjectURL).not.toHaveBeenCalled();
});

test("a share that genuinely fails still gets the file to the user", async () => {
	stubCanvas();
	stubExport();
	global.fetch = resolves(overview());
	navigator.canShare = jest.fn(() => true);
	navigator.share = jest.fn(() => Promise.reject(new Error("no target")));

	await userEvent.click(await openCard());

	expect(global.URL.createObjectURL).toHaveBeenCalled();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- --watchAll=false --testPathPattern=ShareMapDialog`
Expected: FAIL — the four new tests fail because the `Del` button has no handler.

- [ ] **Step 3: Implement the export**

Add to `frontend/src/ShareMapDialog.js`, above the `return`:

```js
	async function handleShare() {
		const canvas = canvasRef.current;
		if (!canvas) return;

		const blob = await new Promise((resolve) =>
			canvas.toBlob(resolve, "image/png"),
		);
		if (!blob) return;

		const file = new File([blob], "golfjakten.png", { type: "image/png" });

		if (navigator.canShare?.({ files: [file] })) {
			try {
				await navigator.share({ files: [file] });
				return;
			} catch (err) {
				// The user closing the share sheet is not a failure, and silently
				// downloading instead would be the app overruling them.
				if (err.name === "AbortError") return;
			}
		}

		const url = URL.createObjectURL(blob);
		const link = document.createElement("a");
		link.href = url;
		link.download = "golfjakten.png";
		link.click();
		URL.revokeObjectURL(url);
	}
```

Wire it to the button:

```js
					<Button variant="contained" color="success" onClick={handleShare}>
						Del
					</Button>
```

- [ ] **Step 4: Run the tests**

Run: `npm test -- --watchAll=false --testPathPattern=ShareMapDialog`
Expected: all ten PASS.

- [ ] **Step 5: Commit**

```bash
cd frontend && npm run lint
git add frontend/src/ShareMapDialog.js frontend/src/ShareMapDialog.test.js
git commit -m "Export the card via the share sheet, falling back to download

An AbortError means the user closed the sheet. Downloading anyway would
overrule them, so that path stays silent."
```

---

### Task 6: Wire it into the avatar menu

**Files:**
- Modify: `frontend/src/App.js` — imports (~line 3), state (~line 53), menu (~line 147), dialog (~line 159)

**Interfaces:**
- Consumes: default export `ShareMapDialog` from `./ShareMapDialog`
- Produces: nothing

- [ ] **Step 1: Add the import**

In `frontend/src/App.js`, beside the existing `BadgesDialog` import:

```js
import ShareMapDialog from "./ShareMapDialog";
```

And with the other MUI icon imports:

```js
import IosShareIcon from "@mui/icons-material/IosShare";
```

- [ ] **Step 2: Add the state**

Next to `const [badgesOpen, setBadgesOpen] = useState(false);`:

```js
	const [shareOpen, setShareOpen] = useState(false);
```

- [ ] **Step 3: Add the menu item**

Directly above the `Merker` `MenuItem`:

```js
								<MenuItem
									onClick={() => {
										setShareOpen(true);
										handleMenuClose();
									}}
								>
									<IosShareIcon fontSize="small" sx={{ mr: 1 }} /> Del kartet
								</MenuItem>
```

- [ ] **Step 4: Render the dialog**

Beside the existing `<BadgesDialog ... />`:

```js
								<ShareMapDialog
									open={shareOpen}
									onClose={() => setShareOpen(false)}
								/>
```

- [ ] **Step 5: Run the whole suite and lint**

```bash
cd frontend && npm test -- --watchAll=false && npm run lint:ci
```

Expected: everything passes, including the existing `App.test.js` smoke test. `ShareMapDialog` is rendered closed, so it issues no fetch and needs no canvas — if `App.test.js` starts failing on canvas, the `open={false}` guard in the fetch effect has been broken.

- [ ] **Step 6: Commit**

```bash
git add frontend/src/App.js
git commit -m "Add Del kartet to the avatar menu"
```

---

### Task 7: Manual verification

Not optional. Every previous frontend feature here shipped at least one runtime-layout defect that a clean unit run and a clean code review both missed, because jsdom does not lay out and does not rasterise. Every interesting failure mode in this feature is invisible to Jest by construction: the canvas is stubbed in every test, so no test has ever seen a pixel.

**Files:** none — this task changes nothing unless it finds something.

- [ ] **Step 1: Start both halves**

```bash
cd backend && ./mvnw spring-boot:run     # :8080
cd frontend && npm start                 # :3000
```

- [ ] **Step 2: Log in and open the card**

Avatar → `Del kartet`.

- [ ] **Step 3: Check each of these and write down what you saw**

1. The canvas renders a recognisable Norway, not a blank box or a blob in one corner.
2. Every fylke you have played is green; untouched ones are grey. Cross-check two or three against `/oversikt`.
3. The text is in the app's font, not Times or a system sans. Compare directly against the dialog title above it.
4. The text block sits clear of the coastline — nothing overlaps Trøndelag or Finnmark.
5. Your display name is not clipped, and no line runs off the right edge.
6. `Del` opens the OS share sheet on a phone, and saves `golfjakten.png` on desktop.
7. Cancel the share sheet: no error appears, and no file downloads.
8. Open the exported PNG. Confirm the font survived the export — this is the failure this design exists to avoid, and it looks correct in the preview even when it is broken in the file.

- [ ] **Step 4: If the layout is wrong, fix coordinates and re-verify**

The constants to move are `TEXT_RIGHT`, `TEXT_MAX_WIDTH` and the y values in `drawCard`. Re-run the browser check after each change — do not reason about canvas layout from the source, measure it.

- [ ] **Step 5: Commit any fixes and open the PR**

```bash
git add -A && git commit -m "Adjust the card layout to what the browser actually renders"
git push -u origin feat/share-coverage-map
gh pr create --fill
```

---

## Self-Review

**Spec coverage.** Build script → already committed, referenced in Task 1. `norway.js` → Task 1 guards it. `fylkeColor` ramp and the zero/complete/discontinuity rules → Task 2. Rarity floor → Task 3 (restated as the Bronse band; noted as a deliberate change). `drawCard` via `Path2D` → Task 4. Self-fetching dialog, `document.fonts.ready`, error copy, reopen-after-failure → Task 4. Fixed 1080×1350, `toBlob`, share/download/AbortError → Task 5. Avatar menu item → Task 6. Manual verification list → Task 7.

**Two spec items deliberately not implemented as written**, both flagged inline above: the title is the tier name rather than the badge label (the label would put a second, smaller club count on the card), and the rarity-4 floor is expressed as "not Bronse" (identical behaviour, no duplicated threshold). The `golfjakten.no` wordmark stays out, per the decision recorded in the spec.

**Types.** `cardTitle` returns a tier object (`{ name, color, ... }`) and `drawCard` reads `title.name` / `title.color` — consistent. `fromDashboard` supplies `fylkerComplete` / `fylkerTotal`; `stats.totalPlayed` / `stats.totalCourses` come straight off the response, matching `DashboardStats.java`. `fylkeColor(playedCount, totalCount)` argument order matches `RegionStat`'s field names at both call sites.

**Verified while planning, rather than assumed:** CRA's Jest does import JSON from outside `src/` — probed with a throwaway test before writing Task 1. Task 1 Step 3 additionally runs `npm run build` to confirm the production bundle is unaffected.
