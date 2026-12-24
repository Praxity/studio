import editorEn from "../../shared/messages/en.json" with { type: "json" };
import editorFr from "../../shared/messages/fr.json" with { type: "json" };

export const identityReviewMessages = {
	en: {
		badYaml: "Fix the YAML frontmatter before reviewing content changes.",
		invalidSource: "Fix the source errors before reviewing content changes.",
	},
	fr: {
		badYaml: "Corrigez les métadonnées YAML avant d'examiner les modifications du contenu.",
		invalidSource:
			"Corrigez les erreurs du texte source avant d'examiner les modifications du contenu.",
	},
};

const EXPLAINED_REFUSALS = [
	"svg-data-url",
	"unsafe-media-url",
	"unsafe-link-url",
	"invalid-language",
] as const;

export function sourceErrorRepair(
	locale: "en" | "fr",
	error: { diagnostic?: string; intended?: string },
): string | undefined {
	const messages = (locale === "fr" ? editorFr : editorEn).op.diagnostic;
	const refusal = EXPLAINED_REFUSALS.find((code) => code === error.diagnostic);
	if (refusal === "invalid-language" && error.intended)
		return messages["invalid-language-intended"].replace("{code}", error.intended);
	return refusal && messages[refusal];
}

export function sourceErrorMessage(
	locale: "en" | "fr",
	error: { code: "bad_yaml" | "source_invalid"; diagnostic?: string; intended?: string },
): string {
	return (
		sourceErrorRepair(locale, error) ??
		identityReviewMessages[locale][error.code === "bad_yaml" ? "badYaml" : "invalidSource"]
	);
}
