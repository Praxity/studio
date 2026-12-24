const fragments = [
	"[PPE]{}",
	"[PPE]{}",
	"[**PPE**]{}",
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

export function glossaryCourse(seed: number): string {
	let state = seed * 2654435761 + 1;
	const next = (limit: number) => {
		state = (Math.imul(state ^ (state >>> 15), 2246822519) + 3266489917) >>> 0;
		return (state >>> 8) % limit;
	};
	let words = 0;
	const text = () => {
		const parts = Array.from({ length: 1 + next(3) }, () => fragments[next(fragments.length)]);
		parts.splice(next(parts.length + 1), 0, `w${++words}`);
		return parts.join(" ");
	};
	const question = [
		() =>
			`::: choice ${text()}\n(x) ${text()}\nfeedback: ${text()}\n( ) ${text()}\n( ) ${text()}\nfeedback: ${text()}\n:::`,
		() => `::: match ${text()}\n- ${text()} -> ${text()}\n- ${text()} -> ${text()}\n:::`,
		() => `::: order ${text()}\n1. ${text()}\n2. ${text()}\n:::`,
		() =>
			`::: categorize ${text()}\n:: ${text()}\n- ${text()}\n- ${text()}\n:: ${text()}\n- ${text()}\n:::`,
		() => `::: matrix ${text()}\n1. Low\n2. High\n- ${text()}\n- ${text()}\n:::`,
		() => `::: rating ${text()}\n1. Poor\n2. Good\n:::`,
	];
	const blocks = [
		...question,
		() => `${text()}\n\n- ${text()}`,
		() => `::: note ${text()}\n${text()}\n:::`,
		() => `::: checklist ${text()}\n- [ ] ${text()}\n- [ ] ${text()}\n:::`,
		() => `::: cards ${text()}\n:: ${text()}\n${text()}\n:: ${text()}\n${text()}\n:::`,
		() => `::: tabs\n:: ${text()}\n${text()}\n:: ${text()}\n${text()}\n:::`,
		() => `::: dialogue\ncaption: ${text()}\n- ann: ${text()}\n- bob: ${text()}\n:::`,
		() => `| ${text()} | ${text()} |\n| --- | --- |\n| ${text()} | ${text()} |`,
		() => `::: stats\n| 5 | ${text()} |\n| --- | --- |\n| 6 | ${text()} |\n:::`,
		() => `::: accordion\n:: ${text()}\n${question[next(question.length)]()}\n:::`,
	];
	return `# ${text()}\n\n${Array.from({ length: 6 }, () => blocks[next(blocks.length)]()).join("\n\n")}\n`;
}
