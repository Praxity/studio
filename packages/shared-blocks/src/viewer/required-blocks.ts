import {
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

export interface RequiredBlocksResult {
	valid: boolean;
	firstIncomplete: HTMLElement | null;
	blockType: string | null;
}

export function getActiveRequiredValidationBlock(): HTMLElement | null {
	return _activeRequiredValidationBlock;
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

export function checkRequiredBlocks(): RequiredBlocksResult {
	if (typeof document === "undefined")
		return { valid: true, firstIncomplete: null, blockType: null };
	const requiredEls = document.querySelectorAll('[data-required="true"]');
	for (let i = 0; i < requiredEls.length; i++) {
		const el = requiredEls[i] as HTMLElement;
		if (el.closest("[hidden]")) continue;
		const blockType = el.getAttribute("data-block-type") ?? null;
		if (!isRequiredBlockComplete(el)) {
			return { valid: false, firstIncomplete: el, blockType };
		}
	}
	return { valid: true, firstIncomplete: null, blockType: null };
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
	return root.querySelector<HTMLElement>(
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
