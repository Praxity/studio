import { loadNoticeStrings } from "@praxity/shared-blocks/i18n/load-notice-strings";
import { resolveLocale } from "@praxity/shared-blocks/i18n/locale";
import { saveRefusedStrings } from "@praxity/shared-blocks/i18n/save-refused-strings";
import { NOTICE, PAGE_NAV_SKIP } from "./components/page-end-notice";
import { PAGE_SCRIPT, SCRIPT_WAIT_MS } from "./page-scripts";
import { showTabsText } from "./tabs-text";

const ANSWERS = ["assessment", "assessmentGroup", "rating", "checklist", "signature"]
	.map((name) => `[data-island="${name}"]`)
	.join();
const SELF_CHECKS = "[data-self-check],[data-write-distractors]";
const WAITS_FOR_SELF_CHECK = "data-self-check-dependencies";
const UNOPENED_TABS =
	'[data-island="tabs"]:not([data-hydrated]) > .praxity-tabs-static > .praxity-tabs-list';
const QUESTIONS = '[data-island="assessment"],[data-island="assessmentGroup"]';
const ANNOUNCE_AFTER_MS = 100;
const PAGE_SCRIPTS = ["loader", "host", "logic", "lifetime"];

export type IslandScriptReport = { name: string; status: "asked" | "arrived" | "failed" };

export function installLoadNotice(doc: Document, view: Window & typeof globalThis): void {
	const missing = new Set<string>();
	const timers = new Map<string, number>();
	let announced = "";
	let watching = false;
	let hostStopped = false;
	let hostReady = false;
	let saveRefused = false;
	let refusedOnArrival = false;
	let refusalAnnounced = false;

	const hasScript = (name: string) => doc.querySelector(`script[src*="${name}"]`) !== null;
	const block = (node: Element) => node.closest<HTMLElement>("[data-block-id]") ?? node;

	const affected = () => {
		const everywhere = PAGE_SCRIPTS.some((script) => missing.has(script));
		const roots = new Set<Element>();
		for (const activity of doc.querySelectorAll<HTMLElement>(ANSWERS)) {
			const { island = "", assessmentGroup } = activity.dataset;
			if (!everywhere && !missing.has(island)) continue;
			const group = assessmentGroup ? doc.getElementById(`block-${assessmentGroup}`) : null;
			roots.add(group ?? activity);
		}
		if (missing.has("lifetime"))
			for (const activity of doc.querySelectorAll(SELF_CHECKS)) roots.add(block(activity));
		const pageEnd = doc.querySelector(PAGE_NAV_SKIP);
		if (
			pageEnd &&
			["selfCheck", "loader", "host", "lifetime"].some((script) => missing.has(script)) &&
			doc.documentElement.hasAttribute(WAITS_FOR_SELF_CHECK) &&
			!doc.querySelector("[data-self-check]")
		)
			roots.add(pageEnd);
		return roots;
	};
	const unopenedTabs = () => {
		const waitsForHost =
			view.__praxitySelfCheckDocument ||
			doc.documentElement.dataset.praxityLearnerState === "pending";
		return missing.has("tabs") ||
			missing.has("loader") ||
			(missing.has("lifetime") && doc.querySelector("[data-self-check]")) ||
			(waitsForHost && (hostStopped || missing.has("host")))
			? [...doc.querySelectorAll(UNOPENED_TABS)]
			: [];
	};
	const textFor = (root: Element) => {
		const locale = resolveLocale(root.closest<HTMLElement>("[lang]")?.lang ?? "en");
		return { locale, text: loadNoticeStrings[locale] };
	};

	const region = () =>
		doc.getElementById("praxity-live-region") ?? doc.getElementById("deck-announcement");
	const announce = (text: string) => {
		view.setTimeout(() => {
			const live = region();
			if (announced || !live || !missing.size) return;
			announced = text;
			const ownMessage =
				doc.activeElement?.closest(SELF_CHECKS)?.querySelector("[data-saved-answer]") ??
				[...doc.querySelectorAll('[data-saved-answer="unavailable"]')].find(
					(line) => !line.closest("[hidden]"),
				);
			if (!ownMessage) live.textContent = text;
		});
	};

	const questionTellsRefusal = () =>
		!refusedOnArrival &&
		[...doc.querySelectorAll(QUESTIONS)].some(
			(question) =>
				question.hasAttribute("data-hydrated") &&
				!question.closest("[hidden],[inert]:not(#main-content)"),
		);
	const showRefusal = () => {
		const locale = resolveLocale(doc.documentElement.lang);
		const text = saveRefusedStrings[locale];
		const slides = doc.querySelector(".deck-workspace");
		const rating = doc.activeElement?.closest('[data-island="rating"]');
		const notice = doc.createElement("p");
		notice.className = `${!slides && rating ? "praxity-load-notice" : "praxity-resume-summary"} praxity-text-error`;
		notice.dataset.saveNotice = "";
		notice.lang = locale;
		notice.textContent = text;
		const place = slides ?? rating;
		if (place) place.before(notice);
		else doc.getElementById("main-content")?.prepend(notice);
		if (refusalAnnounced) return;
		refusalAnnounced = true;
		view.setTimeout(() => {
			const live = region();
			if (live) live.textContent = text;
		}, ANNOUNCE_AFTER_MS);
	};

	const update = () => {
		if (doc.readyState === "loading") return;
		const roots = affected();
		const changes = unopenedTabs().map((list) => () => showTabsText(list));
		for (const notice of doc.querySelectorAll(NOTICE))
			if (!notice.nextElementSibling || !roots.has(notice.nextElementSibling))
				changes.push(() => notice.remove());
		for (const root of roots) {
			if (root.previousElementSibling?.matches(NOTICE)) continue;
			const { locale, text } = textFor(root);
			changes.push(() => {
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
		const refusal = doc.querySelector("[data-save-notice]");
		const tellsRefusal = saveRefused && !questionTellsRefusal();
		if (refusal && !tellsRefusal) changes.push(() => refusal.remove());
		if (!refusal && tellsRefusal) changes.push(showRefusal);
		if (changes.length) keepPlace(doc, view, () => changes.forEach((change) => change()));
		const visible = announced ? undefined : [...roots].find((root) => !root.closest("[hidden]"));
		if (visible) announce(textFor(visible).text);
		if (!roots.size) {
			const live = region();
			if (announced && live?.textContent === announced) live.textContent = "";
		}
		if (watching || !(roots.size || saveRefused)) return;
		watching = true;
		new view.MutationObserver(update).observe(doc.body, {
			childList: true,
			subtree: true,
			attributeFilter: ["hidden", "inert"],
		});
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
			}, SCRIPT_WAIT_MS),
		);

	view.addEventListener(
		"error",
		(event) => {
			if (!(event.target instanceof view.HTMLScriptElement)) return;
			const [, script] = PAGE_SCRIPT.exec(event.target.src) ?? [];
			if (script) settle(script === "island-loader" ? "loader" : "host", true);
		},
		true,
	);
	view.addEventListener("praxity:host-failed", (event) => {
		if ((event as CustomEvent<{ sessionOpen: boolean }>).detail.sessionOpen) settle("host", true);
		else {
			view.clearTimeout(timers.get("host"));
			hostStopped = true;
			update();
		}
	});
	view.addEventListener("praxity:scorm-session-ended", () => {
		refusedOnArrival ||= hostStopped || !hostReady;
		saveRefused = true;
		update();
	});
	view.addEventListener("praxity:runtime-ready", () => {
		hostReady = true;
		settle("host", false);
	});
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
			(doc.querySelector(SELF_CHECKS) || doc.documentElement.hasAttribute(WAITS_FOR_SELF_CHECK))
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
	while (
		scroller &&
		scroller !== doc.body &&
		!/auto|scroll/.test(view.getComputedStyle(scroller).overflowY)
	)
		scroller = scroller.parentElement;
	(scroller === doc.body ? doc.scrollingElement : scroller)?.scrollBy({
		top: moved,
		behavior: "instant",
	});
}
