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

import { computeBadges, fromDashboard } from "./badges";
import { cardTitle } from "./shareCard";

const titleFor = (stats) => cardTitle(computeBadges(fromDashboard(stats)));

const oslo = { Oslo: { playedCount: 0, totalCount: 3, courses: [] } };

test("a brand new collection gets no title", () => {
	// Rarest earned is "1 klubb" — bronse. A card headlining that is not one
	// anyone shares, and the whole point of the feature is that people share it.
	expect(
		titleFor({ totalPlayed: 1, roundCount: 0, regionStats: oslo }),
	).toBeNull();
});

test("no badges at all gets no title", () => {
	expect(
		titleFor({ totalPlayed: 0, roundCount: 0, regionStats: oslo }),
	).toBeNull();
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
