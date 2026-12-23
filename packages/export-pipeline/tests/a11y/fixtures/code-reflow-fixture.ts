import { readLesson } from "@praxity/grammar";
import { splitBlocksIntoPages } from "@praxity/shared-blocks/viewer/split-pages";
import type { CourseExportInput } from "../../../src/build";

const code = `\`\`\`text
Write the opening hours, the address and the name of the person to ask for, then read the whole message aloud before you send it.
\`\`\``;

export function codeReflowFixture(locale: "en" | "fr"): CourseExportInput {
	const parsed = readLesson(`# Start

Read the first page.

# Code

1. First step

   ${code.replaceAll("\n", "\n   ")}

2. Second step

::: note
${code}
:::

::: quote
${code}
:::

::: cards
:: Plain card

${code}

:: Card with a list

1. First step

   ${code.replaceAll("\n", "\n   ")}
:::

::: cards {columns=2 style=outline}
:: Outlined card

${code}

:: Second card

Text.
:::

::: cards {layout=slides}
:: Recall card
${code}
::: back
Say the steps aloud.
:::
:::

# End

Read the last page.
`);
	if (parsed.hasErrors) throw new Error(JSON.stringify(parsed.errors));
	const content = splitBlocksIntoPages(parsed.blocks, "Code");
	for (const [index, page] of content.entries()) {
		page.lessonId = "code";
		page.lessonTitle = "Code";
		page.isFirstPageOfLesson = index === 0;
	}
	return {
		id: `code-reflow-${locale}`,
		title: "Code",
		sourceLocale: locale,
		content,
		navigationStyle: "sidebar",
	};
}
