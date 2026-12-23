import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { VariableStore } from "../../shared-blocks/src/logic/variable-store";
import { parseScorm12SuspendData } from "../src/scorm/scorm12-suspend-data";
import { fullStore, noise } from "./fixtures/full-save";
import {
	choiceFacts,
	fillIn,
	launch,
	match,
	numbered,
	oneTry,
	pageIds,
	prose,
	type Question,
	question,
	requiredChoice,
	requiring,
	uuid,
	written,
} from "./fixtures/scorm12-course";

it("starts a page and reports its answers when the visit can't be recorded", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const ids = pageIds(3);
	const { open, values } = launch(
		ids,
		{ blockStatePolicy: { check: "lms" } },
		{ "cmi.suspend_data": fullStore([ids[0]], uuid("open"), 4096) },
	);
	const before = values["cmi.suspend_data"];
	const page = open(ids[1]);

	expect(page.ready).toHaveBeenCalledOnce();
	expect(warn).toHaveBeenCalledWith(
		expect.objectContaining({ message: expect.stringContaining("ESCORM12STORAGE") }),
	);
	expect(values["cmi.core.lesson_location"]).toContain(encodeURIComponent(ids[1]));
	expect(values["cmi.suspend_data"]).toBe(before);
	page.save(uuid("open"), written("short"));
	page.respond({ blockId: uuid("late"), responseText: "Late", assessmentType: "textResponse" });
	expect(rows(values)).toEqual([uuid("late")]);
	expect(values["cmi.interactions.0.student_response"]).toBe("Late");
});

const rows = (values: Record<string, string>) =>
	parseScorm12SuspendData(values["cmi.suspend_data"])?.interactions.map(({ id }) => id);

it.each([
	["without choice questions", {}],
	["with a choice question", choiceFacts([uuid("pick")])],
])(
	"records every later page and completes after written answers fill the storage %s",
	(_, config) => {
		const ids = pageIds(12);
		const { open, values } = launch(ids, config);
		open(ids[0]).leave();
		const page = open(ids[1]);
		const answer = page.type(uuid("open"));
		expect(answer.length).toBeGreaterThan(2000);
		page.type(uuid("second"));
		page.leave();
		expect(values["cmi.suspend_data"]).toMatch(/^\["praxity-evidence-1"/);

		for (const id of ids.slice(2).reverse()) {
			const later = open(id);
			expect(later.ready).toHaveBeenCalledOnce();
			later.leave();
		}

		expect(values["cmi.core.lesson_status"]).toBe("completed");
		expect(open(ids[1]).provider.get(uuid("open"))).toEqual(written(answer));
	},
);

it.each([
	["60 pages, 3 fill-in questions and 441 characters", 60, numbered(3, fillIn), 441],
	["10 pages, 8 two-pair matches and 800 characters", 10, numbered(8, (id) => match(id, 2)), 800],
	["10 pages, 8 four-pair matches and 74 characters", 10, numbered(8, (id) => match(id, 4)), 74],
])("completes a course with %s written first", (_, count, questions, length) => {
	const ids = pageIds(count);
	const { open, values } = launch(ids, requiring(questions));
	const first = open(ids[0]);
	expect(first.save(uuid("open"), written(prose.slice(0, length)))).toBe(true);
	expect(first.submitText(uuid("open"), prose.slice(0, length))).toBe(true);
	for (const [index, id] of ids.entries()) {
		const page = open(id);
		if (questions[index]) page.submit(questions[index]);
		page.leave();
	}

	expect(rows(values)).toEqual([uuid("open"), ...questions.map(({ block }) => block.id)]);
	expect(parseScorm12SuspendData(values["cmi.suspend_data"])?.visitedPages).toEqual(ids);
	expect(values["cmi.core.lesson_status"]).toBe("completed");
	expect(open(ids[0]).provider.get(uuid("open"))).toEqual(written(prose.slice(0, length), true));
});

it.each([
	[10, 5],
	[60, 8],
])(
	"saves every choice and visit after an answer fills a course of %i pages and %i required choices",
	(count, required) => {
		const ids = pageIds(count);
		const questions = numbered(required, requiredChoice);
		const facts = choiceFacts(questions.map(({ block }) => block.id));
		const { open, values } = launch(ids, requiring(questions, facts));
		const first = open(ids[0]);
		const answer = first.type(uuid("open"));
		expect(answer.length).toBeGreaterThan(2000);
		expect(first.submitText(uuid("open"), answer)).toBe(true);
		for (const [index, id] of ids.entries()) {
			const page = open(id);
			if (questions[index]) {
				page.submit(questions[index]);
				expect(page.provider.get(questions[index].block.id)).toMatchObject({ completed: true });
			}
			page.leave();
		}

		expect(values["cmi.suspend_data"]).toMatch(/^\["praxity-evidence-1"/);
		expect(rows(values)).toHaveLength(required + 1);
		expect(values["cmi.core.lesson_status"]).toBe("completed");
	},
);

it("records pages visited in an order that makes a compressed save longer", () => {
	const ids = pageIds(60);
	const { open, values } = launch(ids, choiceFacts([uuid("pick")]));
	open(ids[0]).type(uuid("reflection"), (answer) => ({
		version: 1,
		kind: "self-check",
		draft: { answer: answer.slice(2), ticked: [], shown: false },
	}));
	for (const id of [...ids].reverse()) open(id).leave();
	expect(values["cmi.core.lesson_status"]).toBe("completed");
});

it("releases a question's room once it has any result, even a wrong one", () => {
	const ids = pageIds(10);
	const [asked] = numbered(1, (id) => match(id, 4));
	const { open } = launch(ids, requiring([asked]));
	const page = open(ids[0]);
	const before = page.type(uuid("open"), written, noise);
	page.respond({
		blockId: asked.block.id,
		responseText: "{}",
		assessmentType: "matching",
		correct: false,
		score: 0,
		...oneTry,
	});
	expect(page.type(uuid("open"), written, noise).length).toBeGreaterThanOrEqual(before.length);
});

it("records any answered question even when that leaves too little room for later pages", () => {
	const ids = pageIds(12);
	const [asked] = numbered(1, (id) => match(id, 4));
	const { open, values } = launch(
		ids,
		{},
		{
			"cmi.suspend_data": fullStore([ids[0]], uuid("open"), 3950),
		},
	);
	open(ids[0]).submit(asked);
	expect(rows(values)).toEqual([asked.block.id]);
});

it("keeps room for the pages alone when the required questions can't all fit", () => {
	const ids = pageIds(10);
	const { open, values } = launch(ids, requiring(numbered(12, (id) => match(id, 4))));
	expect(open(ids[0]).type(uuid("open")).length).toBeGreaterThan(2000);
	for (const id of ids) open(id).leave();
	expect(parseScorm12SuspendData(values["cmi.suspend_data"])?.visitedPages).toEqual(ids);
});

it("keeps room for the gates a Guided course still has to open", () => {
	const ids = pageIds(3);
	const gates = [uuid("gate-1"), uuid("gate-2")];
	const { open } = launch(ids, { deck: true, deckGateIds: gates });
	const page = open(ids[0]);
	page.type(uuid("open"));
	const saved = JSON.parse(page.runtime.getSuspendData() ?? "{}");

	expect(page.runtime.setSuspendData(JSON.stringify({ ...saved, deck: { released: gates } }))).toBe(
		true,
	);
	for (const id of ids) page.runtime.trackPageVisit(id);
	expect(page.runtime.getVisitedPages()).toEqual(ids);
});

it("opens a course saved above the new allowance and lets the learner shorten an answer", () => {
	const ids = pageIds(12);
	const saved = fullStore([ids[0]], uuid("open"), 3900);
	const { open, values } = launch(ids, {}, { "cmi.suspend_data": saved });
	const page = open(ids[0]);
	const answer = (page.provider.get(uuid("open")) as ReturnType<typeof written>).answer;

	expect(page.ready).toHaveBeenCalledOnce();
	expect(values["cmi.suspend_data"]).toBe(saved);
	expect(page.save(uuid("open"), written(answer + noise.slice(-200)))).toBe(false);
	expect(values["cmi.suspend_data"]).toBe(saved);
	expect(page.save(uuid("open"), written(answer.slice(0, -20)))).toBe(true);
	page.leave();
	open(ids[1]).leave();
	expect(parseScorm12SuspendData(values["cmi.suspend_data"])?.visitedPages).toEqual(
		ids.slice(0, 2),
	);
	expect(open(ids[0]).provider.get(uuid("open"))).toEqual(written(answer.slice(0, -20)));
});

it("still saves answers in a course with more pages than the storage can list", () => {
	const ids = pageIds(110);
	const { open } = launch(ids);
	expect(open(ids[0]).save(uuid("open"), written("A short answer"))).toBe(true);
});

it("reports an answer as saved again once it is short enough", () => {
	const page = launch(pageIds(3)).open(pageIds(3)[0]);
	const answer = page.type(uuid("open"), written, noise);
	expect(page.save(uuid("open"), written(noise))).toBe(false);
	expect(page.save(uuid("open"), written(answer))).toBe(true);
	expect(page.provider.getSaveResult?.(uuid("open"))).toEqual({
		status: "saved",
		destination: "lms",
	});
	expect(page.submitText(uuid("open"), noise)).toBe(false);
	expect(page.submitText(uuid("open"), answer.slice(0, -300))).toBe(true);
});

it("doesn't reserve room twice for a page the learner has visited", () => {
	const ids = pageIds(60);
	const { open } = launch(ids);
	const before = open(ids[0]).type(uuid("open"), written, noise);
	for (const id of ids) open(id).leave();
	const after = open(ids[0]).type(uuid("open"), written, noise);
	expect(Math.abs(after.length - before.length)).toBeLessThan(16);
});

it("reserves nothing for a page that left the course before the learner reached it", () => {
	const [longer, shorter] = [pageIds(60), pageIds(3)];
	const open = (ids: string[]) => launch(ids).open(ids[0]).type(uuid("open"), written, noise);
	expect(open(shorter).length).toBeGreaterThan(open(longer).length + 57 * 16);
});

it("keeps room for the record of every rule that counts once", () => {
	const ids = pageIds(3);
	const countedRuleKeys = Array.from({ length: 40 }, (_, index) =>
		uuid(`rule ${index}`).slice(-12),
	);
	const { open, values } = launch(ids, { countedRuleKeys });
	const page = open(ids[0]);
	page.type(uuid("open"), written, noise);
	const saved = JSON.parse(page.runtime.getSuspendData() ?? "{}");
	const r = Object.fromEntries(countedRuleKeys.map((key) => [key, 1]));
	expect(page.runtime.setSuspendData(JSON.stringify({ ...saved, r }))).toBe(true);
	for (const id of ids) open(id).leave();
	expect(values["cmi.core.lesson_status"]).toBe("completed");
});

it("adds the points of every rule after a written answer fills the storage", () => {
	const ids = pageIds(60);
	const questions = numbered(8, (id) => match(id, 4));
	const names = Array.from({ length: 12 }, (_, index) => `points for topic ${index}`);
	const countedRuleKeys = names.map((name) => uuid(name).slice(-12));
	const { open, values } = launch(ids, {
		...requiring(questions),
		countedRuleKeys,
		boundedVariableNames: names,
	});
	const store = (page: ReturnType<typeof open>) =>
		new VariableStore(
			names.map((name) => ({ name, dataType: "number" })),
			page.runtime,
		);
	open(ids[0]).type(uuid("open"), written, noise);
	for (const [index, id] of ids.entries()) {
		const page = open(id);
		if (names[index]) {
			const variables = store(page);
			variables.counted[countedRuleKeys[index]] = 1;
			expect(variables.set(names[index], 100 + index)).toBe(true);
			expect(variables.set(names[0], 1000 + index)).toBe(true);
		}
		if (questions[index]) page.submit(questions[index]);
		page.leave();
	}
	const kept = store(open(ids[0]));
	expect(names.map((name) => kept.get(name))).toEqual([
		1011, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111,
	]);
	expect(rows(values)).toHaveLength(8);
	expect(values["cmi.core.lesson_status"]).toBe("completed");
});

it("keeps room for pages and results when a text variable grows", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const ids = pageIds(60);
	const questions = numbered(8, (id) => match(id, 4));
	const { open, values } = launch(ids, {
		...requiring(questions),
		boundedVariableNames: ["points"],
	});
	const store = (page: ReturnType<typeof open>) =>
		new VariableStore(
			[
				{ name: "note", dataType: "text" },
				{ name: "points", dataType: "number" },
			],
			page.runtime,
		);
	const first = open(ids[0]);
	let length = 0;
	for (let step = 4096; step >= 1; step /= 2)
		if (store(first).set("note", noise.slice(0, length + step))) length += step;
	expect(length).toBeGreaterThan(100);
	expect(warn).toHaveBeenCalled();
	expect(store(first).set("points", 5)).toBe(true);
	for (const [index, id] of ids.entries()) {
		const page = open(id);
		if (questions[index]) page.submit(questions[index]);
		page.leave();
	}
	const kept = store(open(ids[0]));
	expect([kept.get("note"), kept.get("points")]).toEqual([noise.slice(0, length), 5]);
	expect(rows(values)).toHaveLength(8);
	expect(values["cmi.core.lesson_status"]).toBe("completed");
});

const characters = Array.from({ length: 3000 }, (_, index) =>
	String.fromCodePoint(
		0x4e00 + (createHash("sha256").update(`character ${index}`).digest().readUInt16BE() % 3000),
	),
).join("");

it.each([
	["English", prose],
	["Chinese", characters],
	["incompressible", noise],
])("saves every required result and visit after %s text fills the storage", (_, text) => {
	const ids = pageIds(30);
	const questions = numbered(8, (id) => match(id, 4));
	const { open, values } = launch(ids, requiring(questions));
	const first = open(ids[0]);
	const answer = first.type(uuid("open"), written, text);
	expect(answer.length).toBeGreaterThan(400);
	expect(first.submitText(uuid("open"), answer)).toBe(true);
	for (const [index, id] of ids.entries()) {
		const page = open(id);
		if (questions[index]) page.submit(questions[index]);
		page.leave();
	}
	expect(rows(values)).toHaveLength(9);
	expect(parseScorm12SuspendData(values["cmi.suspend_data"])?.visitedPages).toEqual(ids);
	expect(values["cmi.core.lesson_status"]).toBe("completed");
	expect(open(ids[0]).provider.get(uuid("open"))).toEqual(written(answer, true));
});

it("records every page and choice when the options are long sentences", () => {
	const ids = pageIds(60);
	const questions = numbered(8, requiredChoice).map((question, index) => ({
		...question,
		label: noise.slice(index * 250, (index + 1) * 250),
	}));
	const facts = choiceFacts(questions.map(({ block }) => block.id));
	const { open, values } = launch(ids, requiring(questions, facts));
	const first = open(ids[0]);
	expect(first.submitText(uuid("open"), first.type(uuid("open")))).toBe(true);
	for (const [index, id] of ids.entries()) {
		const page = open(id);
		if (questions[index]) page.submit(questions[index]);
		page.leave();
	}
	expect(rows(values)).toHaveLength(9);
	expect(values["cmi.interactions.1.student_response"]).toBe(questions[0].label);
	expect(values["cmi.core.lesson_status"]).toBe("completed");
});
