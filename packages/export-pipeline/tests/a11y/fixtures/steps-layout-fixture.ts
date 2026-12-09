import { readLesson, serializeFrontmatter } from "@praxity/grammar";
import { DEFAULT_DESIGN_VARIANTS } from "../../../../editor-core/src/lib/themes/design-variant-defaults";
import { THEME_PRESET_DEFAULTS } from "../../../../editor-core/src/lib/themes/theme-preset-defaults";
import type { DesktopExportInput } from "../../../src/build";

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
