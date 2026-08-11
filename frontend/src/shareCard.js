import { badgeTitle } from "./badges";
import { NORWAY, VIEWBOX } from "./norway";

// Untouched fylker sit off the ramp entirely. Interpolating from a pale green
// would make 0/28 and 1/28 the same colour to the eye, and the first club in a
// county is the most significant step the card can show.
export const UNPLAYED = "#eceff1";

const RAMP_FROM = [200, 230, 201]; // #C8E6C9
const RAMP_TO = [46, 125, 50]; // #2E7D32, the app's green

// A fully collected fylke's fill already sits at RAMP_TO, so the stroke has
// to go darker still to read as a border rather than disappear into the fill.
const COMPLETE_STROKE = "#1B5E20";

export function fylkeColor(playedCount, totalCount) {
	if (!totalCount || !playedCount) return UNPLAYED;

	const share = Math.min(playedCount / totalCount, 1);
	const [r, g, b] = RAMP_FROM.map((from, i) =>
		Math.round(from + (RAMP_TO[i] - from) * share),
	);

	return `rgb(${r}, ${g}, ${b})`;
}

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

export function drawCard(
	ctx,
	{ regionStats, name, title, played, total, fylkerComplete, fylkerTotal },
) {
	ctx.fillStyle = "#ffffff";
	ctx.fillRect(0, 0, VIEWBOX.width, VIEWBOX.height);

	for (const [fylke, d] of Object.entries(NORWAY)) {
		const stat = regionStats?.[fylke];
		const played = stat?.playedCount ?? 0;
		const total = stat?.totalCount ?? 0;
		const path = new Path2D(d);

		ctx.fillStyle = fylkeColor(played, total);
		ctx.fill(path);

		// A shade difference between 90% and 100% is not reliably visible at
		// thumbnail size, so a fully collected fylke also gets a darker outline.
		if (total > 0 && played === total) {
			ctx.strokeStyle = COMPLETE_STROKE;
			ctx.lineWidth = 3;
			ctx.stroke(path);
		}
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
