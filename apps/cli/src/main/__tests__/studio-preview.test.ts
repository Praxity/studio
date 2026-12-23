import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { request, Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import type { CoursePreviewDeployment } from "@praxity/export-pipeline";
import { EMBED_FRAME_CSP_SOURCES } from "@praxity/shared-blocks/embed-url-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { startStudioReadOnlyServer } from "../studio/read-only-server";
import { startStudioServer } from "../studio/server";
import { retainedSession } from "./fixtures/studio-session";

const roots: string[] = [];
const servers: Array<{ close(): Promise<void> }> = [];
async function fixture() {
	const root = await mkdtemp(
		join(process.env.PRAXITY_TEST_ARTIFACTS ?? tmpdir(), "studio-preview-"),
	);
	roots.push(root);
	const projectDir = join(root, "project");
	await mkdir(join(projectDir, "assets"), { recursive: true });

	await writeFile(
		join(projectDir, "lesson.prax"),
		"---\nid: preview-fixture\ntitle: Saved\n---\n\n# Saved\n\nSaved body.\n",
	);
	await writeFile(join(root, "workspace.praxity.yaml"), "defaultLocale: fr\n");
	return { root, projectDir };
}
afterEach(async () => {
	await Promise.all(servers.splice(0).map((server) => server.close()));
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
async function hostFiles(
	server: Awaited<ReturnType<typeof startStudioReadOnlyServer>>,
	captured: Record<string, [mediaType: string, content: string]>,
) {
	const { entryUrl } = await server.hostCourseArtifact({
		format: "standalone",
		courseToken: "a".repeat(32),
		manifest: {
			version: 1,
			rendererContractVersion: 1,
			learnerStateSchemaVersion: 1,
			courseId: "course",
			revision: "b".repeat(64),
			entry: Object.keys(captured)[0] as "index.html",
			pageCount: 1,
			pages: [],
			files: Object.entries(captured).map(([path, [mediaType, content]]) => ({
				path,
				byteLength: Buffer.byteLength(content),
				mediaType,
				sha256: "c".repeat(64),
			})),
		},
		openFile: async (path, range) => {
			const bytes = Buffer.from(captured[path][1]);
			return Readable.from([range ? bytes.subarray(range.start, range.end + 1) : bytes]);
		},
		dispose: async () => {},
	});
	return entryUrl;
}
describe("isolated Studio previews", () => {
	it("logs the preview failure cause while keeping the response generic", async () => {
		const files = await fixture();
		const logged = vi.spyOn(console, "error").mockImplementation(() => {});
		const server = await startStudioServer({
			...files,
			exportAssetsDir: join(files.root, "missing-export-assets"),
		});
		servers.push(server);
		const response = await fetch(`${server.origin}/launch?canvas=read`);
		expect(response.status).toBe(500);
		expect(await response.json()).toEqual({
			ok: false,
			error: { code: "operation_failed", message: "Project operation failed" },
		});
		expect(logged).toHaveBeenCalledExactlyOnceWith(
			"[studio] Project operation failed",
			expect.objectContaining({ message: "Missing export asset: viewer.css" }),
		);
	});
	it("refuses RPC, editor credentials, hostile origins, wrong keys and retired file routes", async () => {
		const files = await fixture();
		const editor = await startStudioServer(files);
		servers.push(editor);
		const token = "a".repeat(43);
		const readOnly = await startStudioReadOnlyServer({
			projectDir: files.projectDir,
			getEditorOrigin: () => editor.origin,
		});
		servers.push(readOnly);
		expect(readOnly.origin).not.toBe(editor.origin);
		await writeFile(join(files.projectDir, "assets", "audio.mp3"), "0123456789");
		const audio = await hostFiles(readOnly, { "audio.mp3": ["audio/mpeg", "0123456789"] });
		const canvas = `${readOnly.origin}/canvas${new URL(audio).pathname}`;
		expect((await fetch(audio)).status).toBe(200);
		for (const [url, headers] of [
			[audio, { Authorization: `Bearer ${token}` }],
			[canvas, { Origin: "null" }],
			[audio, { Origin: "https://evil.test" }],
		] as [string, Record<string, string>][])
			expect((await fetch(url, { headers })).status).toBe(403);
		const badHost = await new Promise<number>((resolve) => {
			const req = request(audio, { headers: { Host: "localhost" } }, (res) => {
				res.resume();
				resolve(res.statusCode ?? 0);
			});
			req.end();
		});
		expect(badHost).toBe(403);
		expect(
			(
				await fetch(`${readOnly.origin}/api/rpc`, {
					method: "POST",
					headers: { Authorization: `Bearer ${token}`, Origin: editor.origin },
				})
			).status,
		).toBe(403);
		const key = new URL(audio).pathname.split("/")[2];
		expect((await fetch(audio.replace(key, token))).status).toBe(403);
		const preflight = await fetch(audio, {
			method: "OPTIONS",
			headers: { Origin: editor.origin },
		});
		expect(preflight.status).toBe(405);
		expect(preflight.headers.has("access-control-allow-origin")).toBe(false);
		expect(
			(
				await fetch(`${editor.origin}/api/session`, {
					headers: { Authorization: `Bearer ${key}` },
				})
			).status,
		).toBe(404);
		for (const origin of [readOnly.origin, editor.origin])
			for (const route of [
				"/api/session",
				`/media/${key}/assets/audio.mp3`,
				`/download/${key}/audio.mp3`,
				"/assets/audio.mp3",
			])
				expect((await fetch(`${origin}${route}`)).status, `${origin}${route}`).toBe(404);
	});
	it("serves course media with nosniff, a closed asset CSP, CORS and byte ranges", async () => {
		const files = await fixture();
		const server = await startStudioReadOnlyServer({
			projectDir: files.projectDir,
			getEditorOrigin: () => "http://127.0.0.1:9000",
		});
		servers.push(server);
		const audio = await hostFiles(server, {
			"audio.mp3": ["audio/mpeg", "0123456789"],
			"image.svg": ["image/svg+xml", "0123456789"],
		});
		for (const [name, mime] of [
			["audio.mp3", "audio/mpeg"],
			["image.svg", "image/svg+xml"],
		]) {
			const response = await fetch(new URL(name, audio), {
				headers: { Origin: "http://127.0.0.1:9000" },
			});
			expect(response.status).toBe(200);
			expect(response.headers.get("content-type")).toBe(mime);
			expect(response.headers.get("x-content-type-options")).toBe("nosniff");
			expect(response.headers.get("content-security-policy")).toContain(
				"sandbox; default-src 'none'",
			);
			expect(response.headers.get("referrer-policy")).toBe("no-referrer");
			expect(response.headers.get("cache-control")).toBe("no-store");
			expect(response.headers.get("access-control-allow-origin")).toBe("http://127.0.0.1:9000");
			await response.arrayBuffer();
		}
		for (const [range, bytes, contentRange] of [
			["bytes=2-5", "2345", "bytes 2-5/10"],
			["bytes=-3", "789", "bytes 7-9/10"],
			["bytes=8-100", "89", "bytes 8-9/10"],
		]) {
			const response = await fetch(audio, { headers: { Range: range } });
			expect(response.status).toBe(206);
			expect(response.headers.get("content-range")).toBe(contentRange);
			expect(await response.text()).toBe(bytes);
		}
		for (const range of [
			"bytes=11-",
			"bytes=-0",
			"bytes=0-1,3-4",
			"bytes=9007199254740993-",
			"bad",
		])
			expect((await fetch(audio, { headers: { Range: range } })).status).toBe(416);
		const head = await fetch(audio, { method: "HEAD", headers: { Range: "bytes=2-5" } });
		expect(head.status).toBe(206);
		expect(head.headers.get("content-length")).toBe("4");
		expect(await head.text()).toBe("");
	});
	it("confines course reads to the captured files", async () => {
		const files = await fixture();
		const server = await startStudioReadOnlyServer({
			projectDir: files.projectDir,
			getEditorOrigin: () => "http://127.0.0.1:9000",
		});
		servers.push(server);
		await writeFile(join(files.root, "private.txt"), "PRIVATE");
		const entry = await hostFiles(server, { "index.html": ["text/html; charset=utf-8", "Hello"] });
		for (const file of [
			"private.txt",
			"lesson.prax",
			"%2e%2e%2f%2e%2e%2fprivate.txt",
			"%252e%252e/private.txt",
			"%5cprivate.txt",
		]) {
			const response = await fetch(new URL(file, entry));
			expect(response.status).toBeGreaterThanOrEqual(400);
			expect(await response.text()).not.toContain("PRIVATE");
		}
	});
	it.each(["normal", "error", "hung"])(
		"hosts captured files and disposes leases with HTTP close %s",
		async (mode) => {
			const files = await fixture();
			const server = await startStudioReadOnlyServer({
				projectDir: files.projectDir,
				getEditorOrigin: () => "http://127.0.0.1:9000",
			});
			servers.push(server);
			let disposals = 0;
			const deployment: CoursePreviewDeployment = {
				format: "standalone",
				courseToken: "a".repeat(32),
				manifest: {
					version: 1,
					rendererContractVersion: 1,
					learnerStateSchemaVersion: 1,
					courseId: "course",
					revision: "b".repeat(64),
					entry: "index.html",
					pageCount: 1,
					pages: [],
					files: [
						{
							path: "index.html",
							byteLength: 5,
							mediaType: "text/html; charset=utf-8",
							sha256: "c".repeat(64),
						},
					],
				},
				openFile: async () => Readable.from([Buffer.from("Hello")]),
				dispose: async () => {
					disposals++;
				},
			};
			const lease = await server.hostCourseArtifact(deployment);
			const response = await fetch(lease.entryUrl);
			expect(await response.text()).toBe("Hello");
			expect(response.headers.get("content-security-policy")).toContain(
				"frame-ancestors http://127.0.0.1:9000",
			);
			expect(response.headers.has("access-control-allow-origin")).toBe(false);
			expect((await fetch(new URL("private.txt", lease.entryUrl))).status).toBe(404);
			if (mode !== "normal") {
				servers.pop();
				const close = Server.prototype.close;
				let releaseClose: (() => void) | undefined;
				const fault = vi.spyOn(Server.prototype, "close").mockImplementation(function (
					this: Server,
					callback,
				) {
					return close.call(this, (error) => {
						releaseClose = () => callback?.(error);
						if (mode === "error") callback?.(new Error("Read-only HTTP close failed"));
					});
				});
				const closing = server.close().catch((error: unknown) => error);
				try {
					await vi.waitFor(() => expect(disposals).toBe(1));
					if (mode === "hung") {
						await vi.waitFor(() => expect(releaseClose).toBeTypeOf("function"));
						releaseClose?.();
						expect(await closing).toBeUndefined();
					} else {
						expect(await closing).toMatchObject({
							errors: [expect.objectContaining({ message: "Read-only HTTP close failed" })],
						});
					}
				} finally {
					fault.mockRestore();
					releaseClose?.();
					await closing;
					await lease.release();
				}
				return;
			}
			await lease.release();
			await lease.release();
			expect(disposals).toBe(1);
			expect((await fetch(lease.entryUrl)).status).toBe(404);
		},
	);
	it("gives course files their own policy and grants opaque-origin reads only to captured files", async () => {
		const files = await fixture();
		const editorOrigin = "http://127.0.0.1:9000";
		const server = await startStudioReadOnlyServer({
			projectDir: files.projectDir,
			getEditorOrigin: () => editorOrigin,
		});
		servers.push(server);
		const html = "<!doctype html><script src='runtime.js'></script><main>Course</main>";
		const captured: Record<string, [mediaType: string, content: string]> = {
			"index.html": ["text/html; charset=utf-8", html],
			"runtime.js": ["text/javascript", "window.started = true"],
			"hostile.svg": [
				"image/svg+xml",
				'<svg xmlns="http://www.w3.org/2000/svg"><script href="runtime.js"/></svg>',
			],
			"course.woff2": ["font/woff2", "captured-font"],
		};
		const entryUrl = await hostFiles(server, captured);
		const policy = [
			"default-src 'self'",
			"script-src 'self'",
			"script-src-attr 'none'",
			"style-src 'self' 'unsafe-inline'",
			"img-src 'self' https: data:",
			"media-src 'self' https: data:",
			"font-src 'self' data:",
			"connect-src 'self'",
			`frame-src ${EMBED_FRAME_CSP_SOURCES.join(" ")}`,
			"object-src 'none'",
			"base-uri 'none'",
			`frame-ancestors ${editorOrigin}`,
			"sandbox allow-scripts allow-same-origin allow-forms allow-presentation allow-downloads",
		].join("; ");
		for (const query of ["", "?praxity-inspect=0", "?praxity-inspect=1"]) {
			const page = await fetch(entryUrl + query);
			expect(page.headers.get("content-security-policy")).toBe(policy);
			expect(await page.text()).toBe(html);
			const worker = await fetch(new URL(`runtime.js${query}`, entryUrl), {
				headers: { "Service-Worker": "script" },
			});
			expect(worker.status).toBe(403);
		}
		const image = await fetch(new URL("hostile.svg", entryUrl));
		expect(image.status).toBe(200);
		expect(image.headers.get("content-security-policy")).toContain("sandbox; default-src 'none'");

		const font = new URL("course.woff2", entryUrl);
		const opaque = await fetch(font, { headers: { Origin: "null" } });
		expect(opaque.status).toBe(200);
		expect(opaque.headers.get("access-control-allow-origin")).toBe("null");
		expect(opaque.headers.get("vary")).toBe("Origin");
		expect(await opaque.text()).toBe("captured-font");
		const missing = await fetch(new URL("missing.woff2", entryUrl), {
			headers: { Origin: "null" },
		});
		expect(missing.status).toBe(404);
		expect(missing.headers.has("access-control-allow-origin")).toBe(false);
		const learner = await fetch(font);
		expect(learner.headers.has("access-control-allow-origin")).toBe(false);
		expect(learner.headers.get("vary")).toBe("Origin");
	});
	it("compiles saved source without ancestor inheritance or source writes", async () => {
		const files = await fixture();
		const original = await readFile(join(files.projectDir, "lesson.prax"), "utf8");
		const retained = await retainedSession(files.projectDir, {
			exportAssetsDir: fileURLToPath(new URL("../../../resources/export-assets/", import.meta.url)),
		});
		servers.push(retained);
		const built = await retained.invoke("canvasPreviewBuild");
		expect(built.status, JSON.stringify(built)).toBe(200);
		const lessonUrl = new URL(`${built.result.pages[0].slug}.html`, built.result.entryUrl);
		const html = await (await fetch(lessonUrl)).text();
		expect(html).toContain('lang="en"');
		expect(html).toContain("Saved body.");
		expect(await readFile(join(files.projectDir, "lesson.prax"), "utf8")).toBe(original);
		await expect(readFile(join(files.projectDir, "course.yaml"))).rejects.toMatchObject({
			code: "ENOENT",
		});
	}, 60_000);
});
