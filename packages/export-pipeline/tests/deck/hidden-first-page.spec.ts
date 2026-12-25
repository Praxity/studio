import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "@playwright/test";
import AdmZip from "adm-zip";
import { buildCourseExportInput } from "../../../../apps/cli/src/main/export/build-export-input-from-project";
import { persistFixtureIdentity } from "../../../../apps/cli/src/test-utils/identity-fixture";
import { compileCourse, deployCourse } from "../../src/build";
import { serveFixtureBytes } from "../fixtures/http-bytes";
import { test } from "../muted-test";

let server: Server;
let base: string;

const lesson = (name: string) => `---
title: ${name} lesson
kicker: ${name} module
---

# Old page {hide=true}

Old text.

# ${name} start

Read this.

# ${name} end

Read more.
`;

test.beforeAll(async () => {
	const root = await mkdtemp(join(tmpdir(), "hidden-first-page-"));
	const files = new Map<string, Buffer>();
	try {
		await writeFile(join(root, "course.yaml"), "title: Ladders\nlessons: [a.prax, b.prax]\n");
		await writeFile(join(root, "a.prax"), lesson("Alpha"));
		await writeFile(join(root, "b.prax"), lesson("Beta"));
		await persistFixtureIdentity(root);
		const artifact = await compileCourse(
			await buildCourseExportInput({
				projectDir: root,
				scope: "course",
				viewerVersionPath: join(root, "viewer.version.json"),
				completionThreshold: 0.8,
				manifestPolicy: "read-only",
				inheritWorkspaceSettings: false,
			}),
			{ mode: "source" },
		);
		try {
			const deployment = await deployCourse(artifact, { format: "html" });
			if (!("zip" in deployment)) throw new Error("Expected HTML package");
			for (const file of new AdmZip(deployment.zip).getEntries())
				if (!file.isDirectory) files.set(`/${file.entryName}`, file.getData());
		} finally {
			await artifact.dispose();
		}
	} finally {
		await rm(root, { recursive: true, force: true });
	}
	server = createServer((request, response) => {
		const path = new URL(request.url ?? "/", "http://fixture.invalid").pathname;
		const bytes = files.get(path);
		if (!bytes) {
			response.writeHead(404).end();
			return;
		}
		if (path.endsWith(".html")) response.setHeader("Content-Type", "text/html; charset=utf-8");
		else if (path.endsWith(".js")) response.setHeader("Content-Type", "text/javascript");
		else if (path.endsWith(".css")) response.setHeader("Content-Type", "text/css");
		serveFixtureBytes(request, response, bytes);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(() => {
	server?.closeAllConnections();
	server?.close();
});

test("lists the pages of each lesson under its title when the first page of the lesson is hidden", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await page.goto(`${base}/alpha-start.html`);
	const outline = page.locator("#course-nav-sidebar");
	const labels = outline.locator(".praxity-outline-label");
	await expect(outline).toHaveAttribute("data-hydrated", "");
	await expect(labels).toHaveText(["Alpha lesson", "Alpha start", "Alpha end", "Beta lesson"]);
	await expect(page.locator("main")).toContainText("Alpha module");

	await outline.getByRole("link", { name: "Beta lesson" }).click();
	await expect(page).toHaveURL(`${base}/beta-start.html`);
	await expect(labels).toHaveText(["Alpha lesson", "Beta lesson", "Beta start", "Beta end"]);
	await expect(outline.locator('[aria-current="page"]')).toContainText("Beta start");
	await expect(page.locator("main")).toContainText("Beta module");
});
