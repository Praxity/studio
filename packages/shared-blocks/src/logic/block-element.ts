export function findBlockElement(
	blockId: string,
	root: Document | Element = document,
): HTMLElement | null {
	const escaped = blockId.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
	const matches = root.querySelectorAll<HTMLElement>(`[data-block-id="${escaped}"]`);
	return matches[matches.length - 1] ?? null;
}

export function hiddenByLogic(element: HTMLElement | null, root: Element): boolean {
	for (let node = element; node && root.contains(node); node = node.parentElement)
		if (node.hidden && node.matches("[data-block-id], .praxity-section")) return true;
	return false;
}
