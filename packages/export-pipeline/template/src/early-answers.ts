type EarlyAnswer = { value: string; current: () => boolean };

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
	const answers = new Map<HTMLElement, EarlyAnswer>();
	const record = ({ currentTarget }: Event) => {
		const input = currentTarget as HTMLInputElement;
		const root = input.closest<HTMLElement>(ACTIVITIES);
		if (!root || root.matches(ENHANCED)) return;
		const owner = view.__praxitySelfCheckDocument;
		owner?.sync();
		if (input.type === "checkbox" && !input.checked) answers.delete(input);
		else
			answers.set(input.type === "checkbox" ? input : root, {
				value: input.value,
				current: owner?.loadTicket() ?? (() => true),
			});
	};
	const watch = (input: HTMLInputElement) =>
		input.addEventListener(input.matches(TYPED) ? "input" : "click", record);
	const reach = ({ target }: Event) => {
		if (!(target instanceof view.Element) || !target.closest(ACTIVITIES)) return;
		const control = target.closest("label")?.control ?? target;
		if (control instanceof view.HTMLInputElement) watch(control);
	};
	const parsed = () => {
		const unproven = view.CSS?.supports?.("-moz-appearance", "none") ? TYPED : '[type="text"]';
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
	const early = {
		answers,
		take(key: HTMLElement, blockId: string) {
			const answer = answers.get(key);
			answers.delete(key);
			const provider = view.__praxityBlockState;
			const result = provider?.getSaveResult?.(blockId);
			const keepsNothing =
				!provider ||
				(result?.status === "saved" && result.destination === "memory") ||
				(result?.status === "not-saved" && result.code === "commit-refused");
			return !keepsNothing && answer?.current() ? answer : undefined;
		},
	};
	view.__praxityEarlyAnswers = early;
	return early;
}
