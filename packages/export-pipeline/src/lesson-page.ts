import { escapeHtml } from "@praxity/content-model/constants";
import { getStrings } from "@praxity/shared-blocks/i18n/strings";
import type { PraxityPage } from "@praxity/shared-blocks/types";
import { type RuntimePlanningConfig, resolvePageNavigation } from "./runtime-plan.ts";

export interface LessonDocument {
	slug: string;
	pageIds: string[];
}

export function lessonDocuments(
	config: RuntimePlanningConfig & { moduleDeck?: unknown; pages: readonly PraxityPage[] },
	pageSlug: (pageId: string) => string | undefined,
): LessonDocument[] {
	if (config.moduleDeck) return [];
	const lessons = new Map<string, PraxityPage[]>();
	for (const page of config.pages) {
		const key = page.lessonId ?? page.id;
		lessons.set(key, [...(lessons.get(key) ?? []), page]);
	}
	return [...lessons.values()]
		.filter((pages) =>
			pages.some(
				(page) => resolvePageNavigation(config, page).effectiveLayoutArchetype === "steps",
			),
		)
		.map((pages) => {
			const slug = pageSlug(pages[0].id);
			if (!slug) throw new Error(`Missing page slug for lesson document: ${pages[0].id}`);
			return { slug: `lesson_${slug}`, pageIds: pages.map((page) => page.id) };
		});
}

function choiceTexts(selectHtml: string, collator: Intl.Collator): string[] {
	return [...selectHtml.matchAll(/<option(?:\s[^>]*)?>([^<]*)<\/option>/g)]
		.slice(1)
		.map((match) => match[1])
		.sort(collator.compare);
}

function showScriptOnlyContent(html: string, locale: string): string {
	const collator = new Intl.Collator(locale);
	const choicesLabel = escapeHtml(getStrings(locale).lessonDocumentChoices);
	return html
		.replace(/<noscript>([\s\S]*?)<\/noscript>/g, (_, content: string) =>
			content.startsWith('<ol class="praxity-labeled-graphic-fallback">') ? content : "",
		)
		.replace(/(<div class="praxity-tabs-panel"[^>]*?) hidden>/g, "$1>")
		.replace(
			/<div class="praxity-matching-grid"><div class="praxity-matching-row"[\s\S]*?<\/select>/g,
			(grid) =>
				`<div class="praxity-lesson-choices"><p>${choicesLabel}</p><ul>${choiceTexts(grid, collator)
					.map((text) => `<li>${text}</li>`)
					.join("")}</ul></div>${grid}`,
		)
		.replace(/<ol class="praxity-order-baseline">([\s\S]*?)<\/ol>/g, (_, items: string) => {
			const labels = [
				...items.matchAll(
					/<span class="praxity-order-label">([\s\S]*?)<\/span><div class="praxity-order-controls">/g,
				),
			].map((match) => match[1]);
			const text = (label: string) => label.replace(/<[^>]*>/g, "");
			return `<ul class="praxity-lesson-order">${labels
				.sort((a, b) => collator.compare(text(a), text(b)))
				.map((label) => `<li>${label}</li>`)
				.join("")}</ul>`;
		})
		.replace(
			/<select[^>]*\bclass="praxity-fill-blank-input"[^>]*>[\s\S]*?<\/select>/g,
			(select) =>
				`${select}<span class="praxity-lesson-choices"> (${choiceTexts(select, collator).join(" / ")})</span>`,
		);
}

export function generateLessonPageHtml(pagesHtml: readonly string[], locale: string): string {
	return `<fieldset class="praxity-fieldset-reset praxity-lesson-document" role="none" disabled>${pagesHtml
		.map((html) => showScriptOnlyContent(html, locale))
		.join("\n")}</fieldset>`;
}
