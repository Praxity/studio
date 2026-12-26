import { lineColumn } from "./lex/index.ts";
import type { AnalyzedLessonTree, TreeNode } from "./tree/index.ts";

const settingsWithoutWebEffect: Readonly<Record<string, Readonly<Record<string, "none" | "pdf">>>> =
	{
		note: { style: "none", icon: "none" },
		quote: { style: "none" },
		accordion: { style: "pdf" },
		tabs: { style: "none", orientation: "pdf" },
		stats: { size: "none" },
		cards: { style: "pdf", color: "none", shadow: "none" },
		divider: { palette: "none" },
	};

function isRows(node: TreeNode): boolean {
	return node.settings.some(({ name, value }) => name === "layout" && value.value === "rows");
}

export interface SettingWithoutEffect {
	block: string;
	setting: string;
	pdfOnly: boolean;
	lines: number[];
}

export function settingsWithoutEffect({
	tree,
}: {
	tree: AnalyzedLessonTree;
}): SettingWithoutEffect[] {
	const found = new Map<string, SettingWithoutEffect>();
	const visit = (node: TreeNode) => {
		const type = node.kind === "block" ? node.type : node.kind;
		const effects = settingsWithoutWebEffect[type ?? ""];
		for (const { name, span } of node.settings) {
			if (!effects?.[name] || !type) continue;
			const effect = type === "cards" && name === "style" && isRows(node) ? "none" : effects[name];
			const key = `${type}.${name}.${effect}`;
			const entry = found.get(key) ?? {
				block: type,
				setting: name,
				pdfOnly: effect === "pdf",
				lines: [],
			};
			const { line } = lineColumn(tree.stream.source, span.start);
			if (!entry.lines.includes(line)) entry.lines.push(line);
			found.set(key, entry);
		}
		node.children.forEach(visit);
	};
	visit(tree.root);
	return [...found.values()];
}
