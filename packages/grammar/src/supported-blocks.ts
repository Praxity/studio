export const HIDDEN_BLOCK_TYPES: ReadonlySet<string> = new Set([
	"chart",
	"labeledGraphic",
	"imageComparison",
	"resourceEntry",
	"document",
]);

export const RETIRED_BLOCK_TYPES: ReadonlySet<string> = new Set(["diagram", "interactiveVideo"]);

export function isCoreBlockType(blockType: string): boolean {
	return !HIDDEN_BLOCK_TYPES.has(blockType) && !RETIRED_BLOCK_TYPES.has(blockType);
}
