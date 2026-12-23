import type { Readable } from "node:stream";
import type { CourseArtifactByteRange, CourseArtifactFile } from "@praxity/export-pipeline";
import { EMBED_FRAME_CSP_SOURCES } from "@praxity/shared-blocks/embed-url-utils";
import { ResponseStreamOwner } from "./response-stream";

export const COURSE_CSP = [
	"default-src 'self'",
	"script-src 'self'",
	"script-src-attr 'none'",
	"style-src 'self' 'unsafe-inline'",
	"img-src 'self' https: data:",
	"media-src 'self' https: data:",
	"font-src 'self' data:",
	"connect-src 'self'",
	`frame-src ${EMBED_FRAME_CSP_SOURCES.join(" ")}`,
	"object-src 'none'",
	"base-uri 'none'",
].join("; ");

export async function serveCourseFile(
	request: Request,
	file: Pick<CourseArtifactFile, "byteLength" | "mediaType" | "sha256">,
	open: (range?: CourseArtifactByteRange) => Promise<Readable> | Readable,
	cacheControl: string,
	streams: ResponseStreamOwner,
): Promise<Response> {
	const response = await serveFile(request, file, open, cacheControl, streams);
	response.headers.set("Content-Security-Policy", COURSE_CSP);
	response.headers.set("Vary", "Origin");
	if (request.headers.get("origin") === "null") {
		response.headers.set("Access-Control-Allow-Origin", "null");
	}
	return response;
}

function parseRange(
	rangeHeader: string | null,
	size: number,
): CourseArtifactByteRange | "invalid" | null {
	if (!rangeHeader) return null;
	if (size === 0) return "invalid";

	const match = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
	if (!match) return "invalid";

	const [, rawStart, rawEnd] = match;
	if (!rawStart && !rawEnd) return "invalid";

	if (!rawStart) {
		const suffixLength = Number(rawEnd);
		if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return "invalid";
		return { start: Math.max(size - suffixLength, 0), end: size - 1 };
	}

	const start = Number(rawStart);
	const end = rawEnd ? Number(rawEnd) : size - 1;
	if (
		!Number.isSafeInteger(start) ||
		!Number.isSafeInteger(end) ||
		start < 0 ||
		start >= size ||
		end < start
	) {
		return "invalid";
	}

	return { start, end: Math.min(end, size - 1) };
}

export async function serveFile(
	request: Request,
	file: Pick<CourseArtifactFile, "byteLength" | "mediaType" | "sha256">,
	open: (range?: CourseArtifactByteRange) => Promise<Readable> | Readable,
	cacheControl = "no-cache",
	streams = new ResponseStreamOwner(),
): Promise<Response> {
	if (request.method !== "GET" && request.method !== "HEAD") {
		return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
	}

	const etag = file.sha256 ? `"${file.sha256}"` : undefined;
	if (
		etag &&
		request.headers
			.get("if-none-match")
			?.split(",")
			.some((candidate) => candidate.trim() === etag || candidate.trim() === "*")
	) {
		return new Response(null, {
			status: 304,
			headers: { "Cache-Control": cacheControl, ETag: etag },
		});
	}

	const range = parseRange(request.headers.get("range"), file.byteLength);
	if (range === "invalid") {
		return new Response(null, {
			status: 416,
			headers: {
				"Accept-Ranges": "bytes",
				"Content-Range": `bytes */${file.byteLength}`,
			},
		});
	}

	const contentLength = range ? range.end - range.start + 1 : file.byteLength;
	const headers: Record<string, string> = {
		"Accept-Ranges": "bytes",
		"Cache-Control": cacheControl,
		"Content-Length": String(contentLength),
		"Content-Type": file.mediaType,
	};
	if (etag) headers.ETag = etag;
	if (range) {
		headers["Content-Range"] = `bytes ${range.start}-${range.end}/${file.byteLength}`;
	}

	const body =
		request.method === "HEAD"
			? null
			: await streams.body(() => open(range ?? undefined), request.signal);
	return new Response(body as BodyInit | null, { status: range ? 206 : 200, headers });
}
