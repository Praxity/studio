export const DEFAULT_COURSE_HOME_URL = "index.html";

export const COURSE_HOME_LINK_SLOT = `href="${DEFAULT_COURSE_HOME_URL}" data-praxity-course-home`;
export const COURSE_HOME_DECK_SLOT = ` data-praxity-course-home="${DEFAULT_COURSE_HOME_URL}"`;

const COURSE_HOME_ACTION_SLOT = `${COURSE_HOME_LINK_SLOT}-action`;
const COURSE_HOME_ACTION = /<a href="index\.html" data-praxity-course-home-action>([^<]*)<\/a>/g;

export function courseHomeAction(escapedLabel: string): string {
	return `<a ${COURSE_HOME_ACTION_SLOT}>${escapedLabel}</a>`;
}

export function resolveCourseHomeActions(html: string, escapedHref: string | null): string {
	return html.replace(COURSE_HOME_ACTION, (_match, label: string) =>
		escapedHref === null ? "" : `<a href="${escapedHref}">${label}</a>`,
	);
}
