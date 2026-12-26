import type { BlockSchema } from "../validation-types.ts";

export const pageBreakSchema: BlockSchema = {
	keyword: "---",
	blockType: "pageBreak",
	attributes: {
		pageStyle: { type: "string", required: false },
		deckStop: { type: "boolean", required: false },
		hide: { type: "boolean", required: false, errorLevel: "warning" },
	},
};
