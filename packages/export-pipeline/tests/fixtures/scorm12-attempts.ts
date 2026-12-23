import { vi } from "vitest";
import {
	choiceFacts,
	fillIn,
	launch,
	match,
	numbered,
	pageIds,
	prose,
	type Question,
	requiredChoice,
	requiring,
	uuid,
	written,
} from "./scorm12-course";

type Course = ReturnType<typeof launch>;
export type AttemptPage = ReturnType<Course["open"]>;

export interface Attempt {
	pages: string[];
	config: object;
	saved: string[];
	take(course: Course, pages: string[]): void;
}

const essay = uuid("essay");
const draft = uuid("draft");
const check = uuid("check");
const group = uuid("group");
const gates = [uuid("gate-1"), uuid("gate-2")];
const countedRules = [uuid("rule-1").slice(-12), uuid("rule-2").slice(-12)];
const selfCheck = {
	version: 1,
	kind: "self-check",
	draft: { answer: "My first idea, réécrite", ticked: ["part-1"], shown: false },
	submitted: {
		answer: "My first idea",
		ticked: ["part-1"],
		shown: true,
		contentRevision: `sha256:${"4f".repeat(32)}`,
	},
};

function retry(page: AttemptPage, { block, answer }: Question) {
	page.respond({
		blockId: block.id,
		responseText: "A first try",
		assessmentType: block.data.assessmentType,
		correct: false,
		score: 0,
		maxScore: 100,
		attemptsUsed: 1,
		maxAttempts: 2,
	});
	page.submit({ block, answer });
}

function submitGroup(page: AttemptPage, members: Question[]) {
	for (const member of members) page.submit(member);
	page.respond(
		{
			groupId: group,
			score: 50,
			passed: false,
			correct: false,
			memberIds: members.map(({ block }) => block.id),
			attemptsUsed: 1,
			maxAttempts: 1,
		},
		"praxity:assessment-group-complete",
	);
}

function countRules(page: AttemptPage) {
	const saved = JSON.parse(page.runtime.getSuspendData() ?? "{}");
	page.runtime.setSuspendData(
		JSON.stringify({
			...saved,
			points: 3,
			r: Object.fromEntries(countedRules.map((key, index) => [key, index])),
		}),
	);
}

function reportSelfCheck(page: AttemptPage) {
	page.save(check, selfCheck);
	page.respond({
		blockId: check,
		responseText: selfCheck.submitted.answer,
		assessmentType: "selfCheck",
	});
}

const [filled, matched] = [fillIn(uuid("filled")), match(uuid("matched"), 2)];
const [first, second] = numbered(2, requiredChoice);
const choices = numbered(14, requiredChoice);
const ids = (questions: Question[]) => questions.map(({ block }) => block.id);

export const attempts: Record<string, Attempt> = {
	"written answers and a second try": {
		pages: pageIds(4),
		config: { ...requiring([matched]) },
		saved: [draft, essay, matched.block.id],
		take({ open }, pages) {
			open(pages[0]).save(draft, written("Not sent yet"));
			const page = open(pages[1]);
			page.submitText(essay, prose.slice(0, 300));
			page.submitText(essay, prose.slice(20, 300));
			retry(open(pages[2]), matched);
			open(pages[3]).leave();
		},
	},
	"a scored group and counted rules": {
		pages: pageIds(2),
		config: {
			...requiring([filled, matched]),
			countedRuleKeys: countedRules,
			passMark: 40,
			scoredAssessmentIds: [group],
			requiredAssessmentIds: [],
		},
		saved: ids([filled, matched]),
		take({ open }, pages) {
			countRules(open(pages[0]));
			submitGroup(open(pages[1]), [filled, matched]);
		},
	},
	"a Guided course with a self-check": {
		pages: pageIds(3),
		config: { deck: true, deckGateIds: gates, blockStatePolicy: { [check]: "lms" } },
		saved: [check],
		take({ open }, pages) {
			const page = open(pages[0]);
			page.tracker.trackPageVisit(pages[0]);
			reportSelfCheck(page);
			const saved = JSON.parse(page.runtime.getSuspendData() ?? "{}");
			page.runtime.setSuspendData(JSON.stringify({ ...saved, deck: { released: gates } }));
			for (const id of pages.slice(1)) page.tracker.trackPageVisit(id);
			page.leave();
		},
	},
	"two choice questions": {
		pages: pageIds(2),
		config: requiring([first, second], choiceFacts(ids([first, second]))),
		saved: ids([first, second]),
		take({ open }, pages) {
			open(pages[0]).submit(first);
			open(pages[1]).submit(second);
		},
	},
	"a long course with choice questions": {
		pages: pageIds(20),
		config: {
			...requiring([...choices, filled], choiceFacts(ids(choices))),
			blockStatePolicy: { [check]: "lms" },
			countedRuleKeys: countedRules,
		},
		saved: [...ids([...choices, filled, matched]), essay, check],
		take({ open }, pages) {
			countRules(open(pages[0]));
			for (const [index, choice] of choices.entries()) open(pages[index]).submit(choice);
			open(pages[14]).submitText(essay, prose.slice(0, 300));
			reportSelfCheck(open(pages[15]));
			submitGroup(open(pages[16]), [filled, matched]);
			for (const id of pages.slice(17)) open(id).leave();
		},
	},
};

export function recordAttempt({ pages, config, take }: Attempt) {
	vi.spyOn(Date, "now").mockReturnValue(1_790_000_000_000);
	const calls: string[][] = [];
	const values: Record<string, string> = {};
	take(launch(pages, config, values, calls), pages);
	return { calls, values };
}

export function readAttempt({ pages, config, saved }: Attempt, values: Record<string, string>) {
	const page = launch(pages, { ...config, deck: true }, values).open(pages[0]);
	return {
		bookmark: page.runtime.getBookmark(),
		visitedPages: page.runtime.getVisitedPages(),
		interactions: page.runtime.getInteractions(),
		progress: JSON.parse(page.runtime.getSuspendData() ?? "null"),
		answers: Object.fromEntries(saved.map((id) => [id, page.provider.get(id)])),
	};
}
