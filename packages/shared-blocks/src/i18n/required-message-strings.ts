import { resolveLocale } from "./locale";

const requiredMessages = {
	en: {
		assessment: "Please attempt this question",
		checklist: "Please complete this checklist",
		rating: "Please provide a rating",
		signature: "Please sign above",
		card: "Please review these cards",
		activity: "Please complete this activity",
	},
	fr: {
		assessment: "Répondez à cette question",
		checklist: "Remplissez cette liste de vérification",
		rating: "Donnez votre évaluation",
		signature: "Signez ci-dessus",
		card: "Passez ces cartes en revue",
		activity: "Terminez cette activité",
	},
} as const;

export function getRequiredMessage(
	blockType: string | null,
	locale: string,
	selfCheckMessage?: string,
): string {
	const messages: Record<string, string> = requiredMessages[resolveLocale(locale)];
	return messages[blockType ?? ""] ?? selfCheckMessage ?? messages.activity;
}
