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
	jest.fn(() =>
		Promise.resolve({ ok: true, json: () => Promise.resolve(body) }),
	);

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
