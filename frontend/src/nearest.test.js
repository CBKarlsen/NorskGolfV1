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
	const broken = {
		id: 1,
		name: "Uten posisjon",
		latitude: null,
		longitude: null,
	};
	const real = course(2, 61.5, 5.32);

	const hit = nearestUnplayed([broken, real], [], BERGEN, 0);

	expect(hit.course.id).toBe(2);
});
