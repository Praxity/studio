import { describe, expect, it, vi } from "vitest";
import type { DesktopExportInput } from "../src/build";
import { createCourseContext } from "../src/preview/course-context";

function input(texts: string[], paths: string[]): DesktopExportInput {
	return {
		courseId: "context-course",
		frontmatter: { title: "Context course", lang: "en" },
		config: { completionThreshold: 0.8 },
		locale: "en",
		viewerVersion: "test",
		resolvedAssets: new Map(paths.map((name) => [name, new Uint8Array([1])])),
		blocks: texts.flatMap((content, index) => [
			{
				id: `page-${index}`,
				type: "pageBreak" as const,
				data: { id: `page-${index}`, title: `Page ${index}` },
			},
			{ id: `text-${index}`, type: "text" as const, data: { content } },
		]),
	};
}

describe("P1 course context", () => {
	it.each([1, 256])("scans the course JSON once with %i available assets", async (count) => {
		const course = input(
			["assets/0.svg", "assets/0.svg"],
			Array.from({ length: count }, (_, id) => `assets/${id}.svg`),
		);
		let scans = 0;
		const includes = String.prototype.includes;
		const record = (serialized: string) => {
			if (serialized.startsWith("[") && includes.call(serialized, '"text-0"')) scans++;
		};
		const matchAll = String.prototype.matchAll;
		const includesSpy = vi.spyOn(String.prototype, "includes").mockImplementation(function (
			this: string,
			...args
		) {
			record(String(this));
			return includes.apply(this, args);
		});
		const matchAllSpy = vi.spyOn(String.prototype, "matchAll").mockImplementation(function (
			this: string,
			...args
		) {
			record(String(this));
			return matchAll.apply(this, args);
		});
		let context: Awaited<ReturnType<typeof createCourseContext>>;
		try {
			context = await createCourseContext(course);
		} finally {
			includesSpy.mockRestore();
			matchAllSpy.mockRestore();
		}
		expect(scans).toBe(1);
		expect([...(context.referencedDesktopAssetPaths ?? [])]).toEqual(["assets/0.svg"]);
	});

	it.each([
		{
			text: "assets/a.png assets/a.pngx assets/a assets/ab.png",
			paths: ["assets/a", "assets/a.png", "a.png", "assets/ab.png", ""],
			expected: ["assets/a", "assets/a.png", "a.png", "assets/ab.png", ""],
		},
		{
			text: "plain a.aa [file] é",
			paths: ["plain", "a", "a.aa", "[file]", "é"],
			expected: ["plain", "a", "a.aa", "[file]", "é"],
		},
		{
			text: "assets/abab/assets/ab",
			paths: ["assets/ab", "assets/abab", "ab", "abab", "b/assets"],
			expected: ["assets/ab", "assets/abab", "ab", "abab", "b/assets"],
		},
		{
			text: "assets/a+b[1].svg assets/é😀.svg assets/%C3%A9.svg assets/雪.svg",
			paths: [
				"assets/a+b[1].svg",
				"assets/é😀.svg",
				"assets/%C3%A9.svg",
				"assets/雪.svg",
				"assets/é.svg",
				"assets/aab1.svg",
			],
			expected: ["assets/a+b[1].svg", "assets/é😀.svg", "assets/%C3%A9.svg", "assets/雪.svg"],
		},
		{
			text: 'assets/a"b.svg assets/a\nb.svg assets/a%20b.svg',
			paths: ['assets/a"b.svg', "assets/a\nb.svg", "assets/a%20b.svg", "assets/a b.svg"],
			expected: ["assets/a%20b.svg"],
		},
		{ text: "assets/absent.svg", paths: [], expected: [] },
		{ text: "", paths: [""], expected: [""] },
	])("packages literal JSON asset matches for $text", async ({ text, paths, expected }) => {
		const context = await createCourseContext(input([text], paths));
		expect([...(context.referencedDesktopAssetPaths ?? [])]).toEqual(expected);
	});

	it("keeps the asset inventory order when packaging embedded paths", async () => {
		const paths = [
			"assets/ab",
			"assets/abab",
			"ab",
			"abab",
			"b/assets",
			"",
			"é",
			"assets/%C3%A9.svg",
			"absent",
		];
		const context = await createCourseContext(
			input(["assets/abab/assets/ab assets/%C3%A9.svg é"], paths),
		);
		expect([...(context.referencedDesktopAssetPaths ?? [])]).toEqual(paths.slice(0, -1));
	});

	it.each([{ requireKnowledgeChecks: true }, { passingScore: 0.8 }])(
		"refuses a hidden required question when the course sets %j",
		async (setting) => {
			const course = input([], []);
			course.config = { ...course.config, ...setting };
			course.blocks = [
				{
					id: "question",
					type: "assessment",
					data: {
						assessmentType: "choice",
						gradingMode: "exact",
						hide: true,
						response: {
							type: "choice",
							selectionMode: "single",
							options: [
								{ id: "yes", text: "Yes", isCorrect: true },
								{ id: "no", text: "No" },
							],
						},
					},
				},
			];
			await expect(createCourseContext(course)).rejects.toThrow(
				'Required knowledge check "question" is hidden or conditional.',
			);
		},
	);
});
