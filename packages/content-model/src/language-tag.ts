const languageNames: Readonly<Record<string, string>> = {
	english: "en",
	anglais: "en",
	french: "fr",
	français: "fr",
	francais: "fr",
};

export function languageTag(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	try {
		const [tag] = Intl.getCanonicalLocales(value.trim());
		return /^[a-z]{2,3}(-|$)/u.test(tag) ? tag : undefined;
	} catch {
		return undefined;
	}
}

export function intendedLanguageTag(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const name = value.trim().toLowerCase();
	return Object.hasOwn(languageNames, name)
		? languageNames[name]
		: languageTag(value.replaceAll("_", "-"));
}
