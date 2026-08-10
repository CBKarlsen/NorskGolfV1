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
