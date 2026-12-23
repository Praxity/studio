import { LocalStorageRuntime } from "../../../src/scorm/local-storage-runtime";
import { initializeCourseHost, prepareStandaloneResume } from "./course-host";

export function initializeLocalHost(format: "standalone" | "runtime", learner?: string): boolean {
	return initializeCourseHost({
		format,
		createRuntime: (page) => {
			const runtime = new LocalStorageRuntime(undefined, page.courseId, learner || "default");
			return learner ? Object.assign(runtime, { getLearnerId: () => learner }) : runtime;
		},
		prepareResume: prepareStandaloneResume,
		installLifecycle: (_runtime, _page, environment) => {
			const decorate = (href: string) => {
				const url = new URL(href, environment.location.href);
				if (!url.searchParams.has("praxity-resume")) url.searchParams.set("praxity-resume", "0");
				return url.href;
			};
			environment.win.__praxityDecoratePageHref = decorate;
			for (const link of environment.doc.querySelectorAll<HTMLAnchorElement>(
				"a[data-page-slug],a[data-page-direction]",
			)) {
				if (link.hasAttribute("href")) link.href = decorate(link.href);
			}
			return false;
		},
	});
}
