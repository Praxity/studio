import { createSelfCheckResizeObserver, observeSelfCheckLifetime } from "../self-check-consumers";

const pageScrollBars = [
	[".praxity-top-bar-fallback", "scroll-padding-block-start"],
	["#praxity-page-nav", "scroll-padding-block-end"],
] as const;

function updatePageScrollPadding(doc: Document): void {
	const scroller = doc.scrollingElement as HTMLElement | null;
	if (!scroller) return;
	for (const [selector, property] of pageScrollBars) {
		const bar = doc.querySelector<HTMLElement>(selector);
		const height =
			bar && ["fixed", "sticky"].includes(getComputedStyle(bar).position)
				? bar.getBoundingClientRect().height
				: 0;
		if (property === "scroll-padding-block-start") {
			scroller.style.setProperty(property, `${height}px`);
			continue;
		}
		const marginOnContent = doc.body?.classList.contains("praxity-layout-steps") === true;
		const decoration =
			bar && height && marginOnContent
				? (["::before", "::after"] as const).reduce((sum, part) => {
						const style = getComputedStyle(bar, part);
						return style.display === "none" ? sum : sum + (Number.parseFloat(style.height) || 0);
					}, 0)
				: 0;
		const clearance = `calc(${height + decoration}px + var(--praxity-scroll-overlay-end, 0px))`;
		scroller.style.setProperty(property, marginOnContent ? "0px" : clearance);
		scroller.style.setProperty("--praxity-page-nav-clearance", marginOnContent ? clearance : "0px");
	}
}

export function observePageScrollPadding(doc: Document): () => void {
	return observeSelfCheckLifetime((current) => {
		const sync = () => {
			if (current()) updatePageScrollPadding(doc);
		};
		const observer =
			typeof ResizeObserver === "undefined"
				? undefined
				: createSelfCheckResizeObserver(current, sync);
		for (const [selector] of pageScrollBars) {
			const bar = doc.querySelector(selector);
			if (bar) observer?.observe(bar);
		}
		doc.defaultView?.addEventListener("resize", sync);
		sync();
		return () => {
			observer?.disconnect();
			doc.defaultView?.removeEventListener("resize", sync);
		};
	}, doc);
}

export function scrollElementIntoView(
	element: Element,
	options: Omit<ScrollIntoViewOptions, "behavior">,
): void {
	updatePageScrollPadding(element.ownerDocument);
	element.scrollIntoView({ ...options, behavior: "instant" });
}
