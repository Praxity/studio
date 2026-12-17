import { resolveLocale } from "./locale";

const courseReviewNotices = {
	en: "You're reviewing this course. Your answers aren't being recorded.",
	fr: "Vous revoyez ce cours. Vos réponses ne sont pas enregistrées.",
} as const;

export function getCourseReviewNotice(locale: string): string {
	return courseReviewNotices[resolveLocale(locale)];
}
