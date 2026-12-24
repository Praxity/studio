import { lessonErrorMessage } from "@praxity/grammar";

const invalidSource = {
	en: "Fix the source errors before reviewing content changes.",
	fr: "Corrigez les erreurs du texte source avant d'examiner les modifications du contenu.",
};

type SourceError = {
	code?: string;
	diagnostic?: string;
	args?: Readonly<Record<string, unknown>>;
};

export function sourceErrorRepair(
	locale: "en" | "fr",
	{ code, diagnostic, args }: SourceError,
): string | undefined {
	const refusal = code === "bad_yaml" ? "invalid-course-metadata" : diagnostic;
	return refusal && lessonErrorMessage(refusal, locale, args);
}

export function sourceErrorMessage(
	locale: "en" | "fr",
	error: SourceError & { file: string; line: number },
): string {
	const repair = sourceErrorRepair(locale, error);
	return repair ? `${error.file}:${error.line}: ${repair}` : invalidSource[locale];
}
