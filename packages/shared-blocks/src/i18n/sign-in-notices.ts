import { resolveLocale } from "./locale";

const signInNotices = {
	en: {
		close: "Close",
		expired: {
			text: "Your sign-in has expired. Your latest answers haven't been saved to the course yet. Sign in again on this device with the same email address to save them.",
			action: "Sign in again",
		},
		ended: {
			text: "The person who opened this page is no longer signed in, so the last answer wasn't saved. Open the page again, then answer the question again.",
			action: "Open the page again",
		},
	},
	fr: {
		close: "Fermer",
		expired: {
			text: "Votre connexion a expiré. Vos dernières réponses n’ont pas encore été enregistrées dans le cours. Reconnectez-vous sur cet appareil avec la même adresse courriel pour les enregistrer.",
			action: "Se reconnecter",
		},
		ended: {
			text: "La personne qui a ouvert cette page n’est plus connectée : la dernière réponse n’a pas été enregistrée. Rouvrez la page, puis répondez de nouveau à la question.",
			action: "Rouvrir la page",
		},
	},
} as const;

export function getSignInNotices(locale: string) {
	return signInNotices[resolveLocale(locale)];
}
