import { BLOCK_FIELDS } from "@praxity/content-model/block-fields";
import { practiceAdmissionDiagnostics, readLesson } from "@praxity/grammar";
import { expect, it } from "vitest";
import { BLOCK_SCHEMA } from "../../../grammar/src/v4/schema";
import { readSelfCheckField, type SelfCheckConsumers } from "../self-check-consumers";
import { computeBlockFields } from "./computed-fields";

const allFields = [...new Set(Object.values(BLOCK_FIELDS).flat())];
const completed = {
	read: () =>
		({ ready: true, available: true, completed: true }) as ReturnType<SelfCheckConsumers["read"]>,
};
const readable = (blockType: string) =>
	blockType === "selfCheck"
		? allFields.filter((field) => readSelfCheckField(completed, "check", field) !== undefined)
		: Object.keys(computeBlockFields(blockType, document.createElement("div")));

it.each(Object.entries(BLOCK_FIELDS))("lists every field a page reads from %s", (type, fields) => {
	expect([...fields].sort()).toEqual(readable(type).sort());
});

it.each(Object.keys(BLOCK_SCHEMA).filter((type) => !["page", "rule"].includes(type)))(
	"accepts in a condition on a %s only the fields that the page reads",
	(type) => {
		const [first, ...rest] = String(BLOCK_SCHEMA[type].insertTemplate).split("\n");
		const named = first.endsWith("}")
			? `${first.slice(0, -1)} name=target}`
			: `${first} {name=target}`;
		const conditions = allFields.map((field) => `target.${field} is 1`).join("\nor: ");
		const read = readLesson(
			`# Page\n${[named, ...rest].join("\n")}\n::: rule\nif: ${conditions}\nthen: disableCompletion\n:::\n`,
		);
		expect(read.hasErrors).toBe(false);
		const published = read.blocks.find((block) => block.name === "target");
		const refused = practiceAdmissionDiagnostics([{ path: "page.prax", read }]).map(
			({ code, messageRef }) => (code === "practice-no-tracking" ? code : messageRef.args.field),
		);
		if (["highlight", "retrieval-sheet", "write-distractors"].includes(type))
			expect(new Set(refused)).toEqual(new Set(["practice-no-tracking"]));
		else
			expect(refused).toEqual(
				allFields.filter((field) => !readable(String(published?.type)).includes(field)),
			);
	},
);
