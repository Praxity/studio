// @vitest-environment jsdom

import { readLesson } from "@praxity/grammar";
import { afterEach, expect, it } from "vitest";
import { initRatingEnhancements } from "../../template/src/islands/island-rating";
import { showTabsText } from "../../template/src/tabs-text";
import { renderPageContent } from "../html-gen";

afterEach(() => {
	delete window.__praxityBlockState;
	document.body.replaceChildren();
});

it.each([
	{ order: "before", restoredFirst: true },
	{ order: "after", restoredFirst: false },
])(
	"keeps an answer restored $order the text of its tab is shown, and saves the next one",
	({ restoredFirst }) => {
		const { errors, pages } = readLesson(
			"# Practice\n\n::: tabs\n:: First\nText.\n:: Second\n::: rating Rate it\n1. Low\n2. High\n:::\n:::\n",
		);
		expect(errors).toEqual([]);
		document.body.innerHTML = renderPageContent(
			{ id: "tabs", title: "Tabs", sourceLocale: "en", totalPages: 1, pages },
			pages[0],
			new Set(["tabs", "rating"]),
		);
		const saved: unknown[] = [];
		window.__praxityBlockState = {
			get: () => ({ value: 2 }),
			set: (_, state) => {
				saved.push(state);
			},
		};
		const show = () => showTabsText(document.querySelector(".praxity-tabs-list") as HTMLElement);
		if (!restoredFirst) show();
		const release = initRatingEnhancements();
		if (restoredFirst) show();
		const options = [...document.querySelectorAll<HTMLInputElement>("input[type=radio]")];
		expect(options.map((option) => option.checked)).toEqual([false, true]);
		expect(options[1].closest("[hidden]")).toBeNull();
		options[0].click();
		expect(saved).toEqual([{ value: 1 }]);
		release();
	},
);
