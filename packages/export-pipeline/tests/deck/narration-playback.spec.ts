import { createServer, type Server, type ServerResponse } from "node:http";
import { expect, type Page, test } from "@playwright/test";
import { readLesson } from "@praxity/grammar";
import { splitBlocksIntoPages } from "@praxity/shared-blocks/viewer/split-pages";
import AdmZip from "adm-zip";
import { type CourseExportInput, compileCourse, deployCourse } from "../../src/build";
import { serveFixtureBytes } from "../fixtures/http-bytes";
import { silentWav } from "../fixtures/silent-audio";

type Network = "working" | "unavailable" | "partial";
type View = "pages" | "slides";

const files = new Map<string, Buffer>();
const entries = new Map<View, string>();
const networks = new Map<
	string,
	{ state: Network; requests: number; unfinished: ServerResponse[]; recording?: Buffer }
>();
let server: Server;
let origin: string;

function course(view: View): CourseExportInput {
	const parsed = readLesson(
		"---\ntitle: Garden visits\nlang: en\n---\n\n# Plan the visit\n\nChoose a dry morning.\n\n::: choice When should the group visit? {required=false}\n(x) On a dry morning\n( ) During a storm\n:::\n\n# Read alone\n\nThis page has no recording.\n",
	);
	expect(parsed.hasErrors).toBe(false);
	const pages = splitBlocksIntoPages(parsed.blocks, "Garden visits");
	pages.forEach((page, index) => {
		page.id = `page-${index + 1}`;
		page.lessonId = "garden";
		page.lessonTitle = "Garden visits";
		page.isFirstPageOfLesson = index === 0;
		page.narrationEnabled = index === 0;
		page.data = { ...page.data, narrationDisabled: true };
		for (const block of page.blocks)
			block.data =
				index === 0 && block.type === "text"
					? { ...block.data, narrationAudio: "https://narration.example/passage.wav" }
					: { ...block.data, narrationDisabled: true };
	});
	return {
		id: `narration-playback-${view}`,
		title: "Garden visits",
		sourceLocale: "en",
		navigationStyle: view === "slides" ? "slides" : "sidebar",
		...(view === "slides" ? { moduleDeck: {} } : {}),
		content: pages,
	};
}

test.beforeAll(async () => {
	const audio = silentWav(20);
	const originalFetch = globalThis.fetch;
	globalThis.fetch = (input, options) =>
		String(input).startsWith("https://narration.example/")
			? Promise.resolve(
					new Response(new Uint8Array(audio), { headers: { "Content-Type": "audio/wav" } }),
				)
			: originalFetch(input, options);
	try {
		for (const view of ["pages", "slides"] as const) {
			const artifact = await compileCourse(course(view), { mode: "source" });
			try {
				const deployment = await deployCourse(artifact, { format: "html" });
				if (!("zip" in deployment)) throw new Error("Expected HTML package");
				for (const file of new AdmZip(deployment.zip).getEntries())
					if (!file.isDirectory) files.set(`/${view}/${file.entryName}`, file.getData());
				entries.set(view, `/${view}/${artifact.manifest.pages[0].slug}.html`);
			} finally {
				await artifact.dispose();
			}
		}
	} finally {
		globalThis.fetch = originalFetch;
	}
	const types: Record<string, string> = {
		html: "text/html",
		js: "text/javascript",
		css: "text/css",
		wav: "audio/wav",
		json: "application/json",
		woff2: "font/woff2",
	};
	server = createServer((request, response) => {
		const [, key, path] =
			/^\/([^/]+)(\/.*)$/.exec(new URL(request.url ?? "/", "http://localhost").pathname) ?? [];
		let bytes = files.get(path);
		const network = networks.get(key);
		if (!bytes || !network) {
			response.writeHead(404).end();
			return;
		}
		response.setHeader(
			"Content-Type",
			types[path.split(".").at(-1) ?? ""] ?? "application/octet-stream",
		);
		if (path.endsWith(".wav")) {
			bytes = network.recording ?? bytes;
			network.requests += 1;
			response.setHeader("Cache-Control", "no-store");
			if (network.state === "unavailable") {
				response.writeHead(503).end();
				return;
			}
			if (network.state === "partial") {
				network.unfinished.push(response);
				const start = Number(/^bytes=(\d+)-/.exec(request.headers.range ?? "")?.[1] ?? 0);
				response.writeHead(206, {
					"Accept-Ranges": "bytes",
					"Content-Length": bytes.length - start,
					"Content-Range": `bytes ${start}-${bytes.length - 1}/${bytes.length}`,
				});
				response.write(bytes.subarray(start, Math.max(start, Math.floor(bytes.length * 0.6))));
				return;
			}
		}
		serveFixtureBytes(request, response, bytes);
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

test.afterAll(async () => {
	if (server) await new Promise<void>((done) => server.close(() => done()));
});

async function open(page: Page, view: View, state: Network, recording?: Buffer) {
	const key = crypto.randomUUID();
	const network = { state, requests: 0, unfinished: [] as ServerResponse[], recording };
	networks.set(key, network);
	await page.goto(`${origin}/${key}${entries.get(view)}`);
	if (view === "slides")
		await expect(page.locator(".praxity-deck")).toHaveAttribute("data-ready", "true");
	else await page.getByRole("button", { name: "Listen", exact: true }).click();
	return {
		network,
		audio: page.locator("audio[data-narration-player]"),
		transport: page.locator(".praxity-narration-transport button"),
	};
}

for (const view of ["pages", "slides"] as const) {
	test(`${view}: Play requests a failed recording again and then plays it`, async ({ page }) => {
		const { network, audio, transport } = await open(page, view, "unavailable");
		await expect
			.poll(() => audio.evaluate((element: HTMLAudioElement) => element.error?.code))
			.toBe(4);
		await transport.focus();
		const status = page.locator("#deck-status");
		if (view === "slides")
			await page.evaluate(() => {
				const spoken: string[] = [];
				Object.assign(window, { spoken });
				const target = document.querySelector("#deck-status");
				if (!target) throw new Error("Missing playback status");
				new MutationObserver(() => spoken.push(target.textContent ?? "")).observe(target, {
					childList: true,
				});
			});

		await expect(page.locator("[aria-valuetext='Narration duration unavailable']")).toHaveCount(1);
		const before = network.requests;
		await page.keyboard.press("Enter");
		await expect.poll(() => network.requests).toBeGreaterThan(before);
		await expect(transport).toHaveAccessibleName("Play");
		await expect
			.poll(() => audio.evaluate((element: HTMLAudioElement) => element.error?.code))
			.toBe(4);
		if (view === "slides") {
			await expect(status).toHaveText("Playback stopped. Select Play to retry.");
			expect(await page.evaluate(() => (window as unknown as { spoken: string[] }).spoken)).toEqual(
				["", "Playback stopped. Select Play to retry."],
			);
		}
		const settled = network.requests;
		await page.waitForTimeout(1_500);
		expect(network.requests).toBe(settled);
		expect(settled - before).toBeLessThanOrEqual(2);

		network.state = "working";
		await transport.evaluate((button: HTMLButtonElement) => {
			button.click();
			button.click();
		});
		await expect(transport).toHaveAccessibleName("Pause");
		await expect
			.poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime))
			.toBeGreaterThan(0.2);
		await expect(transport).toBeFocused();
		if (view === "slides") await expect(status).toBeEmpty();
	});

	test(`${view}: Play continues a recording that lost its connection partway`, async ({ page }) => {
		const { network, audio, transport } = await open(
			page,
			view,
			"partial",
			silentWav(30, 96_000, 2),
		);
		await transport.focus();
		await page.keyboard.press("Enter");
		await expect
			.poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime))
			.toBeGreaterThan(0.6);
		network.state = "unavailable";
		for (const response of network.unfinished) response.destroy();
		await page.waitForFunction(
			() => document.querySelector<HTMLAudioElement>("audio[data-narration-player]")?.error,
		);
		await expect(transport).toHaveAccessibleName("Play");
		const position = Number(
			await page.getByRole("slider", { name: "Position in narration" }).inputValue(),
		);
		expect(position).toBeGreaterThan(0.2);
		await audio.evaluate((element: HTMLAudioElement) =>
			element.addEventListener(
				"playing",
				() => {
					element.dataset.resumedAt = String(element.currentTime);
				},
				{ once: true },
			),
		);
		network.state = "working";
		await page.keyboard.press("Enter");
		await expect(transport).toHaveAccessibleName("Pause");
		await expect(audio).toHaveAttribute("data-resumed-at", /\d/);
		expect(Number(await audio.getAttribute("data-resumed-at"))).toBeGreaterThan(position - 0.1);
		await expect
			.poll(() => audio.evaluate((element: HTMLAudioElement) => element.currentTime))
			.toBeGreaterThan(position + 0.2);
		await expect(transport).toBeFocused();
	});

	test(`${view}: Play repeats the last recording when a question follows it`, async ({ page }) => {
		const { audio, transport } = await open(page, view, "working");
		await transport.focus();
		await page.keyboard.press("Enter");
		await expect(transport).toHaveAccessibleName("Pause");
		await audio.evaluate((element: HTMLAudioElement) => {
			element.currentTime = element.duration - 0.2;
		});
		await expect(transport).toHaveAccessibleName("Play");
		await expect(audio).toHaveJSProperty("ended", true);
		await page.keyboard.press("Enter");
		await expect(transport).toHaveAccessibleName("Pause");
		await expect(audio).toHaveJSProperty("paused", false);
		expect(await audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeLessThan(
			10,
		);
		await expect(transport).toBeFocused();
	});
}
