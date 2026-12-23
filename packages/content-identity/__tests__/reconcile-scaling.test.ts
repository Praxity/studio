import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { readLesson } from "@praxity/grammar";
import { expect, it } from "vitest";
import { resolveIdentity } from "../src/index";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");

it("keeps the IDs of 200 edited siblings among 400 within four seconds", () => {
	let next = 1;
	const deps = {
		digest,
		allocateId: () => `00000000-0000-4000-8000-${(next++).toString(16).padStart(12, "0")}`,
	};
	const page = (edited: boolean) => {
		const paragraphs = Array.from({ length: 400 }, (_, index) => {
			const words = Array.from({ length: 16 }, (_, offset) => `word${index}x${offset}`).join(" ");
			return `${words} ${edited && index % 2 ? "carefuly" : "carefully"}.`;
		});
		return [
			{ path: "large.prax", tree: readLesson(`# Page\n\n${paragraphs.join("\n\n")}\n`).tree },
		];
	};
	const before = resolveIdentity({ parsedDocuments: page(false), priorSnapshots: [] }, deps);
	const parsedDocuments = page(true);
	const start = performance.now();
	const after = resolveIdentity(
		{
			course: before.course,
			priorHeads: before.heads,
			priorSnapshots: before.snapshots,
			parsedDocuments,
		},
		deps,
	);
	const elapsed = performance.now() - start;
	const ids = (resolution: typeof before) =>
		resolution.sourceMappings.map(({ path, id }) => [path.join("/"), id]);
	expect(ids(after)).toHaveLength(402);
	expect(ids(after)).toEqual(ids(before));
	expect(elapsed).toBeLessThan(4000);
});
