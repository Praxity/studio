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
	const deck = win.document.getElementById("deck-next");
	const coursePages = lessons.flatMap((lesson) => lesson.pageIds);
	const lessonOf = (page: string | null) =>
		lessons.find((lesson) => page !== null && lesson.pageIds.includes(page));
	const finish = (page: string | null) => {
		const lesson = lessonOf(page);
		if (lesson) report("lesson-finished", lesson.id);
	};
	const previousPage = `praxity-page:${learner}`;
	let current = pageId;
	const arrive = (page: string) => {
		current = page;
		const lesson = lessonOf(page);
		if (!lesson) return;
		report("lesson-opened", lesson.id);
		if (deck) return;
		try {
			const from = win.sessionStorage.getItem(previousPage);
			win.sessionStorage.setItem(previousPage, page);
			if (
				from &&
				coursePages.indexOf(from) + 1 === coursePages.indexOf(page) &&
				lessonOf(from) !== lesson
			)
				finish(from);
		} catch {}
	};
	const followLink = (event: Event) => {
		const link = (event.target as Element).closest<HTMLAnchorElement>(
			"a[data-page-slug],a[data-page-direction]",
		);
		if (!link) return;
		try {
			if (link.dataset.pageDirection === "next") win.sessionStorage.setItem(previousPage, current);
			else win.sessionStorage.removeItem(previousPage);
		} catch {}
	};
	const start = () => {
		if (!deck) arrive(pageId);
		const finishCourse = win.__praxityFinishCourse;
		win.__praxityFinishCourse = (owned) => {
			const finished = finishCourse?.(owned) ?? false;
			if (finished) finish(current);
			return finished;
		};
		const deckEnd = win.document.getElementById("deck-completion");
		if (deckEnd)
			new MutationObserver(() => {
				if (!deckEnd.hidden) finish(current);
			}).observe(deckEnd, { attributeFilter: ["hidden"] });
	};
	if (!deck) win.document.addEventListener("click", followLink, true);
	if (win.__praxityTracker) start();
	else win.addEventListener("praxity:runtime-ready", start, { once: true });
	win.addEventListener("praxity:active-page-change", (event) =>
		arrive((event as CustomEvent<{ pageId: string }>).detail.pageId),
	);
}
