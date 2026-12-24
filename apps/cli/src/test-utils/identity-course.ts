import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "vitest";
import { runPraxityCli } from "../main/cli";
import { resolveLessonSources } from "../main/lesson-source";

export type Lessons = Record<string, string>;
const runtime = { appVersion: "test", exportAssetsDir: "unused" };
const roots: string[] = [];
export const removeCourses = async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true })));
};

export async function newCourse(files: Lessons) {
	const root = await mkdtemp(join(tmpdir(), "identity-course-"));
	roots.push(root);
	const write = async (next: Lessons) => {
		for (const name of await readdir(root)) if (name.endsWith(".prax")) await rm(join(root, name));
		for (const [name, text] of Object.entries(next)) await writeFile(join(root, name), text);
		await writeFile(
			join(root, "course.yaml"),
			`title: Safety\nlessons: [${Object.keys(next).sort().join(", ")}]\n`,
		);
	};
	const init = (...flags: string[]) => runPraxityCli(["identity", "init", root, ...flags], runtime);
	const step = async (next: Lessons) => {
		await write(next);
		return init();
	};
	const records = async () => {
		const { identity } = await resolveLessonSources(root);
		const nodes = Object.assign({}, ...identity.snapshots.map((snapshot) => snapshot.nodes));
		return identity.sourceMappings.map(({ id, file }) => ({
			id,
			file,
			kind: nodes[id].kind as string,
			type: nodes[id].type as string,
			text: nodes[id].matchText as string,
			parent: nodes[id].parent as string | null,
		}));
	};
	expect((await step(files)).exitCode).toBe(0);
	return { root, write, init, step, records };
}
