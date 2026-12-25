import { readLesson, readSelfCheckContent, readWriteDistractorsContent } from "@praxity/grammar";
import AdmZip from "adm-zip";
import { expect, it, vi } from "vitest";
import { BLOCK_SCHEMA, type BlockDefinition } from "../../grammar/src/v4/schema";
import {
	buildScormPackage,
	selfCheckContentInput,
	writeDistractorsContentInput,
} from "../src/build";

const samples: Record<string, string> = {
	paragraph: "~prose",
	code: "```js\n~code\n```",
	list: "- ~entry\n  - ~nested",
	"plain table": "| ~heading | B |\n| --- | --- |\n| ~cell | 1 |",
	heading: "### ~heading",
	image: "![~alt](/assets/image.png)",
	divider: "---",
	text: "::: text\n~text\n:::",
	note: "::: note ~title\n~note\n:::",
	quote: "::: quote\n~quote\nspeaker: ~speaker\nwork: ~work\n:::",
	figure: "::: figure\n![~alt](/assets/image.png)\n~caption\n:::",
	float: "::: float\n![~alt](/assets/image.png)\n~float\n:::",
	video: "::: video /assets/a.mp4\ntitle: ~title\ncaption: ~caption\ntranscript: ~transcript\n:::",
	audio: "::: audio /assets/a.mp3\ntitle: ~title\ncaption: ~caption\ntranscript: ~transcript\n:::",
	embed: "::: embed https://vimeo.com/~address\ntitle: ~title\n:::",
	bookmark: "::: bookmark [~label](https://vimeo.com/~address)\n:::",
	button: "::: button [~label](https://vimeo.com/~address)\n:::",
	dialogue: "::: dialogue\ncaption: ~caption\n- alex: ~turn\n:::",
	table:
		"::: table\ntitle: ~title\ncaption: ~caption\n| ~heading | B |\n| --- | --- |\n| ~cell | 1 |\n:::",
	"table block without a title":
		"::: table {gridlines=rows}\n| ~heading | B |\n| --- | --- |\n| ~cell | 1 |\n:::",
	stats: "::: stats\ncaption: ~caption\n| 3 | ~stat |\n:::",
	accordion: "::: accordion ~group\n:: ~item\n~inner\n:::",
	tabs: "::: tabs ~group\n:: ~item\n~inner\n:::",
	sequence: "::: sequence ~group\n:: ~item\n~inner\n:::",
	cards: "::: cards ~group\n:: ~item\n~front\n::: back\n~back\n:::\n:::",
	comparison: "::: comparison ~group\n:: ~item\n~inner\n:: ~other\nMore\n:::",
	columns: "::: columns ~group\n:: ~item\n~inner\n:::",
	choice: "::: choice ~stem\n~intro\n(x) ~right\n  feedback: ~why\n( ) ~wrong\n:::",
	match: "::: match ~stem\n~intro\n- ~left -> ~answer\n- Second -> Other\n:::",
	order: "::: order ~stem\n~intro\n1. ~first\n2. Second\n:::",
	categorize: "::: categorize ~stem\n~intro\n:: ~category\n- ~entry\n:: Second\n- Other\n:::",
	"fill-blank": "::: fill-blank ~stem\n~before the {~answer}.\n:::",
	"free-response": "::: free-response ~stem\n~intro\nplaceholder: ~hint\n:::",
	"write-distractors":
		"::: write-distractors ~stem\nanswer: ~answer\n:: ~idea\noption: ~option\n:::",
	highlight: "::: highlight ~stem\nquestion: ~ask\n:: ~passage {key}\n:: Another.\n:::",
	"retrieval-sheet": "::: retrieval-sheet ~stem\n:: ~ask\nanswer: ~answer\n:::",
	"self-check": "::: self-check ~stem\nmodel: ~model\n:: ~label\nmissed: ~missed\n:::",
	rating: "::: rating ~stem\n~intro\n1. ~low\n2. ~high\n:::",
	matrix: "::: matrix ~stem\n~intro\n1. ~low\n2. ~high\n- ~statement\n:::",
	hotspot:
		"::: hotspot ~stem\n~intro\n![~alt](/assets/image.png)\n- ~spot {x=50 y=50 correct}\n:::",
	group: "::: group ~group\n~intro\n::: choice ~stem\n(x) ~right\n( ) Wrong\n:::\n:::",
	checklist: "::: checklist ~group\n- [ ] ~task\n:::",
	signature: "::: signature ~label\nsublabel: ~hint\n:::",
	rule: "::: rule\nif: ~variable is 1\nthen: show @~target\n:::",
};

const inBlock =
	(before: string, after = "") =>
	(content: string) =>
		`::: ${before}\n${content}\n${after}:::`;
const inItem = (type: string) => inBlock(`${type}\n:: One`, ":: Two\nText\n");
const parents: Record<string, (content: string) => string> = {
	page: (content) => content,
	text: inBlock("text"),
	note: inBlock("note"),
	quote: inBlock("quote"),
	figure: inBlock("figure\n![Image](/assets/image.png)\nCaption\n"),
	float: inBlock("float\n![Image](/assets/image.png)"),
	"float in a note": (content) => inBlock("note")(parents.float(content)),
	dialogue: inBlock("dialogue", "- alex: Hello\n"),
	table: inBlock("table"),
	stats: inBlock("stats"),
	"accordion item": inItem("accordion"),
	"tabs item": inItem("tabs"),
	"sequence item": inItem("sequence"),
	"cards item": inItem("cards"),
	"cards back": inBlock("cards\n:: One\nFront\n::: back", ":::\n"),
	"comparison item": inItem("comparison"),
	"columns item": inItem("columns"),
	choice: inBlock("choice Question", "\n(x) One\n( ) Two\n"),
	match: inBlock("match Question", "\n- One -> Two\n- Three -> Four\n"),
	order: inBlock("order Question", "\n1. One\n2. Two\n"),
	categorize: inBlock("categorize Question", ":: One\n- First\n:: Two\n- Second\n"),
	"categorize item": inBlock("categorize Question\n:: One", "\n- First\n:: Two\n- Second\n"),
	"fill-blank": inBlock("fill-blank Question\nFill {this} in.\n"),
	"free-response": inBlock("free-response Question"),
	rating: inBlock("rating Question", "\n1. One\n2. Two\n"),
	matrix: inBlock("matrix Question", "\n1. One\n2. Two\n\n- Statement\n"),
	hotspot: inBlock(
		"hotspot Question\n![Image](/assets/image.png)",
		"\n- Spot {x=50 y=50 correct}\n",
	),
	group: inBlock("group Questions", "::: choice Question\n(x) One\n( ) Two\n:::\n"),
	checklist: inBlock("checklist", "\n- [ ] Task\n"),
};

const front = "---\ncast:\n  alex: {name: Alex}\n---\n";
const holdsContent = ({ allowedChildren }: BlockDefinition) =>
	allowedChildren.some((kind) => !["part", "item", "recovery"].includes(kind));

it("has a sample and a parent for every block type in the schema", () => {
	expect(Object.keys(BLOCK_SCHEMA).filter((type) => type !== "page" && !samples[type])).toEqual([]);
	const owners = Object.entries(BLOCK_SCHEMA).flatMap(
		([type, { itemDefinition, ...definition }]) => [
			...(holdsContent(definition) ? [type] : []),
			...(itemDefinition && holdsContent(itemDefinition) ? [`${type} item`] : []),
		],
	);
	expect(owners.filter((owner) => !parents[owner])).toEqual([]);
});

const inCard = (parent: string) => /^(?:cards|columns) /.test(parent);
const inItemOnly = (parent: string) => / item$/.test(parent) && !inCard(parent);
it.each([
	["a card or a column", inCard],
	["any other item", inItemOnly],
	["any other block", (parent: string) => !inCard(parent) && !inItemOnly(parent)],
])("publishes every piece of content the format accepts inside %s", async (_name, holds) => {
	vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const words = new Map<string, string>();
	const lessons = Object.entries(parents).flatMap(([parent, wrap], parentIndex) => {
		if (!holds(parent)) return [];
		let children = Object.entries(samples).map(([name, sample], index) => ({
			name,
			source: wrap(
				sample.replace(/~([a-z]+)/g, (_, word) => {
					const code = (parentIndex * 100 + index)
						.toString(26)
						.replace(/\d/g, (d) => "qrstuvwxyz"[+d]);
					words.set(`Q${code}Z${word}`, `${name} ${word} in ${parent}`);
					return `Q${code}Z${word}`;
				}),
			),
		}));
		for (;;) {
			const read = readLesson(
				`${front}# ${parent}\n${children.map(({ source }) => source).join("\n\n")}\n`,
			);
			if (!read.hasErrors) return [{ children, read }];
			let line = front.split("\n").length + 1;
			const refused = new Set<string>();
			for (const { name, source } of children) {
				const end = line + source.split("\n").length;
				if (
					read.errors.some((e) => e.level === "error" && e.line && e.line >= line && e.line < end)
				)
					refused.add(name);
				line = end + 1;
			}
			expect(refused.size, `${parent}: ${JSON.stringify(read.errors[0])}`).toBeGreaterThan(0);
			children = children.filter(({ name }) => !refused.has(name));
		}
	});
	expect(lessons[0].children.map(({ name }) => name)).toEqual(Object.keys(samples));
	const nodes = lessons.flatMap(({ read }) =>
		[...read.nodes].flatMap(([id, { node, role }]) =>
			role ? [] : [{ id, read, type: node.type }],
		),
	);
	const { zip } = await buildScormPackage(
		{
			id: "nested",
			title: "Nested",
			sourceLocale: "en",
			content: JSON.parse(
				JSON.stringify(lessons.flatMap(({ read }) => read.pages)).replaceAll("/assets/", "assets/"),
			),
			selfCheckContents: nodes
				.filter(({ type }) => type === "self-check")
				.map(({ id, read }) => selfCheckContentInput(id, readSelfCheckContent(read, id))),
			writeDistractorsContents: nodes
				.filter(({ type }) => type === "write-distractors")
				.map(({ id, read }) =>
					writeDistractorsContentInput(id, readWriteDistractorsContent(read, id)),
				),
		},
		{ format: "html" },
	);
	const wordsIn = (text: string) => text.match(/Q[a-z]+Z[a-z]+/g) ?? [];
	const published = new Set(
		new AdmZip(zip)
			.getEntries()
			.filter(({ entryName }) => /\.(?:html|js|json)$/.test(entryName))
			.flatMap((entry) => wordsIn(entry.getData().toString())),
	);
	const accepted = lessons.flatMap(({ children }) =>
		children.flatMap(({ source }) => wordsIn(source)),
	);
	expect(accepted.filter((word) => !published.has(word)).map((word) => words.get(word))).toEqual(
		[],
	);
});
