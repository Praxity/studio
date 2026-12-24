import { escapeHtml } from "@praxity/content-model/constants";
import { previewMessages } from "../../shared/preview-messages";
import type { LessonDiagnostic } from "../export/lesson-diagnostics";

export interface LessonErrorReport {
	locale: "en" | "fr";
	errors: readonly Pick<LessonDiagnostic, "file" | "line" | "message">[];
}

const STYLE = `
:root { color-scheme: light dark; --text: #1a1a1a; --page: #fff; --rule: #767676; --link: #0b57d0; }
@media (prefers-color-scheme: dark) { :root { --text: #e8e8e8; --page: #1b1b1b; --rule: #949494; --link: #8ab4f8; } }
body { margin: 0; font: 1rem/1.6 system-ui, sans-serif; color: var(--text); background: var(--page); }
main { max-width: 44rem; margin: 0 auto; padding: 2rem 1.25rem; overflow-wrap: anywhere; }
h1 { margin: 0 0 0.5rem; font-size: 1.75rem; line-height: 1.25; }
h2 { margin: 2rem 0 0.5rem; font-size: 1.125rem; }
ul { margin: 0 0 2rem; padding: 0; list-style: none; }
li { padding: 0.75rem 0; border-top: 1px solid var(--rule); }
strong { display: block; }
a { display: inline-block; margin-right: 1.5rem; padding: 0.5rem 0; color: var(--link); }
a:focus-visible { outline: 3px solid currentColor; outline-offset: 2px; }
`;

export function lessonErrorPage({ locale, errors }: LessonErrorReport, courseUrl?: string): string {
	const text = previewMessages[locale].lessonErrors;
	const one = errors.length === 1;
	const title = one ? text.titleOne : text.title.replace("{count}", String(errors.length));
	const lessons = [...new Set(errors.map(({ file }) => file))].map((file) => {
		const items = errors
			.filter((error) => error.file === file)
			.map(
				({ line, message }) =>
					`<li><strong>${text.line.replace("{line}", String(line))}</strong> ${escapeHtml(message)}</li>`,
			);
		return `<h2>${escapeHtml(file)}</h2>\n<ul role="list">\n${items.join("\n")}\n</ul>`;
	});
	return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>${title}</h1>
<p>${one ? text.exportOne : text.export}</p>
${lessons.join("\n")}
<a href="/">${text.checkAgain}</a>
${courseUrl ? `<a href="${escapeHtml(courseUrl)}" aria-describedby="note">${text.openAnyway}</a>\n<p id="note">${text.openNote}</p>` : ""}
</main>
</body>
</html>
`;
}
