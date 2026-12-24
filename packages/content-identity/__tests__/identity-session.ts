import { createHash } from "node:crypto";
import { readLesson } from "../../grammar/src/read-lesson";
import { type IdentityOperation, type IdentityResolution, resolveIdentity } from "../src/index";

export type Sources = Record<string, string>;
export const digest = (text: string) => createHash("sha256").update(text).digest("hex");
export function session(sources: Sources) {
	let sequence = 0;
	const dependencies = {
		digest,
		allocateId: () => `00000000-0000-4000-8000-${(++sequence).toString(16).padStart(12, "0")}`,
	};
	const parse = (files: Sources) =>
		Object.entries(files).map(([path, source]) => ({ path, tree: readLesson(source).tree }));
	const before = resolveIdentity(
		{ parsedDocuments: parse(sources), priorSnapshots: [], readerRoles: true },
		dependencies,
	);
	const activeHistoryIds = new Set(before.sourceMappings.map(({ id }) => id));
	const apply = (files: Sources, state = before, operation?: IdentityOperation) =>
		resolveIdentity(
			{
				course: state.course,
				parsedDocuments: parse(files),
				priorSnapshots: state.snapshots,
				priorHeads: state.heads,
				activeHistoryIds,
				readerRoles: true,
				operations: operation ? [operation] : [],
			},
			dependencies,
		);
	return { before, apply };
}
export const nodes = (state: IdentityResolution) =>
	Object.assign({}, ...state.snapshots.map((snapshot) => snapshot.nodes));
export const idsOf = (state: IdentityResolution, file: string) =>
	state.sourceMappings.filter((mapping) => mapping.file === file).map(({ id }) => id);
export const lost = (before: IdentityResolution, after: IdentityResolution) => {
	const placed = new Set(after.sourceMappings.map(({ id }) => id));
	return before.sourceMappings.filter(({ id }) => !placed.has(id));
};
