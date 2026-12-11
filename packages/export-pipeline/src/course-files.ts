export interface CourseRedirect {
	slug: string;
	to: string;
	pageId?: string;
}

export function courseRedirects(
	pages: readonly { id: string }[],
	slugMap: ReadonlyMap<string, string>,
	deckPages?: readonly { moduleSlug: string }[],
): CourseRedirect[] {
	return pages.flatMap((page, index) => {
		const slug = slugMap.get(page.id) ?? `page-${index + 1}`;
		const moduleSlug = deckPages?.[index]?.moduleSlug;
		const numbered = `page-${index + 1}`;
		return [
			...(moduleSlug && moduleSlug !== slug ? [{ slug, to: moduleSlug, pageId: page.id }] : []),
			...(slug !== numbered ? [{ slug: numbered, to: slug }] : []),
		];
	});
}

export function courseOutputFiles(
	documentSlugs: readonly string[],
	redirects: readonly CourseRedirect[],
	copiedFiles: readonly string[],
): Set<string> {
	return new Set([
		"index.html",
		...documentSlugs.map((slug) => `${slug}.html`),
		...redirects.map((redirect) => `${redirect.slug}.html`),
		...copiedFiles,
	]);
}
