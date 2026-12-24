import { describe, expect, it, vi } from "vitest";
import { parseScorm12SuspendData } from "../src/scorm/scorm12-suspend-data";
import { type Attempt, attempts, readAttempt, recordAttempt } from "./fixtures/scorm12-attempts";
import recorded from "./fixtures/scorm12-attempts-017831a9.json";
import { launch, uuid, written } from "./fixtures/scorm12-course";

type Recorded = {
	calls: string[][];
	values: Record<string, string>;
	opened: ReturnType<typeof readAttempt>;
};
const cases = Object.entries(attempts).map(
	([name, attempt]) =>
		[name, attempt, (recorded as unknown as Record<string, Recorded>)[name]] as const,
);
const matchingRows: Record<string, number> = {
	"written answers and a second try": 1,
	"a scored group and counted rules": 1,
	"a long course with choice questions": 17,
};
const progress = (raw: string) => {
	const saved = parseScorm12SuspendData(raw);
	if (!saved) throw new Error("Unreadable progress");
	const { blockState = {}, ...custom } = JSON.parse(saved.custom ?? "{}");
	return {
		pages: saved.visitedPages,
		results: saved.interactions.map(({ id }) => id),
		answers: Object.keys(blockState),
		custom,
	};
};

function takeRecordingSaves({ pages, config, take }: Attempt, accept: (count: number) => boolean) {
	const stored: string[] = [];
	let count = 0;
	const values = new Proxy<Record<string, string>>(
		{},
		{
			set(target, key: string, value: string) {
				if (key === "cmi.suspend_data") {
					count += 1;
					if (!accept(count)) return true;
					stored.push(value);
				}
				target[key] = value;
				return true;
			},
		},
	);
	take(launch(pages, config, values), pages);
	return stored;
}

describe.each(cases)("%s, saved by 017831a9", (name, attempt, before) => {
	it("opens with every page, answer, result and bookmark", () => {
		expect(readAttempt(attempt, { ...before.values })).toEqual(before.opened);
	});

	it("opens for review when the LMS refuses every write", () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const values = Object.freeze({ ...before.values });
		expect(readAttempt(attempt, values)).toEqual(before.opened);
		const page = launch(attempt.pages, attempt.config, values).open(attempt.pages[0]);
		expect(page.ready).toHaveBeenCalledOnce();
	});

	it("keeps all of it when the learner carries on", () => {
		const values = { ...before.values };
		const page = launch(attempt.pages, attempt.config, values).open(attempt.pages[0]);
		page.submitText(uuid("added"), "One more answer");
		page.leave();
		const after = readAttempt(attempt, values);
		expect(after.visitedPages).toEqual(expect.arrayContaining(before.opened.visitedPages));
		expect(after.interactions.slice(0, -1)).toEqual(before.opened.interactions);
		expect(after.answers).toEqual(before.opened.answers);
		expect(after.progress).toMatchObject(before.opened.progress);
	});

	it("still sends the LMS the same results, with matching answers typed as performance", () => {
		const { calls, values } = recordAttempt(attempt);
		const typeOfMatchingRow = `cmi.interactions.${matchingRows[name]}.type`;
		expect(calls).toEqual(
			before.calls.map((call) =>
				call[0] === typeOfMatchingRow ? [typeOfMatchingRow, "performance"] : call,
			),
		);
		const { interactions, ...opened } = readAttempt(attempt, values);
		const { interactions: earlier, ...expected } = before.opened;
		expect(opened).toEqual(expected);
		expect(interactions.map((row) => ({ ...row, response: "" }))).toEqual(
			earlier.map((row) => ({ ...row, response: "" })),
		);
	});

	it.each([
		["every save", () => true],
		["every other save", (count: number) => count % 2 === 0],
	])("never stores less than before when the LMS keeps %s", (_, accept) => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const saves = takeRecordingSaves(attempt, accept).map(progress);
		expect(saves.length).toBeGreaterThan(1);
		for (const [index, next] of saves.slice(1).entries()) {
			const earlier = saves[index];
			expect(next.pages).toEqual(expect.arrayContaining(earlier.pages));
			expect(next.results).toEqual(expect.arrayContaining(earlier.results));
			expect(next.answers).toEqual(expect.arrayContaining(earlier.answers));
			expect(next.custom).toMatchObject(earlier.custom);
		}
	});
});
