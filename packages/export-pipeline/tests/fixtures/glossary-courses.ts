const definitions = [
	"The <a> element",
	'A <strong>rule</strong> & its "reason"',
	"Uses [square] brackets, *stars* and `code`",
	"Équipement « protégé » : gants & casque",
	"See [TERM]{} and TERM itself",
	"A -> B, 5 < 6, R&D, $x^2$, {braces} and a \\ slash",
	"First line\nsecond line",
	"Read @source{a note} for {{learnerName}}",
];
const reserved = /[\\`*_{}[\]()#+\-.!|<>~$@:^=]/g;

const fragments = [
	"[TERM]{}",
	"[TERM]{}",
	"[**TERM**]{}",
	"[Kit]{Own gear}",
	"@source{HSE 2024}",
	"@source{See [the *rules*](https://example.com/a)}",
	"`<em>`",
	"`[PPE]{}`",
	"\\*star\\*",
	"\\[PPE]{}",
	"**bold**",
	"*soft*",
	"~~old~~",
	"==new==",
	"[go](https://example.com/b)",
	"R&D",
	"5 < 6",
	'"quoted"',
	"<strong>all</strong>",
	"plain",
	"always",
	"gloves",
];

export function glossaryCourse(seed: number) {
	let state = seed * 2654435761 + 1;
	const next = (limit: number) => {
		state = (Math.imul(state ^ (state >>> 15), 2246822519) + 3266489917) >>> 0;
		return (state >>> 8) % limit;
	};
	let words = 0;
	const terms = new Map<string, string>();
	const labelTerms = new Set<string>();
	const text = (inLabel = false) => {
		const parts = Array.from({ length: 1 + next(3) }, () => {
			const fragment = fragments[next(fragments.length)];
			if (!fragment.includes("TERM")) return fragment;
			const index = terms.size + 1;
			const term = `T${index}q`;
			const definition = definitions[(seed + index) % definitions.length];
			if (inLabel) labelTerms.add(term);
			terms.set(term, `D${index}q ${definition.replaceAll("TERM", term)}`);
			return fragment.replace("TERM", term);
		});
		parts.splice(next(parts.length + 1), 0, `w${++words}`);
		return parts.join(" ");
	};
	const label = () => text(true);
	const question = [
		() =>
			`::: choice ${text()}\n(x) ${label()}\nfeedback: ${label()}\n( ) ${label()}\n( ) ${label()}\nfeedback: ${label()}\n:::`,
		() => `::: match ${text()}\n- ${label()} -> ${label()}\n- ${label()} -> ${label()}\n:::`,
		() => `::: order ${text()}\n1. ${label()}\n2. ${label()}\n:::`,
		() =>
			`::: categorize ${text()}\n:: ${label()}\n- ${label()}\n- ${label()}\n:: ${label()}\n- ${label()}\n:::`,
		() => `::: matrix ${text()}\n1. ${label()}\n2. High\n- ${label()}\n- ${label()}\n:::`,
		() => `::: rating ${text()}\n1. ${label()}\n2. Good\nfeedback: ${label()}\n:::`,
		() =>
			`::: choice ${text()} {scored}\ncorrect: ${label()}\nincorrect: ${label()}\n(x) ${label()}\n( ) ${label()}\n:::`,
		() => `::: fill-blank ${text()}\n${label()} {lab}.\n:::`,
	];
	const blocks = [
		...question,
		() => `${text()}\n\n- ${text()}`,
		() => `::: note ${text()}\n${text()}\n:::`,
		() => `::: checklist ${text()}\n- [ ] ${label()}\n- [ ] ${label()}\n:::`,
		() => `::: cards ${text()}\n:: ${text()}\n${text()}\n:: ${text()}\n${text()}\n:::`,
		() => `::: tabs\n:: ${label()}\n${text()}\n:: ${label()}\n${text()}\n:::`,
		() => `::: dialogue\ncaption: ${text()}\n- ann: ${text()}\n- bob: ${text()}\n:::`,
		() => `| ${text()} | ${text()} |\n| --- | --- |\n| ${text()} | ${text()} |`,
		() => `::: stats\n| 5 | ${text()} |\n| --- | --- |\n| 6 | ${text()} |\n:::`,
		() =>
			`::: audio /assets/a.mp3\ntitle: ${text()}\ncaption: ${text()}\ntranscript: ${label()}\n:::`,
		() => `::: table {header=row}\ncaption: ${text()}\n| ${text()} |\n| --- |\n| ${text()} |\n:::`,
		() => `::: quote\n${text()}\nspeaker: ${label()}\nwork: ${label()}\n:::`,
		() =>
			`::: button [${label()
				.replaceAll("[go](https://example.com/b)", "go")
				.replaceAll(/@source\{.*?\)\}/g, "")}](https://example.com/c)\n:::`,
		() => `::: accordion\n:: ${label()}\n${question[next(question.length)]()}\n:::`,
	];
	const source = `# ${text()}\n\n${Array.from({ length: 6 }, () => blocks[next(blocks.length)]()).join("\n\n")}\n`;
	const definingSource = `# Terms\n\n${[...terms].map(([term, definition]) => `[${term}]{${definition.replace(reserved, "\\$&")}}`).join("\n\n")}\n`;
	return { source, definingSource, terms, labelTerms };
}
