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
