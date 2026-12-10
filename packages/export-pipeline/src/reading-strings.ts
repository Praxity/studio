import { resolveLocale } from "@praxity/shared-blocks/i18n/locale";

const readingStrings = {
	en: {
		blank: "Blank {index}",
		blankChoices: "Choices for blank {index}",
	},
	fr: {
		blank: "Blanc {index}",
		blankChoices: "Choix pour le blanc {index}",
	},
} as const;

export function getReadingStrings(locale: string) {
	return readingStrings[resolveLocale(locale)];
}
