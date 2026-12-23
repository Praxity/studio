import type { CoursePreviewEvent, CoursePreviewIdentity } from "./course-preview-protocol";

type EventBody<T extends CoursePreviewEvent> = T extends unknown
	? Omit<T, "source" | "version" | keyof CoursePreviewIdentity>
	: never;
type CoursePreviewEventBody = EventBody<CoursePreviewEvent>;

const TABBABLE_SELECTOR = [
	"a[href]",
	"area[href]",
	"button:not([disabled])",
	"input:not([disabled]):not([type='hidden'])",
	"select:not([disabled])",
	"textarea:not([disabled])",
	"iframe",
	"[tabindex]:not([tabindex='-1'])",
	"[contenteditable]:not([contenteditable='false'])",
	"audio[controls]",
	"video[controls]",
	"summary",
].join(",");

export function tabbableElements(doc: Document): HTMLElement[] {
	const elements = [...doc.querySelectorAll<HTMLElement>(TABBABLE_SELECTOR)].filter((element) => {
		if (element.tabIndex < 0 || element.closest("[hidden],[inert],[aria-hidden='true']"))
			return false;
		const styles = doc.defaultView?.getComputedStyle(element);
		return (
			styles?.display !== "none" &&
			styles?.visibility !== "hidden" &&
			(typeof element.checkVisibility !== "function" || element.checkVisibility())
		);
	});
	return elements.filter((element) => {
		const radio = element.tagName === "INPUT" ? (element as HTMLInputElement) : null;
		if (radio?.type !== "radio" || !radio.name) {
			return true;
		}
		const group = elements.filter((candidate): candidate is HTMLInputElement => {
			if (candidate.tagName !== "INPUT") return false;
			const input = candidate as HTMLInputElement;
			return input.type === "radio" && input.name === radio.name && input.form === radio.form;
		});
		return radio === (group.find((candidate) => candidate.checked) ?? group[0]);
	});
}

export function frameEdgeFocus(win: Window): (edge: "first" | "last") => void {
	const doc = win.document;
	let browserStop = false;
	win.addEventListener("focus", () => {
		browserStop = false;
	});
	doc.addEventListener("focusin", () => {
		browserStop = true;
	});
	return (edge) => {
		if (browserStop && doc.activeElement !== doc.body) return;
		const tabbable = tabbableElements(doc);
		(edge === "first" ? tabbable[0] : tabbable.at(-1))?.focus();
	};
}

export function coursePreviewKeyEvent(
	event: KeyboardEvent,
	doc: Document,
): Extract<
	CoursePreviewEventBody,
	{ event: "escape" | "focus-boundary" | "author-bypass" }
> | null {
	if (event.key === "Escape") {
		return !event.defaultPrevented && !doc.fullscreenElement ? { event: "escape" } : null;
	}
	if (
		event.key === "Tab" &&
		!event.defaultPrevented &&
		!event.altKey &&
		!event.ctrlKey &&
		!event.metaKey
	) {
		const tabbable = tabbableElements(doc);
		const atBoundary = event.shiftKey
			? doc.activeElement === tabbable[0]
			: doc.activeElement === tabbable.at(-1);
		if (!atBoundary) return null;
		event.preventDefault();
		return { event: "focus-boundary", direction: event.shiftKey ? "backward" : "forward" };
	}
	if ((!event.ctrlKey && !event.metaKey) || event.altKey) return null;
	if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return null;
	const target = event.target as Element | null;
	if (
		typeof target?.closest === "function" &&
		target.closest("input,textarea,select,[contenteditable]:not([contenteditable='false'])")
	) {
		return null;
	}
	event.preventDefault();
	return { event: "author-bypass", direction: event.key === "ArrowLeft" ? "previous" : "next" };
}

export function renderLogicAnnotations(enabled: boolean, doc: Document = document): void {
	doc.querySelectorAll("[data-praxity-preview-logic]").forEach((node) => node.remove());
	if (!enabled) return;

	let config: Record<string, unknown> = {};
	try {
		config = JSON.parse(doc.getElementById("praxity-config")?.textContent ?? "{}") as Record<
			string,
			unknown
		>;
	} catch {
		return;
	}
	const logic = config.logic as { rules?: unknown } | undefined;
	if (!Array.isArray(logic?.rules)) return;
	const configuredStrings =
		config.strings && typeof config.strings === "object" && !Array.isArray(config.strings)
			? (config.strings as Record<string, unknown>)
			: {};
	const message = (key: string) =>
		typeof configuredStrings[key] === "string" ? configuredStrings[key] : "";
	const logicAuthoringOverlay = message("logicAuthoringOverlay");
	const logicCondition = message("logicCondition");
	const logicConditions = message("logicConditions");
	const logicAction = message("logicAction");
	const logicActions = message("logicActions");

	for (const candidate of logic.rules) {
		if (!candidate || typeof candidate !== "object") continue;
		const rule = candidate as Record<string, unknown>;
		if (typeof rule.blockId !== "string") continue;
		const root = doc.getElementById(`block-${rule.blockId}`);
		if (!root || root.querySelector("[data-praxity-preview-logic]")) continue;
		const conditions = rule.conditions as { rules?: unknown } | undefined;
		const conditionCount = Array.isArray(conditions?.rules) ? conditions.rules.length : 0;
		const actionCount = Array.isArray(rule.actions) ? rule.actions.length : 0;
		const note = doc.createElement("aside");
		note.className = "praxity-logic-overlay";
		note.dataset.praxityPreviewLogic = "";
		note.setAttribute("role", "note");
		note.setAttribute("aria-label", logicAuthoringOverlay);
		const icon = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
		icon.setAttribute("aria-hidden", "true");
		icon.setAttribute("viewBox", "0 0 24 24");
		icon.setAttribute("width", "20");
		icon.setAttribute("height", "20");
		icon.innerHTML =
			'<path d="M6 3v6m0 6v6m12-18v6m0 6v6M6 9h12M6 15h12" fill="none" stroke="currentColor" stroke-width="1.5"/>';
		const text = doc.createElement("span");
		const heading = doc.createElement("strong");
		heading.textContent = logicAuthoringOverlay;
		const summary = doc.createElement("span");
		summary.textContent = `${conditionCount} ${conditionCount === 1 ? logicCondition : logicConditions} → ${actionCount} ${actionCount === 1 ? logicAction : logicActions}`;
		text.append(heading, summary);
		note.append(icon, text);
		root.append(note);
	}
}
