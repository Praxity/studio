import { expect, it } from "vitest";
import { practiceAdmissionDiagnostics, readLesson, ruleTargetDiagnostics } from "../src/index";

const named = {
	note: "::: note Tip {name=tips}\nText.\n:::\n",
	checklist: "::: checklist {name=tips}\n- [ ] Task\n:::\n",
	practice: "::: retrieval-sheet Recall {name=tips}\n:: What?\nanswer: That.\n:::\n",
};
const gate =
	'::: rule\nif: @tips.isCompleted isNot true\nthen: disableCompletion because "Finish first."\n:::\n';
const required = "::: rule\nif: ready is true\nthen: require @tips\n:::\n";
const rules = { gate, required };
const lesson = (...pages: string[]) => `---\nvariables:\n  ready: true\n---\n${pages.join("\n")}`;
const codes = (source: string) => {
	const read = readLesson(source);
	expect(read.hasErrors).toBe(false);
	return practiceAdmissionDiagnostics([{ path: "01.prax", read }]).map(({ code }) => code);
};

const elsewhere = { "a hidden": "# Other {hide=true}\n", "another shown": "# Other\n" };
const scenarios = Object.entries(rules).flatMap(([rule, source]) =>
	Object.entries(elsewhere).map(([where, page]) => ({ rule, source, where, page })),
);

it.each(scenarios)(
	"refuses a $rule rule on a note when $where page has a checklist of that name",
	({ rule, source, page }) => {
		const code = rule === "gate" ? "unknown-block-field" : "require-not-completable";
		const own = `# Own\n${named.note}${source}`;
		const other = page + named.checklist;
		expect(codes(lesson(own, other))).toEqual([code]);
		expect(codes(lesson(other, own))).toEqual([code]);
	},
);

it.each(Object.entries(rules))(
	"accepts a %s rule on a checklist when only a hidden page has practice of that name",
	(_, rule) => {
		const own = `# Own\n${named.checklist}${rule}`;
		const hidden = `# Other {hide=true}\n${named.practice}`;
		expect(codes(lesson(own, hidden))).toEqual([]);
		expect(codes(lesson(hidden, own))).toEqual([]);
		expect(codes(lesson(own, `# Other\n${named.practice}`))).toEqual(["practice-no-tracking"]);
	},
);

it("still refuses a rule on practice, on its own page or another one", () => {
	for (const rule of Object.values(rules)) {
		expect(codes(lesson(`# Own\n${named.practice}${rule}`))).toEqual(["practice-no-tracking"]);
		expect(codes(lesson(`# Own\n${rule}`, `# Other\n${named.practice}`))).toEqual([
			"practice-no-tracking",
		]);
	}
});

it("ignores mistakes on a hidden page", () => {
	for (const mistake of [
		named.note + gate,
		named.note + required,
		named.practice + gate,
		named.practice + required,
	]) {
		expect(codes(lesson(`# Own\n${mistake}`))).toHaveLength(1);
		expect(codes(lesson("# Own\nText.\n", `# Old {hide=true}\n${mistake}`))).toEqual([]);
	}
});

it("names the block on the rule's own page in the refusal", () => {
	const source = lesson(`# Other\n${named.note}`, `# Own\n${named.note}${required}`);
	const [{ messageRef }] = practiceAdmissionDiagnostics([
		{ path: "01.prax", read: readLesson(source) },
	]);
	expect(messageRef.args).toMatchObject({ targetPath: "01.prax", targetLine: 11 });
});

it("warns when only a hidden page has the block that a rule requires", () => {
	const source = lesson(`# Own\n${required}`, `# Old {hide=true}\n${named.checklist}`);
	expect(
		ruleTargetDiagnostics([{ path: "01.prax", read: readLesson(source) }]).map(
			({ code, line }) => ({ code, line }),
		),
	).toEqual([{ code: "unknown-logic-name", line: 8 }]);
});
