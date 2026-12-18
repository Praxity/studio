import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

if (process.env.PRAXITY_TEST_ARTIFACTS)
	mkdirSync(process.env.PRAXITY_TEST_ARTIFACTS, { recursive: true });

export default defineConfig({
	testDir: import.meta.dirname,
	testMatch: "*.spec.ts",
	workers: 1,
	retries: 0,
	reporter: process.env.CI ? "line" : "list",
	use: { headless: true, viewport: { width: 1280, height: 900 }, trace: "retain-on-failure" },
	outputDir: join(process.env.PRAXITY_TEST_ARTIFACTS ?? tmpdir(), "browser-editor-results"),
	projects: [
		{
			name: "chromium",
			use: { browserName: "chromium", launchOptions: { args: ["--mute-audio"] } },
		},
		{
			name: "firefox",
			use: {
				browserName: "firefox",
				launchOptions: { firefoxUserPrefs: { "media.default_volume": "0.0" } },
			},
		},
		{ name: "webkit", use: { browserName: "webkit" } },
	],
});
