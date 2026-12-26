import { resolveLocale } from "@praxity/shared-blocks/i18n/locale";

const LABELS = { en: "Your answers and sign-out", fr: "Vos réponses et déconnexion" };
const DIVIDER = '<hr class="praxity-native-reference-divider" />';
const PLACES: readonly (readonly [RegExp, (link: string) => string])[] = [
	[/<\/div><\/nav><\/div>(?=\s*<div role="complementary" id="deck-sidebar")/, (link) => link],
	[
		/<\/nav>(?=\s*<button type="button" class="praxity-native-nav-backdrop")/,
		(link) => `${DIVIDER}<div class="praxity-native-reference">${link}</div>`,
	],
	[/(?<=<nav class="praxity-outline-fallback"(?:(?!<\/nav>)[\s\S])*)<\/nav>/, (link) => link],
	[/<\/main>(?![\s\S]*<\/main>)/, (link) => `${DIVIDER}<p>${link}</p>`],
];

export function linkLearnerPage(html: string, filePath: string): string {
	const label = LABELS[resolveLocale(/<html\b[^>]*\slang="([^"]*)"/.exec(html)?.[1] ?? "en")];
	const link = `<a class="deck-glossary-link" href="/start?to=${encodeURIComponent(`/${filePath}`)}">${label}</a>`;
	for (const [end, wrap] of PLACES)
		if (end.test(html)) return html.replace(end, (closing) => wrap(link) + closing);
	throw new Error(`No place for the learner page link: ${filePath}`);
}
