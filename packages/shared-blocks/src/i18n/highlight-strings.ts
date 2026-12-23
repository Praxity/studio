import { resolveLocale } from "./locale";

const highlightStrings = {
	en: {
		highlightControls:
			"Select a passage to mark or unmark it. Arrow keys, Home and End move between passages.",
		highlightMemoryNotice: "Your marks reset when this page reloads.",
		highlightSentNotice:
			"When you select Check, the passages you marked are sent to this course. If the course records answers, the course team may see them. Your marks on this page reset when it reloads.",
		highlightEmpty: "Mark a passage first.",
		highlightUnavailable: "Marking is unavailable. Read the passage and open Answer.",
	},
	fr: {
		highlightControls:
			"Sélectionnez un passage pour le marquer ou enlever sa marque. Les flèches, Début et Fin permettent de changer de passage.",
		highlightMemoryNotice: "Vos marques sont effacées au rechargement de cette page.",
		highlightSentNotice:
			"Lorsque vous sélectionnez Vérifier, les passages que vous avez marqués sont envoyés à ce cours. Si le cours enregistre les réponses, l’équipe du cours pourrait les voir. Vos marques sur cette page s’effacent quand elle se recharge.",
		highlightEmpty: "Marquez d’abord un passage.",
		highlightUnavailable: "Le surlignage n'est pas disponible. Lisez le texte et ouvrez Réponse.",
	},
} as const;

export function getHighlightStrings(locale: string) {
	return highlightStrings[resolveLocale(locale)];
}
