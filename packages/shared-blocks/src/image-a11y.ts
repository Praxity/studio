import type { PraxityBlock } from "./types";

export function readAltText(data: { altText?: unknown; alt?: unknown } | undefined): string {
	const altText = data?.altText ?? data?.alt;
	return typeof altText === "string" ? altText : "";
}

export function isDecorativeImage(
	data: { decorative?: unknown } | undefined,
	a11y?: PraxityBlock["a11y"],
): boolean {
	return data?.decorative === true || a11y?.decorative === true;
}

export function needsAltText(
	image: { src?: unknown; altText?: unknown; alt?: unknown; decorative?: unknown } | undefined,
	a11y?: PraxityBlock["a11y"],
): boolean {
	return Boolean(image?.src) && !isDecorativeImage(image, a11y) && !readAltText(image).trim();
}

export interface ImageMissingAltText {
	location: string;
	src: unknown;
}

export function imagesMissingAltText(block: PraxityBlock): ImageMissingAltText[] {
	const data = (block.data ?? {}) as Record<string, unknown>;
	const record = (value: unknown) =>
		value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
	const list = (value: unknown) =>
		Array.isArray(value) ? value.map((item) => record(item) ?? {}) : [];
	const missing: ImageMissingAltText[] = [];
	const add = (when: boolean, location: string, src: unknown) => {
		if (when) missing.push({ location, src });
	};
	switch (block.type as string) {
		case "image":
			add(needsAltText(data, block.a11y), "data.altText", data.src);
			break;
		case "imageComparison":
		case "comparison": {
			for (const side of ["beforeImage", "afterImage"] as const) {
				const image = record(data[side]);
				add(needsAltText(image), `data.${side}.altText`, image?.src);
			}
			if ((block.type as string) === "comparison")
				for (const [index, image] of list(data.images).entries())
					add(needsAltText(image), `data.images[${index}].altText`, image.src);
			break;
		}
		case "hotgraphic":
			add(
				!isDecorativeImage(data, block.a11y) && !readAltText({ alt: data.imageAlt }).trim(),
				"data.imageAlt",
				data.image ?? data.src,
			);
			break;
		case "hotspot": {
			const src = data.image ?? data.backgroundImage ?? data.src;
			add(
				Boolean(src) &&
					!isDecorativeImage(data, block.a11y) &&
					!readAltText({ alt: data.imageAlt ?? data.backgroundImageAlt }).trim(),
				"data.imageAlt",
				src,
			);
			break;
		}
		case "assessment": {
			const response = record(data.response);
			add(
				response?.type === "hotspot" &&
					Boolean(response.image) &&
					!isDecorativeImage(data, block.a11y) &&
					!readAltText({ alt: response.imageAlt }).trim(),
				"data.response.imageAlt",
				response?.image,
			);
			break;
		}
		case "narrative":
			for (const [index, item] of list(data.items).entries())
				add(
					Boolean(item.imageSrc) && !String(item.imageAlt ?? "").trim(),
					`data.items[${index}].imageAlt`,
					item.imageSrc,
				);
			break;
		case "gmcq":
			for (const [index, option] of list(data.options).entries())
				add(
					Boolean(option.imageSrc) && !String(option.imageAlt ?? "").trim(),
					`data.options[${index}].imageAlt`,
					option.imageSrc,
				);
			break;
	}
	return missing;
}
