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
