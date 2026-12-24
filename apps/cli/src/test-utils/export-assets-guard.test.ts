import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { requireExportAssets } from "./export-assets-guard";

const dirs: string[] = [];
const tempDir = () => {
	const dir = mkdtempSync(join(tmpdir(), "export-assets-guard-"));
	dirs.push(dir);
	return dir;
};

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

it("tells the agent to run the CLI prebuild when viewer.css is missing", () => {
	expect(() => requireExportAssets(tempDir())).toThrow("Run `pnpm --filter cli prebuild` first");
});

it("accepts a directory that holds viewer.css", () => {
	const dir = tempDir();
	writeFileSync(join(dir, "viewer.css"), "");
	expect(() => requireExportAssets(dir)).not.toThrow();
});
