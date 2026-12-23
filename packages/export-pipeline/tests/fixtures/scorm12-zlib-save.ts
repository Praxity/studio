import { crc32 } from "node:zlib";
import { strToU8, zlibSync } from "fflate";
import type { Scorm12SuspendData } from "../../src/scorm/scorm12-suspend-data";

export function zlibSave(data: Scorm12SuspendData): string {
	const bytes = strToU8(JSON.stringify(data));
	const compressed = zlibSync(bytes);
	return JSON.stringify({
		encoding: "praxity-zlib-1",
		size: bytes.length,
		crc32: crc32(bytes),
		compressedCrc32: crc32(compressed),
		data: Buffer.from(compressed).toString("base64"),
	});
}
