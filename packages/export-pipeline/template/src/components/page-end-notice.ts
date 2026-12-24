import { scrollElementIntoView } from "@praxity/shared-blocks/viewer/scroll-into-view";

export const NOTICE = "[data-load-notice]";
export const PAGE_NAV_SKIP = ".praxity-page-nav-skip,.praxity-embed-nav-skip";

export function focusPageEndNotice(doc: Document): void {
	const notice = doc.querySelector(PAGE_NAV_SKIP)?.previousElementSibling as
		| HTMLElement
		| null
		| undefined;
	if (!notice?.matches(NOTICE)) return;
	notice.tabIndex = -1;
	notice.blur();
	notice.focus({ preventScroll: true });
	scrollElementIntoView(notice, { block: "center" });
}
