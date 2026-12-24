import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const exportAssetsDir = fileURLToPath(new URL("../../resources/export-assets/", import.meta.url));

export function requireExportAssets(dir = exportAssetsDir): void {
	if (!existsSync(join(dir, "viewer.css")))
		throw new Error(
			`CLI export assets are missing (${join(dir, "viewer.css")}). Run \`pnpm --filter cli prebuild\` first, then rerun the CLI tests.`,
		);
}

export default function setup(): void {
	requireExportAssets();
}
