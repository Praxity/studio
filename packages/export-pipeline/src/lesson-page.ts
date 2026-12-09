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

export function generateLessonPageHtml(pagesHtml: readonly string[]): string {
	return `<fieldset class="praxity-fieldset-reset praxity-lesson-document" disabled>${pagesHtml
		.map((html) => html.replace(/<noscript>[\s\S]*?<\/noscript>/g, ""))
		.join("\n")}</fieldset>`;
}
