import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { copyFile, cp, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
	bundleViewer,
	computeViewerSourceHash,
} from "../../../packages/export-pipeline/src/bundle-viewer.ts";
import { prepareDesktopExportInputs } from "../../../packages/export-pipeline/src/export-assets.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outputDir = path.resolve(__dirname, "../resources/export-assets");

async function main(): Promise<void> {
	execFileSync(
		process.execPath,
		[path.resolve(__dirname, "../../../scripts/check-learning-patterns.mjs")],
		{
			stdio: "inherit",
		},
	);
	await mkdir(outputDir, { recursive: true });
	const sourceHash = await computeViewerSourceHash();

	console.log("[prebuild] Bundling viewer...");
	const { cssPath, islandOutDir, manifestPath } = await bundleViewer(outputDir);
	console.log(`[prebuild] viewer.css written to ${cssPath}`);
	const islandDestDir = path.join(outputDir, "islands");
	if (path.resolve(islandOutDir) !== path.resolve(islandDestDir)) {
		await cp(islandOutDir, islandDestDir, { recursive: true, force: true });
	}
	const manifestDestPath = path.join(outputDir, "viewer-manifest.json");
	if (path.resolve(manifestPath) !== path.resolve(manifestDestPath)) {
		await copyFile(manifestPath, manifestDestPath);
	}
	console.log(`[prebuild] islands output ready at ${islandDestDir}`);
	console.log(`[prebuild] viewer-manifest.json ready at ${manifestDestPath}`);

	console.log("[prebuild] Building styles.css and styles-lite.css...");
	await prepareDesktopExportInputs(outputDir);
	console.log("[prebuild] styles.css and styles-lite.css written");

	const packageJsonPath = path.resolve(__dirname, "../package.json");
	const packageJson = JSON.parse(await readFile(packageJsonPath, "utf-8")) as { version: string };
	const versionInfo = {
		appVersion: packageJson.version,
		viewerSourceHash: sourceHash.slice(0, 12),
		builtAt: new Date().toISOString(),
	};
	await writeFile(
		path.join(outputDir, "viewer.version.json"),
		JSON.stringify(versionInfo, null, "\t"),
		"utf-8",
	);

	console.log(
		`[prebuild] viewer.version.json (app=${versionInfo.appVersion}, hash=${versionInfo.viewerSourceHash})`,
	);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
	main().catch((err: unknown) => {
		console.error("[prebuild] Failed:", err);
		process.exit(1);
	});
}
