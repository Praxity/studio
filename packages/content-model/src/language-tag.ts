export function languageTag(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	try {
		const [tag] = Intl.getCanonicalLocales(value.trim());
		return /^[a-z]{2,3}(-|$)/u.test(tag) ? tag : undefined;
	} catch {
		return undefined;
	}
}
