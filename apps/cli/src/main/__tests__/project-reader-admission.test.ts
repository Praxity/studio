import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { DEFAULT_PROJECT_CONFIG } from "@praxity/editor-core/types";
import type { CoursePdfLesson } from "@praxity/format-renderers/pipelines/course-pdf";
import { afterEach, expect, it, vi } from "vitest";
import { resolvePdfAssets } from "../export/resolve-pdf-assets";
import { readProjectConfig, resolveCompletionSettings } from "../project-config";
import { writeProjectFiles } from "../project-file-transactions";

const capture = vi.hoisted(() => ({
	target: "",
	arrived: () => {},
	gate: Promise.resolve(),
	holdMs: 0,
}));
vi.mock("node:fs/promises", async (original) => {
	const fs = await original<typeof import("node:fs/promises")>();
	return {
		...fs,
		rename: async (...args: Parameters<typeof fs.rename>) => {
			await fs.rename(...args);
			if (capture.holdMs && String(args[1]).includes(".capture-")) await delay(capture.holdMs);
			if (String(args[0]) === capture.target && String(args[1]).includes(".capture-")) {
				capture.arrived();
				await capture.gate;
			}
		},
	};
});
const roots: string[] = [];
afterEach(async () => {
	capture.target = "";
	capture.holdMs = 0;
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const source = "---\nid: reader\ntitle: Saved\n---\n\n# First\n\nAuthored bytes.\n";
const config = JSON.stringify({
	...DEFAULT_PROJECT_CONFIG,
	export: { ...DEFAULT_PROJECT_CONFIG.export, completionThreshold: 0.87 },
});
const state = JSON.stringify({
	cursor: { line: 2, ch: 3 },
	panelLayout: "editor-only",
	activePanel: "files",
	panelWidths: { left: 240, right: 300 },
	recentExportPath: null,
});
const pdfLessons: CoursePdfLesson[] = [
	{
		id: "reader",
		title: "Saved",
		locale: "en",
		blocks: [{ id: "hero", type: "image", data: { src: "/assets/hero.png", alt: "Diagram" } }],
	},
];

async function fixture() {
	const parent = await mkdtemp(join(tmpdir(), "project-readers-"));
	roots.push(parent);
	const root = join(parent, "course");
	await mkdir(join(root, "assets"), { recursive: true });
	await mkdir(join(root, ".praxity"));
	await Promise.all([
		writeFile(join(root, "course.prax"), source),
		writeFile(join(root, "course.yaml"), "id: reader\nlessons: [course.prax]\n"),
		writeFile(join(root, "praxity.json"), config),
		writeFile(join(root, "assets", "hero.png"), "AUTHORED ASSET"),
		writeFile(join(root, ".praxity", "state.json"), state),
	]);
	return { root };
}

async function duringCapture(
	root: string,
	target: string,
	content: string,
	read: () => Promise<unknown>,
	hold = 75,
) {
	let release = () => {};
	const arrived = new Promise<void>((resolve) => {
		capture.arrived = resolve;
	});
	capture.gate = new Promise<void>((resolve) => {
		release = resolve;
	});
	capture.target = join(root, target);
	const write = writeProjectFiles(root, [{ path: target, content }]);
	await arrived;
	let settled = false;
	const result = read()
		.then(
			(value) => ({ value }),
			(error: unknown) => ({ error }),
		)
		.finally(() => {
			settled = true;
		});
	try {
		await delay(hold);
		expect(settled, "Reader completed while the authored target was captured").toBe(false);
	} finally {
		release();
		await write;
	}
	return result;
}

const cases = [
	["config", "praxity.json"],
	["completion settings", "praxity.json"],
	["PDF asset", "assets/hero.png"],
] as const;
for (const [name, target] of cases) {
	it(`admits ${name} reads during a journal capture`, async () => {
		const { root } = await fixture();
		const readers: Record<string, () => Promise<unknown>> = {
			config: () => readProjectConfig(root),
			"completion settings": () =>
				resolveCompletionSettings({ projectDir: root, fallbackCompletionThreshold: 0.5 }),
			"PDF asset": () => resolvePdfAssets(root, pdfLessons, false),
		};
		const content = await readFile(join(root, target), "utf8");
		const result = await duringCapture(root, target, content, readers[name]);
		const expected = await readers[name]();
		expect(result).toEqual({ value: expected });
	});
}

it("stress polls authored files through the reader interfaces while saving", async () => {
	const { root } = await fixture();
	const readers: Record<string, () => Promise<boolean>> = {
		"raw disk": async () =>
			(await readFile(join(root, "course.prax"), "utf8")).includes("Authored bytes"),
		config: async () => (await readProjectConfig(root)).export.completionThreshold === 0.87,
		"completion settings": async () =>
			(await resolveCompletionSettings({ projectDir: root, fallbackCompletionThreshold: 0.5 }))
				.completionThreshold === 0.87,
		"PDF asset": async () =>
			Buffer.from(
				(await resolvePdfAssets(root, pdfLessons, false)).get("/assets/hero.png") ?? [],
			).toString() === "AUTHORED ASSET",
	};
	const rates = Object.fromEntries(
		Object.keys(readers).map((name) => [name, { reads: 0, failures: 0 }]),
	);
	let running = true;
	const polls = Object.entries(readers).map(async ([name, read]) => {
		while (running) {
			rates[name].reads++;
			try {
				if (!(await read())) rates[name].failures++;
			} catch {
				rates[name].failures++;
			}
			await delay(1);
		}
	});
	capture.holdMs = 10;
	try {
		for (let index = 0; index < Number(process.env.PRAXITY_READER_STRESS_SAVES ?? 3); index++) {
			await writeProjectFiles(root, [
				{ path: "course.prax", content: `${source}\nSave ${index}.\n` },
				{ path: "praxity.json", content: config },
				{ path: "assets/hero.png", content: "AUTHORED ASSET" },
				{ path: ".praxity/state.json", content: state },
			]);
		}
	} finally {
		running = false;
		await Promise.all(polls);
	}
	console.log("READER_STRESS", JSON.stringify(rates));
	if (process.env.PRAXITY_READER_STRESS_OUTPUT)
		await writeFile(process.env.PRAXITY_READER_STRESS_OUTPUT, JSON.stringify(rates, null, 2));
	for (const [name, rate] of Object.entries(rates)) {
		expect(rate.reads, name).toBeGreaterThan(0);
		if (name !== "raw disk") expect(rate.failures, name).toBe(0);
	}
}, 60000);
