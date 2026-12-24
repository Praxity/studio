export function withoutDefinitions(element: Element | null | undefined): Element | undefined {
	const name = element?.cloneNode(true) as Element | undefined;
	name
		?.querySelectorAll(
			".praxity-required-indicator, .inline-tooltip-fallback, .praxity-definition-cue",
		)
		.forEach((extra) => extra.remove());
	return name;
}

export function nameText(element: Element | null | undefined): string {
	return withoutDefinitions(element)?.textContent?.trim() ?? "";
}
