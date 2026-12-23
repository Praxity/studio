import type { LearnerBlockStateRuntime } from "@praxity/shared-blocks/learner-block-state";
import {
	createSelfCheckMutationObserver,
	observeSelfCheckLifetime,
	requestSelfCheckFrame,
	selfCheckEpochTicket,
} from "@praxity/shared-blocks/self-check-consumers";

import { privatePracticeState } from "../private-practice-scope";

export function installPrivateChoiceNotices(doc: Document) {
	const win = doc.defaultView;
	if (!win) return () => {};
	const activities = [...doc.querySelectorAll<HTMLElement>('[data-island="assessment"]')]
		.filter((root) => root.querySelector("[data-practice-mode]"))
		.map((root) => {
			const block = JSON.parse(root.dataset.blockJson ?? "{}");
			const node = (name: string) => {
				const element = root.querySelector<HTMLElement>(`[data-practice-${name}]`);
				if (!element) throw new Error("EPRIVATECHOICEMARKUP");
				return element;
			};
			return {
				root,
				id: block.id as string,
				mode: node("mode"),
				shared: node("shared"),
				identified: node("identified"),
				restoring: node("restoring"),
				failure: node("save"),
				status: node("status"),
				provider: undefined as LearnerBlockStateRuntime | undefined,
				announced: false,
				deliberate: false,
			};
		});
	const update = (id?: string, announce = false) => {
		const provider = win.__praxityBlockState as LearnerBlockStateRuntime | undefined;
		for (const activity of activities) {
			if (id && activity.id !== id) continue;
			const { root, mode, shared, identified, restoring, failure, status } = activity;
			const actions = root.querySelector(".praxity-assessment-actions");
			if (!actions) continue;
			if (activity.provider !== provider) {
				activity.provider = provider;
				activity.announced = activity.deliberate = false;
				status.textContent = "";
			}
			if (announce) activity.deliberate = true;
			if (
				actions.nextElementSibling !== mode ||
				mode.nextElementSibling !== restoring ||
				restoring.nextElementSibling !== failure ||
				failure.nextElementSibling !== status
			)
				actions.after(mode, restoring, failure, status);
			const state = privatePracticeState(provider, activity.id);
			const { identified: scoped, viewOnly } = state;
			const lost = !provider && doc.documentElement.dataset.praxityLearnerState === "failed";
			const pending = state.pending && !lost,
				failed = state.failed || lost;
			mode.hidden = viewOnly;
			shared.hidden = pending || scoped;
			identified.hidden = pending || !scoped;
			restoring.hidden = !pending;
			failure.hidden = !failed;
			if (!pending && !failed) {
				activity.announced = activity.deliberate = false;
				if (status.textContent) status.textContent = "";
			}
			if (failed && activity.deliberate && !activity.announced) {
				status.textContent = failure.textContent;
				activity.announced = true;
			}
		}
	};
	if (!activities.length) return update;
	for (const { root, id } of activities) {
		const deliberate = (event: Event) => {
			const target = event.target as Element | null;
			if (event.type === "input") {
				if (!target?.matches('input[type="radio"]')) return;
			} else {
				const action = target?.closest("[data-assessment-submit], [data-assessment-retry]");
				if (
					!action ||
					(action.hasAttribute("data-assessment-submit") && !root.querySelector("input:checked"))
				)
					return;
			}
			requestSelfCheckFrame(() => update(id, true), selfCheckEpochTicket(doc));
		};
		root.addEventListener("input", deliberate);
		root.addEventListener("click", deliberate);
	}
	observeSelfCheckLifetime((current) => {
		const observer = createSelfCheckMutationObserver(current, () => update());
		for (const { root } of activities) observer.observe(root, { childList: true, subtree: true });
		update();
		return () => observer.disconnect();
	}, doc);
	for (const type of ["praxity:runtime-ready", "praxity:host-failed"])
		win.addEventListener(type, () => {
			requestSelfCheckFrame(() => update(), selfCheckEpochTicket(doc));
		});
	update();
	return update;
}
