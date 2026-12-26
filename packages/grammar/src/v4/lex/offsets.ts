function validOffset(offset: number, length: number): void {
	if (!Number.isInteger(offset) || offset < 0 || offset > length) {
		throw new RangeError(`Offset ${offset} is outside 0..${length}`);
	}
}

export function lineColumn(text: string, utf16Offset: number): { line: number; column: number } {
	validOffset(utf16Offset, text.length);
	let line = 1;
	let lineStart = 0;
	for (let index = 0; index < utf16Offset; index++) {
		if (text[index] === "\r" && text[index + 1] === "\n") {
			if (index + 1 >= utf16Offset) break;
			index++;
		} else if (text[index] !== "\n" && text[index] !== "\r") {
			continue;
		}
		line++;
		lineStart = index + 1;
	}
	return { line, column: utf16Offset - lineStart + 1 };
}
