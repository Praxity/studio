import { interpolate } from "@praxity/shared-blocks/i18n/interpolate";
import type { DeckPage } from "./module-deck";

type LessonPage = Pick<DeckPage, "lessonTitle" | "title" | "moduleSlug">;

export function lessonTitle(pages: readonly LessonPage[], page: LessonPage): string {
	const first = pages.find((entry) => entry.moduleSlug === page.moduleSlug) ?? page;
	return first.lessonTitle ?? first.title;
}

export function lessonLabel(
	locale: string,
	key: "nextLessonTo" | "previousLessonTo" | "finishLessonTo" | "lessonCompleteTo" | "lessonEndTo",
	pages: readonly LessonPage[],
	page: LessonPage,
): string {
	return interpolate(deckStrings(locale)[key], { title: lessonTitle(pages, page) });
}

export function deckStrings(locale: string) {
	return locale.startsWith("fr")
		? {
				controls: "Commandes du cours",
				playNarration: "Lire la narration",
				pauseNarration: "Mettre la narration en pause",
				outline: "Plan du cours",
				more: "Outils",
				previousLabel: "Précédent",
				nextLabel: "Suivant",
				finishLabel: "Terminer",
				finishLessonTo: "Terminer : {title}",
				lessonCompleteTo: "Vous avez terminé {title}",
				lessonEndTo: "Fin : {title}",
				reviewSlides: "Revoir les diapositives",
				backToCourse: "Retour au cours",
				closeSidebar: "Fermer le panneau latéral",
				closeSheet: "Fermer",
				time: "Temps de narration",
				speed: "Vitesse",
				slideContent: "Contenu de la diapositive",
				seekHere: "Aller ici",
				speakerSuffix: " :",
				skip: "Aller aux commandes du cours",
				previous: "Diapositive précédente",
				next: "Diapositive suivante",
				lockedLabel: "Verrouillé",
				assessment: "Évaluation",
				script: "Transcription",
				readingText: "Texte de lecture",
				follow: "Suivre la narration",
				resumeFollow: "Reprendre le suivi",
				resumeFollowDescription: "Revenir au passage en cours et suivre la narration.",
				followSuspended: "Le défilement automatique est suspendu pendant votre exploration.",
				advance: "Avancer automatiquement",
				advanceOn: "Avance automatique activée",
				moreBelow: "Suite plus bas",
				locked: "Terminez l’activité requise pour continuer.",
				goToRequiredActivity: "Aller à l’activité requise",
				visitEarlier: "Parcourez d’abord les diapositives précédentes pour accéder à celle-ci.",
				failed: "La lecture s’est arrêtée. Sélectionnez Lire pour réessayer.",
				stopped: "Pause. Continuez quand vous êtes prêt.",
				nextLessonTo: "Suivant : {title}",
				previousLessonTo: "Précédent : {title}",
				position: "Diapositive",
				of: "sur",
				saved: "La progression n’a pas pu être enregistrée.",
			}
		: {
				controls: "Course controls",
				playNarration: "Play narration",
				pauseNarration: "Pause narration",
				outline: "Course outline",
				more: "Tools",
				previousLabel: "Previous",
				nextLabel: "Next",
				finishLabel: "Finish",
				finishLessonTo: "Finish: {title}",
				lessonCompleteTo: "You've finished {title}",
				lessonEndTo: "End of {title}",
				reviewSlides: "Review slides",
				backToCourse: "Back to course",
				closeSidebar: "Close sidebar",
				closeSheet: "Close",
				time: "Narration time",
				speed: "Speed",
				slideContent: "Slide content",
				seekHere: "Go here",
				speakerSuffix: ":",
				skip: "Skip to course controls",
				previous: "Previous slide",
				next: "Next slide",
				lockedLabel: "Locked",
				assessment: "Assessment",
				script: "Transcript",
				readingText: "Reading text",
				follow: "Follow narration",
				resumeFollow: "Resume following",
				resumeFollowDescription: "Return to the current passage and follow narration.",
				followSuspended: "Automatic scrolling is paused while you browse.",
				advance: "Auto-advance",
				advanceOn: "Auto-advance on",
				moreBelow: "More below",
				locked: "Complete the required activity to continue.",
				goToRequiredActivity: "Go to required activity",
				visitEarlier: "Continue through the earlier slides to reach this one.",
				failed: "Playback stopped. Select Play to retry.",
				stopped: "Paused. Continue when you are ready.",
				nextLessonTo: "Next: {title}",
				previousLessonTo: "Previous: {title}",
				position: "Slide",
				of: "of",
				saved: "Progress could not be saved.",
			};
}
