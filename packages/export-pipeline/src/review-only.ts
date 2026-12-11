type ReviewOnlyKind = "answer-key" | "reviewer-notes";

const WRAPPED = /<!--praxity-(answer-key|reviewer-notes)-->([\s\S]*?)<!--\/praxity-\1-->/g;

export function wrapReviewOnly(kind: ReviewOnlyKind, html: string): string {
	return `<!--praxity-${kind}-->${html}<!--/praxity-${kind}-->`;
}

export function hasReviewOnly(kind: ReviewOnlyKind, html: string): boolean {
	return html.includes(`<!--praxity-${kind}-->`);
}

export function deployReviewOnly(html: string, review: boolean): string {
	return html.replace(WRAPPED, (_match, _kind: string, content: string) => (review ? content : ""));
}
