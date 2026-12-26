export interface SourceEdit {
	start: number;
	end: number;
	text: string;
}

export function applyEdits(source: string, edits: readonly SourceEdit[]): string {
	for (const edit of edits) {
		if (
			!Number.isSafeInteger(edit.start) ||
			!Number.isSafeInteger(edit.end) ||
			edit.start < 0 ||
			edit.end < edit.start ||
			edit.end > source.length
		)
			throw new SourceEditError("Invalid source edit range");
	}
	const ordered = [...edits].sort((a, b) => b.start - a.start);
	for (let index = 1; index < ordered.length; index += 1) {
		if (ordered[index].end > ordered[index - 1].start) {
			throw new SourceEditError("overlapping source edits");
		}
	}
	let result = source;
	for (const edit of ordered) {
		result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
	}
	return result;
}

export class SourceEditError extends Error {
	readonly code = "invalid-args";
}
