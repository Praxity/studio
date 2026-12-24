import { resolveLocale } from "@praxity/shared-blocks/i18n/locale";
import { savedAnswerStrings } from "@praxity/shared-blocks/i18n/self-check-host-strings";
import { PAGE_SCRIPT, SCRIPT_WAIT_MS } from "./page-scripts";

export const LOADING_NOTICE_MS = 1_200;
const ROOTS = {
	selfCheck: "[data-self-check]",
	writeDistractors: "[data-write-distractors]",
} as const;
const PRIVACY_SCRIPT = /(?:^|\/)privacy-bootstrap[^/]*$/;
export type AnswerActivity = keyof typeof ROOTS;
const ACTIVITIES = Object.keys(ROOTS) as AnswerActivity[];

function refusal() {
	let refuse = () => {};
	const refused = new Promise<never>((_, reject) => {
		refuse = () => reject(new Error("EANSWERDETACHED"));
	});
	refused.catch(() => {});
	return { refused, refuse };
}

export function createAnswerLock(doc: Document, view: Window & typeof globalThis) {
	const locked = new Set<AnswerActivity>();
	const detached = new Set<AnswerActivity>();
	const opened = new Set<HTMLElement>();
	const refusals = { selfCheck: refusal(), writeDistractors: refusal() };
	const roots = (activity: AnswerActivity) => [
		...doc.querySelectorAll<HTMLElement>(ROOTS[activity]),
	];
	const closed = (activity: AnswerActivity) =>
		locked.has(activity) ? roots(activity).filter((root) => !opened.has(root)) : [];
	const field = (root: HTMLElement) => root.querySelector("textarea");
	const line = (root: HTMLElement) => root.querySelector<HTMLElement>("[data-saved-answer]");
	let slow = false,
		failed = false;
	const [visit] = view.performance.getEntriesByType?.("navigation") ?? [];
	let returning = (visit as PerformanceNavigationTiming | undefined)?.type === "back_forward";
	let loadingTimer: number | undefined, unlockTimer: number | undefined;

	const region = () =>
		doc.getElementById("praxity-live-region") ?? doc.getElementById("deck-announcement");
	const show = (root: HTMLElement, notice: HTMLElement, status: "loading" | "unavailable") => {
		const id = root.dataset.selfCheckId ?? root.dataset.distractorId ?? "";
		const policy = JSON.parse(doc.getElementById("praxity-host-config")?.textContent || "{}")
			.blockStatePolicy?.[id];
		const failed = status === "unavailable";
		notice.dataset.savedAnswer = status;
		notice.className = failed ? "praxity-text-error" : "praxity-assessment-choice-hint";
		notice.textContent =
			savedAnswerStrings[resolveLocale(root.lang)][
				failed && policy !== "lms" ? "unavailableDevice" : status
			];
		const live = region();
		if (live && live.textContent !== notice.textContent) live.textContent = notice.textContent;
	};
	const notify = (root: HTMLElement, status?: "loading" | "unavailable") => {
		const answer = field(root);
		let notice = line(root);
		if (!answer || (!status && !notice)) return;
		const described = new Set((answer.getAttribute("aria-describedby") ?? "").split(/\s+/));
		described.delete("");
		if (!status) {
			described.delete(notice?.id ?? "");
			notice?.remove();
		} else {
			if (!notice) {
				notice = doc.createElement("p");
				notice.id = `${answer.id}-saved-answer`;
				answer.after(notice);
			}
			described.add(notice.id);
			if (notice.dataset.savedAnswer !== status) show(root, notice, status);
		}
		if (described.size) answer.setAttribute("aria-describedby", [...described].join(" "));
		else answer.removeAttribute("aria-describedby");
	};
	const sweep = () => {
		for (const activity of locked)
			for (const root of closed(activity)) {
				const answer = field(root);
				if (answer && !returning) answer.readOnly = true;
				if (slow) notify(root, "loading");
			}
	};
	const settle = () => {
		if (locked.size) return;
		view.clearTimeout(loadingTimer);
		view.clearTimeout(unlockTimer);
		slow = false;
	};
	const open = (activity: AnswerActivity, boxes = closed(activity), message?: string) => {
		if (!locked.has(activity)) return;
		let announcement: string | undefined,
			checking = false;
		const live = region();
		for (const root of boxes) {
			if (opened.has(root)) continue;
			opened.add(root);
			const answer = field(root);
			const strings = savedAnswerStrings[resolveLocale(root.lang)];
			if (answer) answer.readOnly = false;
			checking ||= live?.textContent === strings.loading;
			if (doc.activeElement === answer && line(root)) announcement = message ?? strings.ready;
			notify(root);
		}
		const done = checking && !doc.querySelector('[data-saved-answer="loading"]');
		if (live && (announcement !== undefined || done)) live.textContent = announcement ?? "";
		if (!closed(activity).length) locked.delete(activity);
		settle();
	};
	const detach = (activity: AnswerActivity) => {
		const boxes = closed(activity);
		if (!boxes.length) return;
		detached.add(activity);
		refusals[activity].refuse();
		open(activity);
		for (const root of boxes) notify(root, "unavailable");
	};
	const detachAll = () => {
		if (doc.readyState === "loading") {
			failed = true;
			return;
		}
		for (const activity of ACTIVITIES) detach(activity);
	};
	const limit = () => {
		if (locked.size) unlockTimer = view.setTimeout(detachAll, SCRIPT_WAIT_MS);
	};
	const lock = () => {
		const idle = !locked.size;
		opened.clear();
		for (const activity of ACTIVITIES)
			if (!detached.has(activity) && (doc.readyState === "loading" || roots(activity).length))
				locked.add(activity);
		sweep();
		if (!idle || !locked.size) return;
		loadingTimer = view.setTimeout(() => {
			slow = true;
			sweep();
		}, LOADING_NOTICE_MS);
		if (doc.readyState !== "loading") limit();
	};
	const returned = () => {
		returning = false;
		sweep();
	};
	const parsing = new view.MutationObserver(sweep);
	const parsed = () => {
		if (doc.readyState === "loading") return;
		doc.removeEventListener("readystatechange", parsed);
		parsing.disconnect();
		sweep();
		for (const activity of [...locked]) if (!roots(activity).length) open(activity);
		if (failed) detachAll();
		else limit();
	};
	if (doc.readyState === "loading") {
		parsing.observe(doc, { childList: true, subtree: true });
		doc.addEventListener("readystatechange", parsed);
	}
	const scriptFailed = (event: Event) => {
		if (
			event.target instanceof view.HTMLScriptElement &&
			(PAGE_SCRIPT.test(event.target.src) || PRIVACY_SCRIPT.test(event.target.src))
		)
			detachAll();
	};
	view.addEventListener("pageshow", returned, { once: true });
	doc.addEventListener("error", scriptFailed, true);
	view.addEventListener("praxity:host-failed", detachAll);

	return {
		lock,
		open,
		detach,
		closed: (activity: AnswerActivity, root: HTMLElement) => closed(activity).includes(root),
		detached: (activity: AnswerActivity) => refusals[activity].refused,
		retry(activity: AnswerActivity) {
			if (detached.delete(activity)) refusals[activity] = refusal();
		},
		enter(target: Element) {
			for (const activity of locked)
				for (const root of closed(activity)) {
					const answer = field(root);
					if (target !== answer) continue;
					answer.readOnly = true;
					const notice = line(root);
					if (notice) notice.dataset.savedAnswer = "";
					notify(root, "loading");
				}
		},
		unavailable(root: HTMLElement, failed: boolean) {
			const live = region(),
				text = line(root)?.textContent;
			notify(root, failed ? "unavailable" : undefined);
			if (failed || !live || live.textContent !== text) return;
			const box = doc.activeElement?.closest<HTMLElement>(Object.values(ROOTS).join());
			const next =
				(box ? line(box) : doc.querySelector('[data-saved-answer="unavailable"]'))?.textContent ??
				"";
			if (next !== text) live.textContent = next;
		},
		dispose() {
			for (const activity of [...locked]) open(activity);
			parsing.disconnect();
			view.removeEventListener("pageshow", returned);
			doc.removeEventListener("readystatechange", parsed);
			doc.removeEventListener("error", scriptFailed, true);
			view.removeEventListener("praxity:host-failed", detachAll);
		},
	};
}
