export interface RuntimeLessonPages {
	id: string;
	pageIds: string[];
}

export type LessonEvent = "lesson-opened" | "lesson-finished";

export function followLessons(
	win: Window,
	learner: string,
	pageId: string,
	lessons: readonly RuntimeLessonPages[],
	report: (kind: LessonEvent, lessonId: string) => void,
): void {
	const nextFrom = `praxity-next-from:${learner}`;
	const lessonOf = (page: string) => lessons.find((lesson) => lesson.pageIds.includes(page));
	const arrive = (page: string) => {
		const lesson = lessonOf(page);
		if (lesson) report("lesson-opened", lesson.id);
	};
	const finishLeftLesson = () => {
		try {
			const left = lessons.find(({ id }) => id === win.sessionStorage.getItem(nextFrom));
			win.sessionStorage.removeItem(nextFrom);
			const [visit] = win.performance.getEntriesByType?.("navigation") ?? [];
			if ((visit as PerformanceNavigationTiming | undefined)?.type === "back_forward") return;
			if (left && left !== lessonOf(pageId)) report("lesson-finished", left.id);
		} catch {}
	};
	const followLink = (event: Event) => {
		const link = event.currentTarget as HTMLAnchorElement;
		const lesson = lessonOf(pageId);
		try {
			if (link.dataset.pageDirection === "next" && lesson?.pageIds.at(-1) === pageId)
				win.sessionStorage.setItem(nextFrom, lesson.id);
			else win.sessionStorage.removeItem(nextFrom);
		} catch {}
	};
	const start = () => {
		finishLeftLesson();
		const deckEnd = win.document.getElementById("deck-completion");
		if (!deckEnd) return arrive(pageId);
		win.addEventListener("praxity:islands-failed", () => {
			if (!deckEnd.closest("[data-ready]")) arrive(pageId);
		});
		new MutationObserver(() => {
			const lesson = lessonOf(pageId);
			if (!deckEnd.hidden && lesson) report("lesson-finished", lesson.id);
		}).observe(deckEnd, { attributeFilter: ["hidden"] });
	};
	const bindLink = (link: Element) => link.addEventListener("click", followLink, true);
	for (const link of win.document.querySelectorAll("a")) bindLink(link);
	for (const type of ["focusin", "pointerdown"])
		win.document.addEventListener(type, (event) => {
			const link = (event.target as Element).closest?.("a");
			if (link) bindLink(link);
		});
	if (win.__praxityTracker) start();
	else win.addEventListener("praxity:runtime-ready", start, { once: true });
	win.addEventListener("praxity:active-page-change", (event) =>
		arrive((event as CustomEvent<{ pageId: string }>).detail.pageId),
	);
}
