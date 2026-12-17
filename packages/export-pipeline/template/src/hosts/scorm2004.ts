import { getCourseReviewNotice } from "@praxity/shared-blocks/i18n/course-review-notice";
import { Scorm2004Runtime } from "../../../src/scorm/api/scorm2004";
import { findScormApi, readScormEntry } from "../../../src/scorm/api-discovery";
import { LocalStorageRuntime } from "../../../src/scorm/local-storage-runtime";
import {
	type CourseHostConfig,
	initializeScormCourseHost,
	type ScormCourseHostAdapter,
} from "./course-host";

function createScorm2004Runtime(page: CourseHostConfig, win: Window): Scorm2004Runtime {
	const reopensViewOnly = page.passMark === undefined && page.completionMethod !== "quiz";
	const runtime = new Scorm2004Runtime(win, reopensViewOnly);
	if (reopensViewOnly && page.pageRole === "content")
		win.addEventListener(
			"praxity:runtime-ready",
			() => {
				if (runtime.getViewOnlyMemory()) showCourseReviewNotice(win);
			},
			{ once: true },
		);
	return runtime;
}

function showCourseReviewNotice(win: Window): void {
	const doc = win.document;
	const main = doc.getElementById("main-content");
	if (!main || doc.querySelector("[data-course-review-notice]")) return;
	const notice = doc.createElement("p");
	notice.className = "praxity-resume-summary";
	notice.dataset.courseReviewNotice = "";
	notice.setAttribute("role", "status");
	main.prepend(notice);
	win.setTimeout(() => {
		notice.textContent = getCourseReviewNotice(doc.documentElement.lang);
	}, 100);
}

export function initializeScorm2004Host(): boolean {
	const adapter: ScormCourseHostAdapter = {
		format: "scorm2004",
		createRuntime: (page, _deployment, win) =>
			findScormApi(win, "2004")
				? createScorm2004Runtime(page, win)
				: new LocalStorageRuntime(undefined, page.courseId),
		isFallback: (runtime) => runtime instanceof LocalStorageRuntime,
		readEntry: (win) => {
			const discovered = findScormApi(win, "2004");
			return discovered ? readScormEntry(discovered) : null;
		},
	};
	return initializeScormCourseHost(adapter);
}

initializeScorm2004Host();
