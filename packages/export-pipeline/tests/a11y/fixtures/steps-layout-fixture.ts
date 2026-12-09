import { readLesson, serializeFrontmatter } from "@praxity/grammar";
import { DEFAULT_DESIGN_VARIANTS } from "../../../../editor-core/src/lib/themes/design-variant-defaults";
import { THEME_PRESET_DEFAULTS } from "../../../../editor-core/src/lib/themes/theme-preset-defaults";
import type { CourseExportInput, DesktopExportInput } from "../../../src/build";

const paragraphs = (from: number, count: number) =>
	Array.from(
		{ length: count },
		(_, index) =>
			`Step ${from + index}: check the room booking, confirm the agenda and send the documents the group needs before the meeting starts.`,
	).join("\n\n");
const longText = paragraphs(1, 30);
const longPage = `${paragraphs(1, 15)}\n\n[Read the agenda](https://example.org/agenda)\n\n${paragraphs(16, 15)}\n\n::: accordion\n:: Before the meeting\nBook the room early.\n\n[Book the room](https://example.org/room)\n:::\n\n[Read the meeting checklist](https://example.org/meeting-checklist)`;

export function stepsLayoutFixture(): { route: string; course: DesktopExportInput } {
	const body = `# Welcome\n\nThis course walks through preparing a meeting.\n\n# Short page\n\nOne short paragraph.\n\n# Long page\n\n${longPage}\n\n# Last page\n\n${longText}\n`;
	const parsed = readLesson(
		serializeFrontmatter(
			{
				title: "Meeting preparation",
				lang: "en",
				design: {
					...DEFAULT_DESIGN_VARIANTS,
					...THEME_PRESET_DEFAULTS.standard,
					colorMode: "light",
					navArchetype: "steps",
				},
			},
			body,
		),
	);
	return {
		route: "steps-layout",
		course: {
			courseId: "steps-layout",
			blocks: parsed.blocks,
			frontmatter: parsed.frontmatter ?? {},
			config: { completionThreshold: 0.8 },
			resolvedAssets: new Map(),
			viewerVersion: "local",
			locale: "en",
		},
	};
}

export const STEPS_LESSONS = ["Planning", "Running"];

export function stepsLessonsCourse(topBar = true): CourseExportInput {
	return {
		id: topBar ? "steps-lessons" : "steps-lessons-no-top-bar",
		title: "Steps lessons",
		sourceLocale: "en",
		navigationStyle: "steps",
		...(topBar ? {} : { navToggles: { navTopBar: false } }),
		content: STEPS_LESSONS.flatMap((lessonTitle, lesson) =>
			Array.from({ length: 2 }, (_, page) => ({
				id: `steps-lesson-${lesson}-page-${page}`,
				lessonId: `steps-lesson-${lesson}`,
				lessonTitle,
				isFirstPageOfLesson: page === 0,
				title: `${lessonTitle} step ${page + 1}`,
				blocks: [
					{
						id: `steps-heading-${lesson}-${page}`,
						type: "heading" as const,
						data: { content: `${lessonTitle} step ${page + 1}`, level: 1 },
					},
					{
						id: `steps-term-${lesson}-${page}`,
						type: "text" as const,
						data: { content: `[Agenda ${lesson}]{A list of what the meeting covers.}` },
					},
				],
			})),
		),
	};
}
