import { createHash } from "node:crypto";
import {
	scorm12CompactSuspendDataCodec,
	scorm12SavedLength,
} from "../../src/scorm/scorm12-suspend-data";

export const noise = Array.from({ length: 200 }, (_, index) =>
	createHash("sha256").update(`noise-${index}`).digest("base64url"),
).join("");

export function fullStore(visitedPages: string[], blockId: string, length: number) {
	const save = (size: number) => ({
		visitedPages,
		interactions: [],
		custom: JSON.stringify({
			blockState: {
				[blockId]: {
					version: 1,
					kind: "assessment",
					assessmentType: "textResponse",
					attemptCount: 0,
					checked: false,
					correct: false,
					completed: false,
					interacted: true,
					answer: noise.slice(0, size),
				},
			},
		}),
	});
	let size = 4000;
	while (scorm12SavedLength(save(size), 0) > length) size -= 1;
	return scorm12CompactSuspendDataCodec.serialize(save(size));
}
