import { crc32 } from "node:zlib";
import { strToU8, zlibSync } from "fflate";
import { expect, it } from "vitest";
import {
	parseScorm12SuspendData,
	serializeScorm12CompactSuspendData,
} from "../src/scorm/scorm12-suspend-data";
import { zlibSave } from "./fixtures/scorm12-zlib-save";

it("reads legacy JSON and leaves small payloads byte-identical", () => {
	const data = { visitedPages: ["page"], interactions: [], custom: '{"answer":"kept"}' };
	const raw = '{"visitedPages":["page"],"interactions":[],"custom":"{\\"answer\\":\\"kept\\"}"}';
	expect(serializeScorm12CompactSuspendData(data)).toBe(raw);
	expect(parseScorm12SuspendData(raw)).toEqual(data);
});

it("still reads progress an earlier version compressed, including Unicode and unrelated data", () => {
	const data = {
		visitedPages: ["page"],
		interactions: [{ id: "q", response: "arrêt", timestamp: 1800000000000 }],
		custom: JSON.stringify({
			blockState: { q: { assessmentType: "choice", answer: ["日本語", "arrêt"] } },
			reflection: "Réponse 日本語 🧪".repeat(400),
			variables: { count: 3 },
		}),
	};
	expect(parseScorm12SuspendData(zlibSave(data))).toEqual(data);
});

it.each([
	[4096, /^\{"visitedPages"/],
	[4097, /^\["praxity-evidence-1"/],
])("saves %i characters of progress in a course with no choice questions", (length, stored) => {
	const save = (answer: string) => ({
		visitedPages: ["page"],
		interactions: [],
		custom: JSON.stringify({ blockState: { q: { assessmentType: "textResponse", answer } } }),
	});
	const data = save("x".repeat(length - JSON.stringify(save("")).length));
	expect(JSON.stringify(data)).toHaveLength(length);
	const wire = serializeScorm12CompactSuspendData(data);
	expect(wire).toMatch(stored);
	expect(wire.length).toBeLessThanOrEqual(4096);
	expect(parseScorm12SuspendData(wire)).toEqual(data);
});

it.each([
	'{"encoding":"praxity-zlib-1","size":262145,"data":"eA=="}',
	'{"encoding":"praxity-zlib-1","size":32,"data":"invalid"}',
	'{"encoding":"praxity-zlib-1","size":0,"data":"eA=="}',
	'{"visitedPages":[1],"interactions":[]}',
	'{"visitedPages":[],"interactions":[],"custom":{}}',
])("refuses corrupt or unbounded input %s", (raw) => {
	expect(parseScorm12SuspendData(raw)).toBeNull();
});

it("bounds decompression when the declared size is smaller than the decoded data", () => {
	const compressed = zlibSync(
		strToU8(JSON.stringify({ visitedPages: [], interactions: [], custom: "x".repeat(10000) })),
	);
	const raw = JSON.stringify({
		encoding: "praxity-zlib-1",
		size: 8,
		crc32: crc32(
			strToU8(JSON.stringify({ visitedPages: [], interactions: [], custom: "x".repeat(10000) })),
		),
		compressedCrc32: crc32(compressed),
		data: Buffer.from(compressed).toString("base64"),
	});
	expect(parseScorm12SuspendData(raw)).toBeNull();
});

it.each([-1, 1, 65521])("rejects an incorrect declared decoded length (%i)", (offset) => {
	const bytes = strToU8(JSON.stringify({ visitedPages: [], interactions: [], custom: "answer" }));
	const raw = JSON.stringify({
		encoding: "praxity-zlib-1",
		size: bytes.length + offset,
		crc32: crc32(bytes),
		compressedCrc32: crc32(zlibSync(bytes)),
		data: Buffer.from(zlibSync(bytes)).toString("base64"),
	});
	expect(parseScorm12SuspendData(raw)).toBeNull();
});

it("rejects excess decoded bytes even when their Adler-32 matches the declared prefix", () => {
	const prefix = JSON.stringify({ visitedPages: [], interactions: [], custom: "answer" });
	const raw = JSON.stringify({
		encoding: "praxity-zlib-1",
		size: strToU8(prefix).length,
		crc32: crc32(strToU8(prefix)),
		compressedCrc32: crc32(zlibSync(strToU8(prefix + " ".repeat(65521)))),
		data: Buffer.from(zlibSync(strToU8(prefix + " ".repeat(65521)))).toString("base64"),
	});
	expect(parseScorm12SuspendData(raw)).toBeNull();
});

it("stores independent CRC-32 and byte-length checks for decoded and compressed data", () => {
	const data = {
		visitedPages: [],
		interactions: [],
		custom: JSON.stringify({
			blockState: { q: { assessmentType: "choice", answer: ["stop"] } },
			padding: "x".repeat(5000),
		}),
	};
	const envelope = JSON.parse(zlibSave(data));
	const bytes = strToU8(JSON.stringify(data));
	expect(envelope.size).toBe(bytes.length);
	expect(envelope.crc32).toBe(crc32(bytes));
	expect(envelope.compressedCrc32).toBe(crc32(Buffer.from(envelope.data, "base64")));
	for (const key of ["size", "crc32", "compressedCrc32"])
		expect(
			parseScorm12SuspendData(JSON.stringify({ ...envelope, [key]: envelope[key] + 1 })),
		).toBeNull();
	expect(parseScorm12SuspendData(JSON.stringify(envelope))).toEqual(data);
});
