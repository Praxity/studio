import { hiddenByLogic } from "@praxity/shared-blocks/logic/block-element";

declare global {
	interface Window {
		__praxityEarlyAnswers?: ReturnType<typeof installEarlyAnswers>;
	}
}

const ACTIVITIES =
	':is([data-island="checklist"], [data-island="rating"], [data-island="signature"])';
const ENHANCED =
	":is([data-checklist-enhanced], [data-rating-enhanced], [data-signature-enhanced])";
const TYPED = ':is([type="range"], [type="text"])';

export function installEarlyAnswers(doc: Document, view: Window & typeof globalThis) {
	const answers = new Map<HTMLElement, [HTMLInputElement, string]>();
	const record = ({ currentTarget }: Event) => {
		const input = currentTarget as HTMLInputElement;
		const root = input.closest<HTMLElement>(ACTIVITIES);
		if (!root) return;
		view.__praxitySelfCheckDocument?.sync();
		const box = input.type === "checkbox";
		const key = box ? input : root;
		if (root.matches(ENHANCED) || !(box ? input.checked : input.value)) answers.delete(key);
		else answers.set(key, [input, input.value]);
	};
	const watch = (input: HTMLInputElement) =>
		input.addEventListener(input.matches(TYPED) ? "input" : "click", record);
	const reach = ({ target }: Event) => {
		if (!(target instanceof view.Element) || !target.closest(ACTIVITIES)) return;
		const control = target.closest("label")?.control ?? target;
		if (control instanceof view.HTMLInputElement) watch(control);
	};
	const parsed = () => {
		const unproven = "mozInnerScreenX" in view ? TYPED : '[type="text"]';
		for (const input of doc.querySelectorAll<HTMLInputElement>(
			`${ACTIVITIES} input:not(${unproven})`,
		))
			watch(input);
	};
	doc.addEventListener("focusin", reach, true);
	doc.addEventListener("pointerdown", reach, true);
	if (doc.readyState === "loading")
		doc.addEventListener("readystatechange", parsed, { once: true });
	else parsed();
	let frame = 0;
	const early = {
		answers,
		enter(current: () => boolean) {
			if (!current()) return;
			view.cancelAnimationFrame(frame);
			frame = view.requestAnimationFrame(() => {
				if (!current()) return;
				for (const [key, [input, value]] of answers) {
					const root = input.closest<HTMLElement>(ENHANCED);
					if (!root) continue;
					answers.delete(key);
					if (hiddenByLogic(root, doc.documentElement)) continue;
					if (!input.matches(TYPED)) {
						if (input.checked) continue;
						input.click();
					} else {
						if (input.type === "range") input.value = value;
						else if (root.dataset.signed === "true" || input.value !== value) continue;
						input.dispatchEvent(new view.Event("input", { bubbles: true }));
					}
					early.enter(current);
					return;
				}
			});
		},
	};
	view.__praxityEarlyAnswers = early;
	return early;
}
