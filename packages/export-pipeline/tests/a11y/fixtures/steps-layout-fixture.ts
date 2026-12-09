import { readLesson, serializeFrontmatter } from "@praxity/grammar";
import { DEFAULT_DESIGN_VARIANTS } from "../../../../editor-core/src/lib/themes/design-variant-defaults";
import { THEME_PRESET_DEFAULTS } from "../../../../editor-core/src/lib/themes/theme-preset-defaults";
import type { DesktopExportInput } from "../../../src/build";

const longText = Array.from(
	{ length: 30 },
	(_, index) =>
		`Step ${index + 1}: check the room booking, confirm the agenda and send the documents the group needs before the meeting starts.`,
).join("\n\n");

export function stepsLayoutFixture(): { route: string; course: DesktopExportInput } {
	const body = `# Welcome\n\nThis course walks through preparing a meeting.\n\n# Short page\n\nOne short paragraph.\n\n# Long page\n\n${longText}\n\n[Read the meeting checklist](https://example.org/meeting-checklist)\n\n# Last page\n\n${longText}\n`;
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
