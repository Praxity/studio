export function normalizeHex(hex: string): string | null {
	const value = hex.trim();
	const short = /^#([0-9a-fA-F]{3})$/.exec(value);
	if (short) {
		return `#${short[1]
			.split("")
			.map((digit) => digit + digit)
			.join("")
			.toLowerCase()}`;
	}

	const long = /^#([0-9a-fA-F]{6})$/.exec(value);
	if (!long) return null;
	return `#${long[1].toLowerCase()}`;
}
