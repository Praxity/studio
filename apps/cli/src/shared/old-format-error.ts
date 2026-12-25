import { lessonErrorMessage } from "@praxity/grammar";

const oldNarration = {
	en: "This narration file uses the old format (version 1), which this version of Studio doesn’t read. To open or export this course, use the version of Studio it was made with.",
	fr: "Ce fichier de narration utilise l’ancien format (version 1), que cette version de Studio ne lit pas. Pour ouvrir ou exporter ce cours, utilisez la version de Studio avec laquelle il a été créé.",
};

export class OldFormatError extends Error {
	constructor(
		readonly source: "narration" | readonly string[],
		locale = "en",
	) {
		super(
			source === "narration"
				? oldNarration[locale.startsWith("fr") ? "fr" : "en"]
				: source.map((file) => `${file}: ${lessonErrorMessage("grammar-3", locale)}`).join("\n"),
		);
	}

	static in(locale: string, error: unknown): OldFormatError | undefined {
		const found = [error, error instanceof Error ? error.cause : undefined].find(
			(candidate) => candidate instanceof OldFormatError,
		);
		return found && new OldFormatError(found.source, locale);
	}
}
