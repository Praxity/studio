export function isSmallPreviewDocument(search: string): boolean {
	return new URLSearchParams(search).get("praxity-small-preview") === "1";
}
