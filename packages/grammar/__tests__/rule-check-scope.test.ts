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

it.each(Object.entries(rules))(
	"refuses a %s rule on a note when only a hidden page has a checklist of that name",
	(rule, source) => {
		const code = rule === "gate" ? "unknown-block-field" : "require-not-completable";
		const own = `# Own\n${named.note}${source}`;
		const hidden = `# Other {hide=true}\n${named.checklist}`;
		expect(codes(lesson(own, hidden))).toEqual([code]);
		expect(codes(lesson(hidden, own))).toEqual([code]);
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

it("names the published block in the refusal", () => {
	const source = lesson(`# Other {hide=true}\n${named.note}`, `# Own\n${named.note}${required}`);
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

it.each(["show", "hide", "require"])("warns when %s names a block on another page", (action) => {
	const acts = `::: rule\nif: ready is true\nthen: ${action} @tips\n:::\n`;
	const selfCheck =
		"::: self-check Explain. {name=tips}\nmodel: It is safer.\n:: Reason\nmissed: Say why.\n:::\n";
	const warnings = (...pages: string[]) => {
		const read = readLesson(lesson(...pages));
		expect(practiceAdmissionDiagnostics([{ path: "01.prax", read }], "en", "runtime", [])).toEqual(
			[],
		);
		return ruleTargetDiagnostics([{ path: "01.prax", read }]).map(({ code, message }) => ({
			code,
			action: message.args.action,
			name: message.args.name,
			page: message.args.page,
		}));
	};
	const expected = [{ code: "logic-block-other-page", action, name: "tips", page: "Other" }];
	expect(warnings(`# Own\n${acts}`, `# Other\n${named.checklist}`)).toEqual(expected);
	expect(warnings(`# Own\n${acts}`, `# Other\n${selfCheck}`)).toEqual(expected);
	expect(warnings(`# Own\n${named.checklist}${acts}`, "# Other\nText.\n")).toEqual([]);
	expect(warnings(`# Own\n${named.checklist}${acts}`, `# Other\n${named.checklist}`)).toEqual([]);
	expect(warnings("# Own\nText.\n", `# Old {hide=true}\n${acts}`, `# Other\n${selfCheck}`)).toEqual(
		[],
	);
});
