import type { Page } from "@playwright/test";
import { contrastRatio } from "@praxity/shared-blocks/color-math";

export async function drawnText(
	page: Page,
	surface: { x: number; y: number },
	text: { x: number; y: number; width: number; height: number },
) {
	const screenshot = await page.screenshot({ scale: "css" });
	const drawn = await page.evaluate(
		async ({ png, surface, text }) => {
			const bytes = Uint8Array.from(atob(png), (character) => character.charCodeAt(0));
			const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
			const canvas = document.createElement("canvas");
			canvas.width = bitmap.width;
			canvas.height = bitmap.height;
			const context = canvas.getContext("2d");
			if (!context) throw new Error("Canvas 2D context unavailable");
			context.drawImage(bitmap, 0, 0);
			bitmap.close();
			const read = (x: number, y: number, width: number, height: number) => {
				const { data } = context.getImageData(
					Math.round(x),
					Math.round(y),
					Math.round(width),
					Math.round(height),
				);
				return Array.from(
					{ length: data.length / 4 },
					(_, pixel) =>
						`#${Array.from(data.slice(pixel * 4, pixel * 4 + 3))
							.map((channel) => channel.toString(16).padStart(2, "0"))
							.join("")}`,
				);
			};
			return {
				surface: read(surface.x, surface.y, 1, 1)[0],
				text: read(text.x, text.y, text.width, text.height),
			};
		},
		{ png: screenshot.toString("base64"), surface, text },
	);
	return {
		surface: drawn.surface,
		surfaceShare: drawn.text.filter((color) => color === drawn.surface).length / drawn.text.length,
		contrast: Math.max(...drawn.text.map((color) => contrastRatio(color, drawn.surface))),
	};
}
