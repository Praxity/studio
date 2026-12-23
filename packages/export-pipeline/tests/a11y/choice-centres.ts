import type { Locator, Page } from "@playwright/test";

export async function choiceCentres(rows: Locator, textSizes = ["", "150%", "200%"]) {
	return rows.evaluateAll((elements, textSizes) => {
		const LABEL = ".praxity-choice-label, .praxity-checklist-label";
		const root = document.documentElement;
		const measure = (row: Element) => {
			const text = row.querySelector<HTMLElement>(LABEL);
			const key = row.querySelector(".praxity-choice-key");
			const marker = key?.getClientRects().length ? key : row.querySelector("input");
			if (!text || !marker) throw new Error("Missing choice text or marker");
			const probe = document.createElement("span");
			probe.style.cssText =
				"display:inline-block;width:0;height:1ex;padding:0;margin:0;border:0;vertical-align:baseline";
			text.prepend(probe);
			const letters = probe.getBoundingClientRect();
			probe.remove();
			const box = marker.getBoundingClientRect();
			return {
				offset: Math.abs((letters.top + letters.bottom) / 2 - (box.top + box.bottom) / 2),
				size: [box.width, box.height],
				overflow: Math.max(row.scrollWidth - row.clientWidth, root.scrollWidth - root.clientWidth),
			};
		};
		const sizes = textSizes.map((size) => {
			root.style.setProperty("font-size", size, "important");
			return elements.map(measure);
		});
		root.style.removeProperty("font-size");
		return elements.map((row, index) => {
			const text = row.querySelector(LABEL);
			const range = document.createRange();
			if (text) range.selectNodeContents(text);
			const lines = Array.from(range.getClientRects()).filter((rect) => rect.width > 0);
			return {
				offsets: sizes.map((size) => size[index].offset),
				sizes: sizes.map((size) => size[index].size),
				overflow: Math.max(...sizes.map((size) => size[index].overflow)),
				lines: new Set(lines.map((rect) => rect.top)).size,
			};
		});
	}, textSizes);
}

export async function enlargeOnSmallPhone(page: Page) {
	await page.evaluate(() =>
		document.documentElement.style.setProperty("font-size", "200%", "important"),
	);
	await page.setViewportSize({ width: 319, height: 900 });
	await page.setViewportSize({ width: 320, height: 900 });
}

export async function wordLines(text: Locator, word: string, phrase = word) {
	return text.evaluate(
		(element, { word, phrase }) => {
			element.textContent = phrase;
			const start = phrase.indexOf(word);
			const range = document.createRange();
			range.setStart(element.firstChild as Text, start);
			range.setEnd(element.firstChild as Text, start + word.length);
			return new Set(Array.from(range.getClientRects(), (rect) => rect.top)).size;
		},
		{ word, phrase },
	);
}
