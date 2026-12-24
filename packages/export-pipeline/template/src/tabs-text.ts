export function showTabsText(list: Element): void {
	const doc = list.ownerDocument;
	const focused = list.contains(doc.activeElement) ? doc.activeElement : null;
	for (const tab of list.children) {
		const panel = doc.getElementById(tab.getAttribute("aria-controls") ?? "");
		if (!panel) continue;
		const heading = doc.createElement("h3");
		heading.className = "praxity-disclosure-heading";
		heading.append(...tab.querySelectorAll(".praxity-disclosure-title"));
		panel.prepend(heading);
		for (const name of ["role", "aria-labelledby", "tabindex", "hidden"])
			panel.removeAttribute(name);
		if (tab !== focused) continue;
		heading.tabIndex = -1;
		heading.focus({ preventScroll: true });
	}
	list.closest("[data-island]")?.setAttribute("data-hydrated", "");
	list.remove();
}
