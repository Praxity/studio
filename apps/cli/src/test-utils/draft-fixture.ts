import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Draft } from "../shared/editor-session";

export async function writeStoredDrafts(root: string, drafts: Draft[]): Promise<void> {
	const { file } = drafts[0];
	const directory = join(root, ".praxity/local/drafts");
	await mkdir(directory, { recursive: true });
	await writeFile(join(root, ".praxity/local/.gitignore"), "*\n");
	await writeFile(
		join(directory, `file-${createHash("sha256").update(file).digest("hex")}.json`),
		JSON.stringify({ schema: 2, file, drafts }),
	);
}
