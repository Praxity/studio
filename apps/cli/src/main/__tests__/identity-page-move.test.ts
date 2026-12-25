import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveIdentity } from "@praxity/content-identity";
import { readLesson } from "@praxity/grammar";
import { afterEach, expect, it } from "vitest";
import { writeIdentityFixture } from "../../test-utils/identity-fixture";
import { runPraxityCli } from "../cli";
import { openReviewStore } from "../studio/review-store";

const roots: string[] = [];
const runtime = { appVersion: "test", exportAssetsDir: "unused" };
const opening =
	"# Welcome\n\nStart with the safety briefing.\n\n---\n\nMeet your guide.\n\n# Your day\n\nLunch is at noon.\n";
const page =
	"# Set up your agent\n\nChoose one agent for the whole course.\n\n- Sign in\n- Pick a workspace\n";
const removedList = "\n1. Install the old tool\n2. Restart the computer\n";
type Block = { file: string; kind: string; type: string; nodeId: string; label: string };

afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function run(...args: string[]) {
	const result = await runPraxityCli(args, runtime);
	expect(result.exitCode, result.stderr || result.stdout).toBe(0);
	return JSON.parse(result.stdout);
}

async function movedPage(root: string): Promise<Block[]> {
	const { blocks } = await run("inspect", root, "--blocks");
	const start = blocks.findIndex((block: Block) => block.label === "Set up your agent");
	const file = blocks[start].file;
	return blocks.slice(start).filter((block: Block) => block.file === file);
}

it.each(["ascending", "descending"])(
	"a page with live and removed lists keeps its IDs and comments in another lesson, %s IDs",
	async (order) => {
		const root = await mkdtemp(join(tmpdir(), "identity-page-move-"));
		roots.push(root);
		await writeFile(join(root, "course.yaml"), "title: Agents\nlessons: [01.prax]\n");
		const source = `${opening}\n${page}${removedList}`;
		await writeFile(join(root, "01.prax"), source);
		let count = 0;
		const allocateId = () => {
			count++;
			const value = order === "ascending" ? count : 0xffff - count;
			return `00000000-0000-4000-8000-${value.toString(16).padStart(12, "0")}`;
		};
		const identity = resolveIdentity(
			{
				parsedDocuments: [{ path: "01.prax", tree: readLesson(source).tree }],
				priorSnapshots: [],
				readerRoles: true,
			},
			{ allocateId, digest: (text) => createHash("sha256").update(text).digest("hex") },
		);
		await writeIdentityFixture(root, { identity });
		await writeFile(join(root, "01.prax"), `${opening}\n${page}`);
		await run("identity", "init", root, "--rederive", "--confirm-unpublished");
		const before = await movedPage(root);
		const paragraph = before.find((block) => block.kind === "body");
		if (!paragraph) throw new Error("Missing fixture paragraph");
		const reviews = await openReviewStore(root);
		const comment = await reviews.create(await reviews.principalFor("reviewer", "local-preview"), {
			reviewId: reviews.reviewId,
			requestId: "00000000-0000-4000-9000-000000000001",
			anchor: {
				courseId: null,
				lessonId: null,
				pageId: before[0].nodeId,
				nodeId: paragraph.nodeId,
				blockId: null,
				revision: null,
				quote: null,
				pin: null,
				tab: null,
				revealPath: [],
				cssPath: null,
				context: { pageTitle: "Set up your agent", targetLabel: null },
			},
			body: "Name the agent.",
		});
		expect(comment).toMatchObject({ ok: true });

		await writeFile(join(root, "00.prax"), page);
		await writeFile(join(root, "01.prax"), opening);
		await writeFile(join(root, "course.yaml"), "title: Agents\nlessons: [00.prax, 01.prax]\n");
		await run("identity", "init", root);

		const after = await movedPage(root);
		expect(after.map((block) => [block.file, block.nodeId])).toEqual(
			before.map((block) => ["00.prax", block.nodeId]),
		);
		const { threads } = await run("comments", "list", root, "--json");
		expect(threads).toMatchObject([
			{ anchor: { pageId: after[0].nodeId, nodeId: paragraph.nodeId } },
		]);
		expect(await run("identity", "init", root)).toEqual({ ok: true, changed: false });
		expect(await readFile(join(root, "00.prax"), "utf8")).toBe(page);
	},
);
