import type { Locator } from "@playwright/test";
import { contrastRatio } from "@praxity/shared-blocks/color-math";
import { waitForSettledStyles } from "./helpers";

export async function computedContrast(
	locator: Locator,
	foreground:
		| "color"
		| "backgroundColor"
		| "outlineColor"
		| "borderTopColor"
		| "borderLeftColor" = "color",
	includeOwnBackground = foreground === "color" || foreground === "borderTopColor",
	pseudoElement: string | null = null,
): Promise<number> {
	await waitForSettledStyles(locator.page());
	const pair = await locator.evaluate(
		(element, { foreground, includeOwnBackground, pseudoElement }) => {
			const canvas = document.createElement("canvas");
			canvas.width = 1;
			canvas.height = 1;
			const context = canvas.getContext("2d");
			if (!context) throw new Error("Canvas 2D context unavailable");
			const ancestry: Element[] = [];
			for (
				let current: Element | null = includeOwnBackground ? element : element.parentElement;
				current;
				current = current.parentElement
			) {
				ancestry.unshift(current);
			}
			context.fillStyle = "#fff";
			context.fillRect(0, 0, 1, 1);
			for (const current of ancestry) {
				context.fillStyle = getComputedStyle(current).backgroundColor;
				context.fillRect(0, 0, 1, 1);
			}
			const toHex = () =>
				`#${Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3))
					.map((channel) => channel.toString(16).padStart(2, "0"))
					.join("")}`;
			const background = toHex();
			context.fillStyle = getComputedStyle(element, pseudoElement)[foreground];
			context.fillRect(0, 0, 1, 1);
			return { foreground: toHex(), background };
		},
		{ foreground, includeOwnBackground, pseudoElement },
	);
	return contrastRatio(pair.foreground, pair.background);
}

export async function brightness(
	locator: Locator,
): Promise<{ width: number; height: number; at: (x: number, y: number) => number }> {
	await waitForSettledStyles(locator.page());
	const picture = (await locator.screenshot()).toString("base64");
	const { width, height, green } = await locator.page().evaluate(async (data) => {
		const image = new Image();
		image.src = `data:image/png;base64,${data}`;
		await image.decode();
		const canvas = document.createElement("canvas");
		canvas.width = image.width;
		canvas.height = image.height;
		const context = canvas.getContext("2d");
		if (!context) throw new Error("Canvas 2D context unavailable");
		context.drawImage(image, 0, 0);
		const { data: channels } = context.getImageData(0, 0, image.width, image.height);
		return {
			width: image.width,
			height: image.height,
			green: [...channels].filter((_, index) => index % 4 === 1),
		};
	}, picture);
	return { width, height, at: (x, y) => green[Math.floor(y) * width + Math.floor(x)] };
}
