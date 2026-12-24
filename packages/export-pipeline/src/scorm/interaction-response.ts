export const SCORM12_RESPONSE_LIMIT = 250;
export const SCORM2004_RESPONSE_LIMIT = 3900;

const WORDED_ANSWERS = new Set([
	"matching",
	"sequence",
	"categorize",
	"hotspot",
	"matrix",
	"likert",
]);

export function isWordedAnswer(assessmentType?: string): boolean {
	return assessmentType !== undefined && WORDED_ANSWERS.has(assessmentType);
}

export function truncateInteractionResponse(response: string, limit: number): string {
	const last = response.charCodeAt(limit - 1);
	const next = response.charCodeAt(limit);
	const splitPair = last >= 0xd800 && last <= 0xdbff && next >= 0xdc00 && next <= 0xdfff;
	return response.slice(0, splitPair ? limit - 1 : limit);
}
