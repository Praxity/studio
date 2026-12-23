import { readdir } from "node:fs/promises";
import { join } from "node:path";
import {
	type CourseManifest,
	parseCourseManifest,
	validateManifest,
} from "../shared/course-manifest";
import { readFileWithin, resolveExistingPathWithin } from "./path-security";
import { plainYamlDocument } from "./plain-yaml-edit";
import { withProjectFileTransaction } from "./project-file-transactions";

export const COURSE_MANIFEST_FILENAME = "course.yaml";

interface ReadCourseManifestDataOptions {
	requireManifest?: boolean;
}

export interface CourseManifestData {
	manifest: CourseManifest;
	manifestSource: string | undefined;
	lessonFilesOnDisk: string[];
	orderedLessons: string[];
	missingLessons: string[];
	unlistedLessons: string[];
}

export async function readCourseManifestData(
	courseDir: string,
	options: ReadCourseManifestDataOptions = {},
): Promise<CourseManifestData> {
	return withProjectFileTransaction(
		courseDir,
		(root) => readManifestSnapshot(root, options),
		"read",
	);
}

async function readManifestSnapshot(
	courseDir: string,
	options: ReadCourseManifestDataOptions,
): Promise<CourseManifestData> {
	let manifestYaml: string | undefined;
	try {
		manifestYaml = (await readFileWithin(
			courseDir,
			join(courseDir, COURSE_MANIFEST_FILENAME),
			"utf-8",
		)) as string;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
		if (options.requireManifest) {
			throw new Error(`Missing course manifest: ${COURSE_MANIFEST_FILENAME}`);
		}
	}

	if (manifestYaml !== undefined) plainYamlDocument(manifestYaml);
	const manifest = parseCourseManifest(manifestYaml ?? "");
	const entries = await readdir(courseDir, { withFileTypes: true });
	for (const entry of entries) {
		if (entry.isSymbolicLink() && entry.name.toLowerCase().endsWith(".prax")) {
			await resolveExistingPathWithin(courseDir, join(courseDir, entry.name));
		}
	}
	const lessonFilesOnDisk = entries
		.filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".prax"))
		.map((entry) => entry.name)
		.sort((a, b) => a.localeCompare(b));

	const discoveredLessons =
		manifest.lessons.length > 0 ? [...manifest.lessons] : [...lessonFilesOnDisk];
	const validation = validateManifest(
		{ ...manifest, lessons: discoveredLessons },
		lessonFilesOnDisk,
	);
	const orderedLessons = discoveredLessons.filter(
		(filename, index) =>
			!validation.missingFiles.includes(filename) && discoveredLessons.indexOf(filename) === index,
	);

	const discoveredManifest = { ...manifest, lessons: discoveredLessons };
	const identifiedManifest = { manifest: discoveredManifest, manifestSource: manifestYaml };

	return {
		manifest: identifiedManifest.manifest,
		manifestSource: identifiedManifest.manifestSource,
		lessonFilesOnDisk,
		orderedLessons,
		missingLessons: [...new Set(validation.missingFiles)],
		unlistedLessons: validation.unlistedFiles,
	};
}
