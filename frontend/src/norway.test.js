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

		const xs = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) =>
			Number(m[1]),
		);
		const ys = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) =>
			Number(m[2]),
		);
		// Math.min(...[]) is Infinity and Math.max(...[]) is -Infinity — both
		// satisfy the bounds checks below, so a regex that stops matching (e.g.
		// the generator switching to comma-separated coordinates) would pass
		// silently instead of failing here.
		expect(xs.length).toBeGreaterThan(0);
		expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
		expect(Math.max(...xs)).toBeLessThanOrEqual(VIEWBOX.width);
		expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
		expect(Math.max(...ys)).toBeLessThanOrEqual(VIEWBOX.height);
	}
});
