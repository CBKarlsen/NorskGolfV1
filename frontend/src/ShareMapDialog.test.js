import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NORWAY } from "./norway";
import ShareMapDialog from "./ShareMapDialog";

// jsdom implements no canvas at all: getContext returns null, and Path2D does
// not exist. Both are stubbed rather than pulling in the `canvas` package,
// which is a native build for no test value.
function stubCanvas() {
	const ctx = {
		calls: [],
		fonts: [],
		fillStyle: "",
		strokeStyle: "",
		lineWidth: 0,
		textAlign: "",
		fillRect: jest.fn(),
		fill: jest.fn(),
		stroke: jest.fn(),
		fillText: jest.fn(function (text) {
			this.calls.push(text);
		}),
		measureText: jest.fn(() => ({ width: 100 })),
	};
	// Recorded rather than stored, so a test can assert which family the card
	// asked for. jsdom cannot render, but it can see what was requested.
	let font = "";
	Object.defineProperty(ctx, "font", {
		get: () => font,
		set: (value) => {
			font = value;
			ctx.fonts.push(value);
		},
	});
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
	// One fylke per shape in norway.js, each filled once.
	expect(ctx.fill).toHaveBeenCalledTimes(Object.keys(NORWAY).length);
	expect(ctx.calls).toContain("47 av 182 klubber");
	expect(ctx.calls).toContain("Casper");
	expect(global.fetch).toHaveBeenCalledWith("/api/overview");
});

test("draws in the font the app actually loads", async () => {
	const ctx = stubCanvas();
	global.fetch = resolves(overview());

	render(<ShareMapDialog open onClose={() => {}} />);
	await screen.findByRole("button", { name: "Del" });

	// App.css imports Inter, and nothing in this project loads Roboto — MUI's
	// default stack silently resolves to Helvetica on macOS and Arial on
	// Windows, which is the bug 554ff59 fixed for the DOM. Canvas text never
	// warns about a fallback, so the exported PNG would just quietly be in the
	// wrong typeface. Measured in a browser: the Roboto stack resolved to
	// Helvetica metrics exactly, Inter's differ.
	expect(ctx.fonts.length).toBeGreaterThan(0);
	for (const font of ctx.fonts) {
		expect(font).toContain("Inter");
	}
	// Inter is imported at 300/400/600/800 — asking for 700 synthesises it.
	expect(ctx.fonts.some((f) => f.startsWith("700 "))).toBe(false);
});

test("strokes a fully collected fylke but leaves a partial one unstroked", async () => {
	const ctx = stubCanvas();
	global.fetch = resolves(overview());

	render(<ShareMapDialog open onClose={() => {}} />);

	await screen.findByRole("button", { name: "Del" });
	// Oslo is 3/3 (complete), Agder is 0/11 (not) — only Oslo should stroke.
	expect(ctx.stroke).toHaveBeenCalledTimes(1);
	expect(ctx.stroke.mock.calls[0][0].d).toBe(NORWAY.Oslo);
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

// navigator.canShare/share are not implemented by jsdom, so every test below
// assigns both before use. That makes each test self-contained regardless of
// run order, but leaves real state on the shared `navigator` object once a
// test runs — restore it after each so a later test file (or a rerun in
// isolation) never inherits a mock from here.
afterEach(() => {
	delete navigator.canShare;
	delete navigator.share;
});

// userEvent v13's click() is synchronous fireEvent underneath — it does not
// wait for handleShare's own await chain (toBlob, then navigator.share) to
// settle. `waitFor` (a real macrotask boundary) is what actually gives that
// chain room to finish before we assert on it; asserting right after click
// races it and is flaky depending on how many awaits that particular branch
// needs.

test("shares the PNG when the browser can share files", async () => {
	stubCanvas();
	stubExport();
	global.fetch = resolves(overview());
	navigator.canShare = jest.fn(() => true);
	navigator.share = jest.fn(() => Promise.resolve());

	await userEvent.click(await openCard());

	await waitFor(() => expect(navigator.share).toHaveBeenCalled());
	expect(global.URL.createObjectURL).not.toHaveBeenCalled();
});

test("falls back to a download when sharing is unavailable", async () => {
	stubCanvas();
	stubExport();
	global.fetch = resolves(overview());
	navigator.canShare = undefined;
	navigator.share = undefined;

	await userEvent.click(await openCard());

	await waitFor(() => expect(global.URL.createObjectURL).toHaveBeenCalled());
	// Revoked off the synchronous tick (Important 1 fix), so this needs its own
	// wait rather than a bare assertion right after the createObjectURL one.
	await waitFor(() => expect(global.URL.revokeObjectURL).toHaveBeenCalled());
});

test("cancelling the share sheet is silent, not a download", async () => {
	stubCanvas();
	stubExport();
	global.fetch = resolves(overview());
	navigator.canShare = jest.fn(() => true);
	navigator.share = jest.fn(() =>
		Promise.reject(
			Object.assign(new Error("cancelled"), { name: "AbortError" }),
		),
	);

	await userEvent.click(await openCard());

	await waitFor(() => expect(navigator.share).toHaveBeenCalled());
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

	await waitFor(() => expect(global.URL.createObjectURL).toHaveBeenCalled());
});

test("a failing export surfaces an error instead of doing nothing", async () => {
	stubCanvas();
	// toBlob yielding null is the one export failure that reaches userland
	// (canvas.toBlob's contract), and none of the download/share machinery
	// beneath it needs to run for this case.
	HTMLCanvasElement.prototype.toBlob = jest.fn((cb) => cb(null));
	global.fetch = resolves(overview());

	const button = await openCard();
	// handleShare's catch runs on a microtask queued during the synchronous
	// click dispatch, after userEvent.click's own act() scope has already
	// closed — act(async () => …) is what actually waits for it and flushes
	// the resulting setShareError before the assertion below.
	await act(async () => {
		await userEvent.click(button);
	});

	expect(screen.getByText("Kunne ikke dele kartet.")).toBeInTheDocument();
});
