import { PracticeAdmissionError } from "@praxity/export-pipeline";
import {
	CoursePracticeAdmissionError,
	type PracticeSourceDiagnostic,
	practiceDiagnosticMessage,
} from "@praxity/grammar";
import { previewMessages } from "../../shared/preview-messages";

export interface CanvasPracticeDiagnostic {
	code:
		| "practice-no-tracking"
		| "private-choice-practice-only"
		| "blank-answer-glossary-term"
		| "require-not-completable"
		| "undefined-glossary-term"
		| "conflicting-glossary-definitions";
	args?: PracticeSourceDiagnostic["messageRef"]["args"];
	file?: string;
	line?: number;
	column?: number;
}

export function canvasPracticeDiagnostics(error: unknown): CanvasPracticeDiagnostic[] | undefined {
	const diagnostics: CanvasPracticeDiagnostic[] = [];
	const shown = (code: string): code is CanvasPracticeDiagnostic["code"] =>
		[
			"practice-no-tracking",
			"private-choice-practice-only",
			"blank-answer-glossary-term",
			"require-not-completable",
			"undefined-glossary-term",
			"conflicting-glossary-definitions",
		].includes(code);
	if (error instanceof CoursePracticeAdmissionError) {
		for (const { code, file, line, column, messageRef } of error.diagnostics)
			if (shown(code))
				diagnostics.push({
					code,
					file,
					line,
					column,
					...(code === "practice-no-tracking" || code === "private-choice-practice-only"
						? {}
						: { args: messageRef.args }),
				});
	} else if (error instanceof PracticeAdmissionError && shown(error.code))
		diagnostics.push({ code: error.code });
	return diagnostics.length ? diagnostics : undefined;
}

export function canvasPracticeRefusalText(
	diagnostics: readonly CanvasPracticeDiagnostic[],
	locale: "en" | "fr",
): string {
	return diagnostics
		.map(({ code, args, file, line, column }) => {
			const message = practiceDiagnosticMessage(code, locale, undefined, args);
			return canvasSourceLocation({ file, line, column }, message, locale);
		})
		.join("\n");
}

export function canvasSourceLocation(
	location: { file?: string; line?: number; column?: number },
	message: string,
	locale: "en" | "fr",
) {
	if (location.file === undefined) return message;
	const values = {
		file: location.file,
		line: String(location.line),
		column: String(location.column),
		message,
	};
	return previewMessages[locale].sourceLocation.replace(
		/\{(file|line|column|message)\}/g,
		(_, key: keyof typeof values) => values[key],
	);
}
