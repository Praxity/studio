const SHORT_IDENTIFIER = /^[\w.]{1,250}$/;
const LINE_BREAK = /[\n\r\u2028\u2029]/;

export function moodleStoresScorm2004Response(type: string, response: string): boolean {
	if (LINE_BREAK.test(response)) return false;
	const entries = response.split("[,]");
	const identifiers = (values: string[]) => values.every((value) => SHORT_IDENTIFIER.test(value));
	switch (type) {
		case "choice":
			return (
				entries.length <= 36 && identifiers(entries) && new Set(entries).size === entries.length
			);
		case "sequencing":
			return entries.length <= 36 && identifiers(entries);
		case "matching":
			return (
				entries.length <= 36 &&
				entries.every((entry) => {
					const pair = entry.split("[.]");
					return pair.length === 2 && identifiers(pair);
				})
			);
		case "likert":
			return identifiers([response]);
		case "other":
		case "long-fill-in":
			return response.length <= 4000;
		default:
			throw new Error(`No Moodle rule recorded for ${type}`);
	}
}

export function moodleStoresScorm12Response(type: string, response: string): boolean {
	return ["choice", "fill-in", "performance"].includes(type) && response.length <= 255;
}
