import { loadNoticeStrings } from "@praxity/shared-blocks/i18n/load-notice-strings";
import { resolveLocale } from "@praxity/shared-blocks/i18n/locale";

const WAIT_MS = 20_000;
const QUESTIONS = '[data-island="assessment"],[data-island="assessmentGroup"]';
const ANSWERS = `${QUESTIONS},[data-island="rating"],[data-island="checklist"],[data-island="signature"]`;
const SELF_CHECKS = "[data-self-check],[data-write-distractors]";
const NOTICE = "[data-load-notice]";
const PAGE_SCRIPTS = ["loader", "host", "logic", "lifetime"];

export type IslandScriptReport = { name: string; status: "asked" | "arrived" | "failed" };

export function installLoadNotice(doc: Document, view: Window & typeof globalThis): void {
	const missing = new Set<string>();
	const timers = new Map<string, number>();
	let announced = false;
	let watching = false;

	const hasScript = (name: string) => doc.querySelector(`script[src*="${name}"]`) !== null;
	const block = (node: Element) => node.closest<HTMLElement>("[data-block-id]") ?? node;

	const affected = () => {
		const everywhere = PAGE_SCRIPTS.some((script) => missing.has(script));
		const roots = new Set<Element>();
		for (const root of doc.querySelectorAll<HTMLElement>(ANSWERS)) {
			if (!everywhere && !missing.has(root.dataset.island ?? "")) continue;
			let outer: Element = root;
			for (let next = root.parentElement; next; next = next.parentElement)
				if (next.matches(ANSWERS)) outer = next;
			roots.add(outer);
		}
		if (missing.has("lifetime"))
			for (const root of doc.querySelectorAll(SELF_CHECKS)) roots.add(block(root));
		return roots;
	};

	const announce = (text: string) => {
		view.setTimeout(() => {
			const region =
				doc.getElementById("praxity-live-region") ?? doc.getElementById("deck-announcement");
			if (announced || !region || !missing.size) return;
			if (doc.activeElement?.closest(SELF_CHECKS)?.querySelector("[data-saved-answer]")) return;
			announced = true;
			region.textContent = text;
		});
	};

	const update = () => {
		if (doc.readyState === "loading") return;
		const roots = affected();
		const held = doc.querySelector("[data-completion-reason]") !== null;
		const changes: Array<() => void> = [];
		for (const notice of doc.querySelectorAll(NOTICE))
			if (!notice.nextElementSibling || !roots.has(notice.nextElementSibling))
				changes.push(() => notice.remove());
		for (const root of roots) {
			const locale = resolveLocale(root.closest<HTMLElement>("[lang]")?.lang ?? "en");
			const strings = loadNoticeStrings[locale];
			const text =
				held && root.matches(QUESTIONS) ? `${strings.notice} ${strings.held}` : strings.notice;
			const shown = root.previousElementSibling?.matches(NOTICE)
				? root.previousElementSibling
				: undefined;
			if (shown?.textContent === text) continue;
			announce(text);
			changes.push(() => {
				if (shown) {
					shown.textContent = text;
					return;
				}
				const notice = doc.createElement("p");
				notice.id = `${root.id}-load-notice`;
				notice.className = "praxity-load-notice praxity-text-error";
				notice.dataset.loadNotice = "";
				notice.lang = locale;
				notice.textContent = text;
				root.before(notice);
				if (!missing.has("lifetime") || !root.querySelector(SELF_CHECKS)) return;
				for (const answer of root.querySelectorAll("textarea[aria-describedby]")) {
					const needsScript = doc.getElementById(answer.getAttribute("aria-describedby") ?? "");
					if (needsScript) needsScript.hidden = true;
					answer.setAttribute("aria-describedby", notice.id);
				}
			});
		}
		if (changes.length) keepPlace(doc, view, () => changes.forEach((change) => change()));
		if (watching || !roots.size) return;
		watching = true;
		new view.MutationObserver(update).observe(doc.body, { childList: true, subtree: true });
	};

	const settle = (script: string, lost: boolean) => {
		view.clearTimeout(timers.get(script));
		timers.delete(script);
		if (lost ? missing.has(script) : !missing.delete(script)) return;
		if (lost) missing.add(script);
		update();
	};
	const wait = (script: string, arrived: () => boolean = () => false) =>
		timers.set(
			script,
			view.setTimeout(() => {
				if (!arrived()) settle(script, true);
			}, WAIT_MS),
		);

	view.addEventListener(
		"error",
		(event) => {
			if (!(event.target instanceof view.HTMLScriptElement)) return;
			const [, script] =
				/(?:^|\/)(island-loader|scorm-support|host-)[^/]*$/.exec(event.target.src) ?? [];
			if (script) settle(script === "island-loader" ? "loader" : "host", true);
		},
		true,
	);
	view.addEventListener("praxity:host-failed", () => settle("host", true));
	view.addEventListener("praxity:runtime-ready", () => settle("host", false));
	view.addEventListener("praxity:island-script", (event) => {
		const { name, status } = (event as CustomEvent<IslandScriptReport>).detail;
		settle("loader", false);
		if (status === "asked") wait(name);
		else settle(name, status === "failed");
	});

	const parsed = () => {
		if (doc.readyState === "loading") return;
		doc.removeEventListener("readystatechange", parsed);
		if (
			hasScript("self-check-lifetime") &&
			!view.__praxitySelfCheckDocument &&
			doc.querySelector(SELF_CHECKS)
		)
			missing.add("lifetime");
		if (hasScript("island-loader"))
			wait("loader", () => doc.documentElement.classList.contains("praxity-js-loaded"));
		if (hasScript("host-")) wait("host");
		update();
	};
	doc.addEventListener("readystatechange", parsed);
	parsed();
}

function keepPlace(doc: Document, view: Window & typeof globalThis, change: () => void): void {
	if (view.CSS?.supports?.("overflow-anchor", "auto")) {
		change();
		return;
	}
	const inView = (node: Element) => {
		const { top, bottom } = node.getBoundingClientRect();
		return bottom > 0 && top < view.innerHeight;
	};
	const focused = doc.activeElement?.closest("[data-block-id]");
	const place =
		focused && inView(focused)
			? focused
			: [...doc.querySelectorAll("[data-block-id]")].find(
					(block) => !block.querySelector("[data-block-id]") && inView(block),
				);
	const before = place?.getBoundingClientRect().top ?? 0;
	change();
	const moved = (place?.getBoundingClientRect().top ?? 0) - before;
	if (!moved) return;
	let scroller = place?.parentElement;
	while (scroller && !/auto|scroll/.test(view.getComputedStyle(scroller).overflowY))
		scroller = scroller.parentElement;
	(scroller ?? doc.scrollingElement)?.scrollBy({ top: moved, behavior: "instant" });
}
