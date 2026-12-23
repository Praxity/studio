import assert from "node:assert/strict";
import { fstatSync } from "node:fs";
import fsp from "node:fs/promises";
import { get, type IncomingMessage } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CoursePreviewDeployment } from "@praxity/export-pipeline";
import { persistFixtureIdentity } from "../../../test-utils/identity-fixture";
import { startStudioReadOnlyServer } from "../../studio/read-only-server";
import { startStudioServer } from "../../studio/server";

const root = await fsp.mkdtemp(join(tmpdir(), "studio-stream-process-"));
const projectDir = join(root, "project");
await fsp.mkdir(join(projectDir, "assets"), { recursive: true });
await fsp.writeFile(join(projectDir, "lesson.prax"), "# Lesson\n\nBody.\n");
const bytes = Buffer.alloc(32 * 1024 * 1024, "x");
const asset = join(projectDir, "assets", "large.mp4");
await fsp.writeFile(asset, bytes);

const descriptors: { fd: number; closed: boolean; closeCalls: number }[] = [];
const open = fsp.open;
fsp.open = async (...args) => {
	const file = await open(...args);
	if (String(args[0]) === asset) {
		const descriptor = { fd: file.fd, closed: false, closeCalls: 0 };
		descriptors.push(descriptor);
		const close = file.close.bind(file);
		file.close = async () => {
			descriptor.closeCalls++;
			await close();
			descriptor.closed = true;
		};
	}
	return file;
};
syncBuiltinESMExports();

function midBody(url: string, headers?: Record<string, string>): Promise<IncomingMessage> {
	return new Promise((resolve, reject) => {
		const req = get(url, { agent: false, headers }, (res) => {
			res.on("error", () => {});
			assert.equal(res.statusCode, 200);
			res.once("data", () => {
				res.pause();
				resolve(res);
			});
		});
		req.on("error", reject);
	});
}

await persistFixtureIdentity(projectDir);
const server = await startStudioReadOnlyServer({ projectDir, getEditorOrigin: () => "" });
const editor = await startStudioServer({ projectDir });
const openResponse = (url: string) => midBody(url);
const deploymentStreams = new Set<import("node:stream").Readable>();
let latestPreviewStream: import("node:stream").Readable | undefined;
const deployment: CoursePreviewDeployment = {
	format: "standalone",
	courseToken: "a".repeat(32),
	manifest: {
		version: 1,
		rendererContractVersion: 1,
		learnerStateSchemaVersion: 1,
		courseId: "stream-fixture",
		revision: "b".repeat(64),
		entry: "index.html",
		pageCount: 1,
		pages: [],
		files: [
			["index.html", "text/html"],
			["large.mp4", "video/mp4"],
			["large.zip", "application/zip"],
			["second.zip", "application/zip"],
		].map(([path, mediaType]) => ({
			path,
			byteLength: bytes.length,
			mediaType,
			sha256: "c".repeat(64),
		})),
	},
	openFile: async (_path, range) => {
		const file = await fsp.open(asset, "r");
		const stream = file.createReadStream(range);
		latestPreviewStream = stream;
		deploymentStreams.add(stream);
		stream.once("close", () => deploymentStreams.delete(stream));
		return stream;
	},
	dispose: async () => {
		assert.equal(deploymentStreams.size, 0, "Deployment disposed with a response in flight");
		for (const stream of deploymentStreams) stream.destroy();
		await Promise.all(
			[...deploymentStreams].map(
				(stream) => new Promise<void>((resolve) => stream.once("close", resolve)),
			),
		);
	},
};
const hosted = await server.hostCourseArtifact(deployment);
const urls = ["index.html", "large.mp4", "large.zip", "second.zip"].map(
	(name) => new URL(name, hosted.entryUrl).href,
);
try {
	const failed = await midBody(hosted.entryUrl);
	const failedClosed = new Promise<void>((resolve) => failed.once("close", resolve));
	failed.resume();
	latestPreviewStream?.destroy(new Error("EIO: response read failed"));
	await failedClosed;
	assert.equal(failed.complete, false, "A failed body must not report complete delivery");
	for (let iteration = 0; iteration < 20; iteration++) {
		const responses = await Promise.all(urls.map(openResponse));
		for (const response of responses) response.destroy();
	}
	const preview = await midBody(hosted.entryUrl);
	await hosted.release();
	preview.destroy();
	await server.hostCourseArtifact(deployment);
	const active = await Promise.all(
		Array.from({ length: 16 }, (_, index) => openResponse(urls[index % 4])),
	);
	await Promise.all([server.close(), editor.close()]);
	for (const response of active) response.destroy();
	assert.ok(descriptors.length > 40);
	for (const descriptor of descriptors) {
		assert.equal(descriptor.closed, true);
		assert.equal(descriptor.closeCalls, 1);
		assert.throws(() => fstatSync(descriptor.fd), { code: "EBADF" });
	}
	console.log(JSON.stringify({ disconnects: 80, descriptors: descriptors.length, closed: true }));
} finally {
	await Promise.all([server.close(), editor.close()]);
	await fsp.rm(root, { recursive: true, force: true });
}
