import { resolveLocale } from "./locale";

const notice = {
	en: "If this course records answers, the course team may see that you wrote an answer, but not what you wrote.",
	fr: "Si ce cours enregistre les réponses, l’équipe du cours pourrait voir que vous avez écrit une réponse, mais pas ce que vous avez écrit.",
} as const;

export function withWrittenAnswerNotice(text: string, locale: string, doc: Document): string {
	return doc.querySelector('meta[name="praxity-learner"]')
		? `${text} ${notice[resolveLocale(locale)]}`
		: text;
}
