export const BLOCK_FIELDS = {
	assessment: [
		"isAttempted",
		"isCompleted",
		"isCorrect",
		"passed",
		"result",
		"score",
		"selectedOption",
	],
	card: ["isAttempted", "isCompleted", "flippedCount", "flippedPercentage"],
	checklist: ["isAttempted", "isCompleted", "allChecked", "completedCount", "selectedOptions"],
	rating: ["isAttempted", "isCompleted", "ratingScore", "value"],
	selfCheck: ["isAttempted", "isCompleted"],
	signature: ["isAttempted", "isCompleted", "isSigned", "signed"],
} as const satisfies Record<string, readonly string[]>;
