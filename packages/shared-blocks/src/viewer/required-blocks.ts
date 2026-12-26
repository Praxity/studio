import {
	requestSelfCheckFrame,
	selfCheckConsumers,
	selfCheckEpochTicket,
	setSelfCheckTimeout,
} from "../self-check-consumers";
import { scrollElementIntoView } from "./scroll-into-view";

let _reqMsgCounter = 0;
let _activeRequiredValidationBlock: HTMLElement | null = null;
let _highlightTimer: ReturnType<typeof setSelfCheckTimeout> | undefined;
let _ownedAria:
	| {
			element: HTMLElement;
			invalid: string | null;
			messageId: string;
			required: string | null;
	  }
	| undefined;

const REQUIRED_MESSAGES: Record<string, string> = {
	assessment: "Please attempt this question",
	checklist: "Please complete this checklist",
	rating: "Please provide a rating",
	signature: "Please sign above",
	card: "Please review these cards",
};

const ACTIVITY_TYPES = ["assessment", "checklist", "rating", "selfCheck", "signature"];
const RECHECK_EVENTS = [
	"praxity:assessment-group-complete",
	"praxity:block-interaction",
	"praxity:visibility-change",
];

export interface RequiredBlocksResult {
	valid: boolean;
	firstIncomplete: HTMLElement | null;
	blockType: string | null;
}

function hasAttrTrue(el: HTMLElement, attr: string): boolean {
	if (el.getAttribute(attr) === "true") return true;
	return el.querySelector(`[${attr}="true"]:not([data-flipped-count="0"])`) !== null;
}

function hasCardToTurn(cards: HTMLElement): boolean {
	return [...cards.querySelectorAll('[data-card-item][data-flippable="true"]')].some(
		(card) => card.closest("[data-card-root]") === cards,
	);
}

export function isRequiredBlockComplete(el: HTMLElement): boolean {
	const cards =
		el.dataset.blockType === "card" ? el.querySelector<HTMLElement>("[data-card-root]") : null;
	if (cards) return cards.dataset.completed === "true" || !hasCardToTurn(cards);
	const selfChecks = [...el.querySelectorAll<HTMLElement>("[data-self-check]")];
	const selfCheckIds =
		el.dataset.blockType === "selfCheck"
			? [el.dataset.blockId ?? selfChecks[0]?.dataset.selfCheckId ?? ""]
			: selfChecks
					.filter((check) => !check.closest("[hidden]"))
					.map((check) => check.dataset.selfCheckId ?? "");
	if (selfCheckIds.length)
		return selfCheckIds.every((id) => {
			const activity = selfCheckConsumers(el.ownerDocument)?.read(id);
			return activity?.ready === true && activity.available && activity.completed;
		});
	if (
		hasAttrTrue(el, "data-completed") ||
		hasAttrTrue(el, "data-signed") ||
		hasAttrTrue(el, "data-paid")
	) {
		return true;
	}
	const minRequired = el.getAttribute("data-required-min");
	if (!minRequired) return false;
	const min = Number(minRequired);
	const blockType = el.getAttribute("data-block-type");
	if (blockType === "checklist") {
		return el.querySelectorAll("[data-checklist-item][data-checked]").length >= min;
	}
	return false;
}

function isActivity(el: HTMLElement): boolean {
	const type = el.dataset.blockType ?? "";
	if (type !== "card") return ACTIVITY_TYPES.includes(type);
	const cards = el.querySelector<HTMLElement>("[data-card-root]");
	return cards !== null && hasCardToTurn(cards);
}

function hiddenByRule(el: Element, container: HTMLElement): boolean {
	const block = el.closest<HTMLElement>("[data-block-type]");
	if (!block || block === container) return false;
	if (window.__praxityLogicEngine?.isHidden?.(String(block.dataset.blockId))) return true;
	return block.parentElement !== null && hiddenByRule(block.parentElement, container);
}

function rulesHideEveryActivity(container: HTMLElement): boolean {
	if (isActivity(container)) return false;
	const blocks =
		container.dataset.blockType === "assessmentGroup"
			? document.querySelectorAll<HTMLElement>(
					`[data-assessment-group="${CSS.escape(String(container.dataset.blockId))}"]`,
				)
			: container.querySelectorAll<HTMLElement>("[data-block-type]");
	const activities = [...blocks].filter(isActivity);
	return activities.length > 0 && activities.every((el) => hiddenByRule(el, container));
}

function rulesHideWhatIsUnfinished(group: HTMLElement): boolean {
	const unfinished = group.dataset.unfinished?.split(" ").filter(Boolean) ?? [];
	return (
		unfinished.length > 0 &&
		unfinished.every((id) => window.__praxityLogicEngine?.isHidden?.(id) === true)
	);
}

function holdsNext(el: HTMLElement): boolean {
	return (
		el.dataset.required === "true" &&
		!el.closest("[hidden]") &&
		!isRequiredBlockComplete(el) &&
		!rulesHideEveryActivity(el) &&
		!rulesHideWhatIsUnfinished(el)
	);
}

export function checkRequiredBlocks(): RequiredBlocksResult {
	if (typeof document === "undefined")
		return { valid: true, firstIncomplete: null, blockType: null };
	const firstIncomplete =
		[...document.querySelectorAll<HTMLElement>('[data-required="true"]')].find(holdsNext) ?? null;
	return {
		valid: !firstIncomplete,
		firstIncomplete,
		blockType: firstIncomplete?.getAttribute("data-block-type") ?? null,
	};
}

function recheckRequiredValidation(): void {
	const recheck = () => {
		const block = _activeRequiredValidationBlock;
		if (block && !(block.isConnected && holdsNext(block))) clearRequiredValidation();
	};
	recheck();
	requestSelfCheckFrame(recheck, selfCheckEpochTicket());
}

export function clearRequiredValidation(): void {
	if (typeof document === "undefined") return;
	clearTimeout(_highlightTimer);
	_highlightTimer = undefined;
	if (_ownedAria) {
		for (const [attribute, value] of [
			["aria-invalid", _ownedAria.invalid],
			["aria-required", _ownedAria.required],
		] as const) {
			if (value === "true") continue;
			if (value === null) _ownedAria.element.removeAttribute(attribute);
			else _ownedAria.element.setAttribute(attribute, value);
		}
		const describedBy = (_ownedAria.element.getAttribute("aria-describedby") ?? "")
			.split(/\s+/)
			.filter((id) => id && id !== _ownedAria?.messageId);
		if (describedBy.length > 0) {
			_ownedAria.element.setAttribute("aria-describedby", describedBy.join(" "));
		} else {
			_ownedAria.element.removeAttribute("aria-describedby");
		}
		_ownedAria.element.removeAttribute("data-required-validation-target");
		_ownedAria = undefined;
	}
	_activeRequiredValidationBlock = null;
	for (const event of RECHECK_EVENTS)
		document.removeEventListener(event, recheckRequiredValidation);
	for (const el of document.querySelectorAll(".praxity-required-message")) {
		el.remove();
	}
	for (const el of document.querySelectorAll("[data-required-highlight]")) {
		el.removeAttribute("data-required-highlight");
	}
	for (const el of document.querySelectorAll('[data-required-validation-target="true"]')) {
		el.removeAttribute("data-required-validation-target");
	}
}

function findFirstInvalidTarget(root: HTMLElement): HTMLElement | null {
	const controls = root.querySelectorAll<HTMLElement>(
		[
			'input:not([type="hidden"]):not([disabled])',
			"select:not([disabled])",
			"textarea:not([disabled])",
			'button:not([disabled]):not([aria-disabled="true"])',
			'[role="radio"][tabindex]',
			'[role="checkbox"][tabindex]',
			'[role="combobox"]',
			'[tabindex]:not([tabindex="-1"])',
		].join(", "),
	);
	return [...controls].find((control) => !hiddenByRule(control, root)) ?? null;
}

function showActivity(block: HTMLElement): HTMLElement | null {
	const hiddenAround = (node: Element | null) => node?.closest('[aria-hidden="true"]');
	let container: Element | null = block.parentElement;
	if (!hiddenAround(container)) return null;
	if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
	let turnButton: HTMLElement | null = null;
	while (hiddenAround(container)) {
		container?.dispatchEvent(
			new CustomEvent("praxity:narration-reveal", { bubbles: true, detail: { keepTurned: true } }),
		);
		const section = hiddenAround(container);
		if (!section) break;
		if (section.matches('[data-card-side="back"]'))
			turnButton = document.querySelector(`[aria-controls="${CSS.escape(section.id)}"]`);
		container = container === section ? section.parentElement : section;
	}
	for (const reveal of document.querySelectorAll("[data-content-reveal]"))
		for (const animation of reveal.getAnimations?.() ?? []) animation.finish();
	return turnButton;
}

export function showRequiredValidation(): boolean {
	clearRequiredValidation();
	const result = checkRequiredBlocks();
	if (result.valid || !result.firstIncomplete) return false;
	const turnButton = showActivity(result.firstIncomplete);

	const message =
		REQUIRED_MESSAGES[result.blockType ?? ""] ??
		result.firstIncomplete.querySelector<HTMLElement>("[data-self-check]")?.dataset
			.selfCheckIncomplete ??
		"Please complete this activity";
	const msgEl = document.createElement("div");
	msgEl.className = "praxity-required-message";
	msgEl.setAttribute("role", "alert");
	msgEl.textContent = message;
	const msgId = `praxity-required-msg-${++_reqMsgCounter}`;
	msgEl.id = msgId;
	const invalidTarget =
		turnButton ?? findFirstInvalidTarget(result.firstIncomplete) ?? result.firstIncomplete;
	_ownedAria = {
		element: invalidTarget,
		invalid: invalidTarget.getAttribute("aria-invalid"),
		messageId: msgId,
		required: invalidTarget.getAttribute("aria-required"),
	};
	if (!turnButton) {
		invalidTarget.setAttribute("aria-invalid", "true");
		invalidTarget.setAttribute("aria-required", "true");
	}
	invalidTarget.setAttribute(
		"aria-describedby",
		[...new Set([...(invalidTarget.getAttribute("aria-describedby")?.split(/\s+/) ?? []), msgId])]
			.filter(Boolean)
			.join(" "),
	);
	invalidTarget.setAttribute("data-required-validation-target", "true");
	(turnButton ?? result.firstIncomplete).after(msgEl);

	_activeRequiredValidationBlock = result.firstIncomplete;
	for (const event of RECHECK_EVENTS) document.addEventListener(event, recheckRequiredValidation);
	result.firstIncomplete.setAttribute("data-required-highlight", "true");
	const validation = _ownedAria;
	const current = selfCheckEpochTicket();
	_highlightTimer = setSelfCheckTimeout(
		() => {
			if (_ownedAria !== validation || !current()) return;
			_highlightTimer = undefined;
			result.firstIncomplete?.removeAttribute("data-required-highlight");
		},
		2000,
		current,
	);

	scrollElementIntoView(invalidTarget, { block: "center" });
	if (!invalidTarget.matches("input, select, textarea, button, [tabindex], a")) {
		invalidTarget.setAttribute("tabindex", "-1");
	}
	invalidTarget.focus({ preventScroll: true });
	return true;
}
