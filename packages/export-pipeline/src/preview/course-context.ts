import { traverseAssetGraph } from "@praxity/shared-blocks/asset-graph";
import { ASSET_FIELDS } from "@praxity/shared-blocks/constants";
import {
	matchingDesktopAssetPath,
	normalizeDesktopAssetPath,
} from "@praxity/shared-blocks/desktop-asset-path";
import { adaptGrammarPreviewBlocks } from "@praxity/shared-blocks/grammar-adapter";
import {
	isInlineProjectionMetadataKey,
	prepareInlineBlocks,
} from "@praxity/shared-blocks/inline-markdown";
import type { PraxityPage } from "@praxity/shared-blocks/types";
import { buildSlugMap } from "@praxity/shared-blocks/viewer/page-slug";
import { resolvePageSlideStyle } from "@praxity/shared-blocks/viewer/slide-styles";
import { splitBlocksIntoPages } from "@praxity/shared-blocks/viewer/split-pages";
import { isSafeRemoteUrl, normalizeRootLocalAssetUrl } from "../asset-resolver.ts";
import type { CourseExportInput, DesktopExportInput } from "../build.ts";
import { extractDesktopDesignFromFrontmatter } from "../desktop-design.ts";
import { collectGlossaryTerms, type GlossaryPageTerm } from "../glossary-page.ts";
import {
	type CourseConfig,
	collectRequiredAssessmentIds,
	type HtmlOutputOptions,
	type PreparedHtmlCourse,
	prepareHtmlCourse,
	type UnresolvedNode,
} from "../html-gen.ts";
import {
	admitSelfCheckRuntime,
	captureSelfCheckRuntime,
	type SelfCheckRuntime,
} from "../self-check.ts";
import { cloneAdmittedSelfCheckData, constructSelfCheckPromptData } from "../self-check-prompt.ts";

import {
	admitWriteDistractorsRuntime,
	captureWriteDistractorsRuntime,
	type WriteDistractorsRuntime,
} from "../write-distractors.ts";
import {
	assetReferences,
	type MissingAsset,
	MissingAssetError,
	missingAssets,
} from "./asset-references.ts";

export type CourseContextInput = (CourseExportInput | DesktopExportInput) & {
	htmlOutput?: HtmlOutputOptions;
	unresolvedNodes?: ReadonlyMap<string, UnresolvedNode>;
};

export interface PageEntry extends PraxityPage {
	readonly documentSlug: string;
}

export interface DocumentEntry {
	readonly slug: string;
	readonly pageIds: readonly string[];
	readonly kind: "page" | "module" | "glossary" | "resources";
}

export interface CourseContext extends Awaited<ReturnType<typeof prepareCourse>> {
	readonly selfCheckRuntime: SelfCheckRuntime;
	readonly writeDistractorsRuntime: WriteDistractorsRuntime;
	readonly htmlOutput?: HtmlOutputOptions;
	readonly unresolvedNodes?: ReadonlyMap<string, UnresolvedNode>;
	readonly htmlRendering: PreparedHtmlCourse;
	readonly pages: readonly PageEntry[];
	readonly documents: readonly DocumentEntry[];
}

function canShowGlossary(
	course: Pick<CourseExportInput, "moduleDeck" | "content" | "glossaryTabEnabled">,
): boolean {
	return course.moduleDeck
		? course.content.some(
				(page) => (page.data?.deckGlossaryPage ?? course.glossaryTabEnabled) !== false,
			)
		: course.glossaryTabEnabled !== false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}

async function makeContext(
	course: CourseContextInput,
	captured?: Awaited<ReturnType<typeof prepareCourse>>,
	runtime = captureSelfCheckRuntime(course),
	distractorsRuntime = captureWriteDistractorsRuntime(course),
): Promise<CourseContext> {
	const prepared = captured ?? (await prepareCourse(course, distractorsRuntime));
	const normalized = prepared.normalizedCourse;
	const selfCheckRuntime = admitSelfCheckRuntime(
		normalized.content,
		runtime,
		new Set(course.unresolvedNodes?.keys()),
	);
	const writeDistractorsRuntime = admitWriteDistractorsRuntime(
		normalized.content,
		distractorsRuntime,
		new Set(course.unresolvedNodes?.keys()),
	);
	const slugMap = buildSlugMap(normalized.content);
	const pages = normalized.content.map((page): PageEntry => {
		const first = normalized.moduleDeck
			? (normalized.content.find(
					(candidate) => (candidate.lessonId ?? candidate.id) === (page.lessonId ?? page.id),
				) ?? page)
			: page;
		return { ...page, documentSlug: slugMap.get(first.id) ?? first.id };
	});
	if (normalized.requireKnowledgeChecks === true) collectRequiredAssessmentIds(pages);
	if (normalized.passingScore !== undefined) collectRequiredAssessmentIds(pages, "passingScore");
	const glossaryEnabled = canShowGlossary(normalized) && Boolean(normalized.glossaryTerms?.length);
	const documents = new Map<string, DocumentEntry>();
	for (const page of pages) {
		const previous = documents.get(page.documentSlug);
		documents.set(page.documentSlug, {
			slug: page.documentSlug,
			kind: normalized.moduleDeck ? "module" : "page",
			pageIds: [...(previous?.pageIds ?? []), page.id],
		});
	}
	if (glossaryEnabled)
		documents.set("glossary", { slug: "glossary", kind: "glossary", pageIds: [] });
	if (normalized.resourcesTabEnabled !== false && normalized.resourceEntries?.length)
		documents.set("resources", { slug: "resources", kind: "resources", pageIds: [] });
	const htmlRendering = prepareHtmlCourse(
		{
			...normalized,
			brandLogo: prepared.desktopBrandLogo,
			pages,
			totalPages: pages.length,
			documentSlugs: [...documents.keys()],
		},
		course.htmlOutput
			? (course.htmlOutput.islandAssets ?? { loaderFilename: "", islandFilenames: {} })
			: undefined,
	);
	return {
		...prepared,
		selfCheckRuntime,
		writeDistractorsRuntime,
		pages,
		documents: [...documents.values()],
		htmlRendering,
		htmlOutput: course.htmlOutput,
	};
}

function captureUnresolvedNodes(
	nodes?: ReadonlyMap<string, UnresolvedNode>,
): ReadonlyMap<string, UnresolvedNode> | undefined {
	if (!nodes) return undefined;
	const captured = new Map<string, UnresolvedNode>();
	for (const [id, error] of nodes) {
		if (
			typeof id !== "string" ||
			!id.trim() ||
			!isRecord(error) ||
			Reflect.ownKeys(error).length !== 2 ||
			!Object.hasOwn(error, "code") ||
			!Object.hasOwn(error, "line") ||
			error.code !== "invalid-source" ||
			!Number.isSafeInteger(error.line) ||
			error.line < 1
		)
			throw Object.assign(new Error("Invalid unresolved node diagnostic."), {
				code: "EUNRESOLVEDNODE",
			});
		captured.set(id, { code: error.code, line: error.line });
	}
	return captured;
}

export async function createCourseContext(input: CourseContextInput): Promise<CourseContext> {
	const distractorsRuntime = captureWriteDistractorsRuntime(input);
	const unresolvedNodes = captureUnresolvedNodes(input.unresolvedNodes);
	return {
		...(await makeContext({ ...input, unresolvedNodes }, undefined, undefined, distractorsRuntime)),
		htmlOutput: input.htmlOutput,
		unresolvedNodes,
	};
}

export async function createCourseContextFromHtml(
	config: CourseConfig &
		Pick<CourseExportInput, "componentDefaults" | "selfCheckContents" | "writeDistractorsContents">,
	htmlOutput: HtmlOutputOptions,
	runtime?: SelfCheckRuntime,
	distractorsRuntime?: WriteDistractorsRuntime,
): Promise<CourseContext> {
	runtime ??= captureSelfCheckRuntime(config);
	const capturedDistractorsRuntime = captureWriteDistractorsRuntime(config);
	distractorsRuntime ??= capturedDistractorsRuntime;
	const {
		selfCheckContents: _selfCheckContent,
		writeDistractorsContents: _writeDistractorsContent,
		...promptConfig
	} = config;
	const pages = cloneAdmittedSelfCheckData(config.pages, config.componentDefaults);
	const normalizedCourse = {
		...promptConfig,
		pages,
		brandLogo: undefined,
		content: pages,
		htmlOutput,
		glossaryTerms: canShowGlossary({ ...promptConfig, content: pages })
			? collectGlossaryTerms(pages)
			: [],
	};
	const context = await makeContext(
		normalizedCourse,
		{
			normalizedCourse,
			desktopBrandLogo: config.brandLogo,
			referencedDesktopAssetPaths: undefined,
			missingAssets: [],
			styleCarrier: { id: "slide-style-assets", title: "", blocks: [] },
		},
		runtime,
		distractorsRuntime,
	);
	return context;
}

export function isDesktopExportInput(
	course: CourseExportInput | DesktopExportInput,
): course is DesktopExportInput {
	return "blocks" in course && "frontmatter" in course && "resolvedAssets" in course;
}

function normalizeDesktopCourseInput(input: DesktopExportInput): CourseExportInput {
	const threshold = input.config.completionThreshold;
	if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
		throw new Error(
			"Completion threshold must be a fraction from 0 to 1 or a percentage above 1 through 100.",
		);
	}
	const passingScore = input.config.passingScore;
	if (
		passingScore !== undefined &&
		(!Number.isFinite(passingScore) || passingScore <= 0 || passingScore > 100)
	) {
		throw new Error(
			"Passing score must be a fraction above 0 through 1 or a percentage above 1 through 100.",
		);
	}
	const title = (input.frontmatter.title as string | undefined)?.trim() || "Untitled Course";
	const description =
		typeof input.frontmatter.description === "string" &&
		input.frontmatter.description.trim().length > 0
			? input.frontmatter.description.trim()
			: undefined;
	const sourceLocale =
		(input.frontmatter.lang as string | undefined)?.trim() || input.locale || "en";
	const design = extractDesktopDesignFromFrontmatter(input.frontmatter);
	return {
		id: input.courseId,
		...(input.config.courseHomeUrl === undefined
			? {}
			: { courseHomeUrl: input.config.courseHomeUrl }),
		moduleDeck: input.config.moduleDeck,
		title,
		description,
		sourceLocale,
		content: [{ id: "desktop-source", title, blocks: input.blocks }],
		slideStyles: input.frontmatter.pageStyles ?? input.frontmatter.styles,
		componentDefaults: input.frontmatter.design?.componentDefaults as
			| Record<string, Record<string, unknown>>
			| undefined,
		cssVars: design.cssVars,
		darkCssVars: design.darkCssVars,
		theme: design.theme,
		typography: design.typography,
		defaultImageTreatment: design.defaultImageTreatment,
		imageEffects: design.imageEffects,
		imageEffectsAuto: design.imageEffectsAuto,
		brandLogo: design.brandLogo,
		customCss: design.customCss,
		navigationStyle: design.navigationStyle,
		navToggles: design.navToggles,
		deckDesign: design.deckDesign,
		showCourseNameInNav: design.showCourseNameInNav,
		showLessonNameInNav: design.showLessonNameInNav,
		showLessonNameAsTitle: design.showLessonNameAsTitle,
		colorMode: design.colorMode,
		dividerStyle: design.dividerStyle,
		sectionTransition: design.sectionTransition,
		sectionRhythm: design.sectionRhythm,
		sectionPalettes: input.config.sectionPalettes,
		darkSectionPalettes: input.config.darkSectionPalettes,
		texture: design.texture,
		slideTransition: design.slideTransition,
		motionEntrance: design.motionEntrance,
		motionStagger: design.motionStagger,
		imageHoverEffect: design.imageHoverEffect,
		glossaryTabEnabled: design.glossaryTabEnabled,
		completionMethod: "percentage",
		completionThreshold: threshold <= 1 ? threshold * 100 : threshold,
		requireKnowledgeChecks: input.config.requireKnowledgeChecks === true,
		...(passingScore === undefined
			? {}
			: { passingScore: passingScore <= 1 ? passingScore * 100 : passingScore }),
		reviewMode: input.reviewMode,
		reviewExpiresAt: input.reviewExpiresAt,
	};
}

function rewriteDesktopAssetUrl(
	assetUrl: string,
	resolvedAssetPaths: ReadonlySet<string>,
): string | undefined {
	if (assetUrl.startsWith("//")) {
		const absoluteUrl = `https:${assetUrl}`;
		return isSafeRemoteUrl(absoluteUrl) ? absoluteUrl : undefined;
	}
	const rootLocal = normalizeRootLocalAssetUrl(assetUrl, "assets/");
	if (rootLocal) return rootLocal;
	const queryIndex = assetUrl.indexOf("?");
	const fragmentIndex = assetUrl.indexOf("#");
	const suffixIndex =
		queryIndex === -1
			? fragmentIndex
			: fragmentIndex === -1
				? queryIndex
				: Math.min(queryIndex, fragmentIndex);
	const pathPart = suffixIndex === -1 ? assetUrl : assetUrl.slice(0, suffixIndex);
	const suffix = suffixIndex === -1 ? "" : assetUrl.slice(suffixIndex);
	const normalized = normalizeDesktopAssetPath(pathPart);
	return resolvedAssetPaths.has(normalized) ? `${normalized}${suffix}` : undefined;
}

interface AssetPathTrie {
	children: Map<string, AssetPathTrie>;
	path?: string;
}

const assetPathIndexes = new WeakMap<
	ReadonlySet<string>,
	{ prefixes: RegExp; root: AssetPathTrie }
>();

function embeddedAssetPaths(value: unknown, paths: ReadonlySet<string>): Set<string> {
	const serialized = JSON.stringify(value, (key, child) =>
		isInlineProjectionMetadataKey(key, { keepDisplay: true }) ? undefined : child,
	);
	if (paths.size === 0) return new Set();
	let index = assetPathIndexes.get(paths);
	if (!index) {
		const root: AssetPathTrie = { children: new Map() };
		const prefixes = new Set<string>();
		for (const path of paths) {
			let node = root;
			for (let offset = 0; offset < path.length; offset++) {
				const character = path[offset];
				let child = node.children.get(character);
				if (!child) {
					child = { children: new Map() };
					node.children.set(character, child);
				}
				node = child;
			}
			node.path = path;
			if (path.length > 0) {
				const slash = path.indexOf("/");
				prefixes.add(slash > 0 ? path.slice(0, slash + 1) : path);
			}
		}
		const alternatives = [...prefixes].map((prefix) =>
			prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
		);
		index = { prefixes: new RegExp(`(?=${alternatives.join("|") || "(?!)"})`, "g"), root };
		assetPathIndexes.set(paths, index);
	}
	const found = new Set<string>();
	if (paths.has("")) found.add("");
	for (const match of serialized.matchAll(index.prefixes)) {
		let node = index.root;
		for (let offset = match.index; offset < serialized.length; offset++) {
			const child = node.children.get(serialized[offset]);
			if (!child) break;
			node = child;
			if (node.path !== undefined) found.add(node.path);
		}
	}
	return new Set([...paths].filter((path) => found.has(path)));
}

async function prepareCourse(
	course: CourseExportInput | DesktopExportInput,
	distractorsRuntime: WriteDistractorsRuntime,
) {
	const {
		selfCheckContents: _selfCheckContent,
		writeDistractorsContents: _writeDistractorsContent,
		...promptCourse
	} = course;
	course = promptCourse;
	course = isDesktopExportInput(course)
		? { ...course, blocks: cloneAdmittedSelfCheckData(course.blocks) }
		: { ...course, content: cloneAdmittedSelfCheckData(course.content) };
	const normalizedCourse: CourseExportInput & { glossaryTerms: GlossaryPageTerm[] } = {
		...(isDesktopExportInput(course) ? normalizeDesktopCourseInput(course) : course),
		glossaryTerms: [],
	};
	admitWriteDistractorsRuntime(
		isDesktopExportInput(course) ? splitBlocksIntoPages(course.blocks, "") : course.content,
		distractorsRuntime,
		new Set(course.unresolvedNodes?.keys()),
	);
	const adaptedContent = (normalizedCourse.content ?? []).map((page) => ({
		...page,
		blocks: prepareInlineBlocks(
			constructSelfCheckPromptData(
				adaptGrammarPreviewBlocks(
					page.blocks,
					normalizedCourse.componentDefaults,
					page.locale ?? normalizedCourse.sourceLocale,
					{ moduleDeck: normalizedCourse.moduleDeck },
				),
			),
		),
	}));
	const artworkPages = isDesktopExportInput(course)
		? splitBlocksIntoPages(
				adaptedContent.flatMap((page) => page.blocks),
				normalizedCourse.title,
				normalizedCourse.content[0]?.data,
			)
		: adaptedContent;
	const inheritedStyles = new Set(
		artworkPages.flatMap((page) => {
			const style = resolvePageSlideStyle(page, normalizedCourse.slideStyles);
			return style.cornerImage && style.name ? [style.name] : [];
		}),
	);
	const slideStyles = Object.fromEntries(
		Object.entries(normalizedCourse.slideStyles ?? {}).map(([name, definition]) => {
			if (!definition || typeof definition !== "object" || Array.isArray(definition))
				return [name, definition];
			const copy = { ...definition };
			if (!inheritedStyles.has(name)) delete copy.cornerImage;
			return [name, copy];
		}),
	);
	let styleCarrier: PraxityPage = {
		id: "slide-style-assets",
		title: "",
		blocks: [],
		data: { styles: slideStyles },
	};
	let referencedDesktopAssetPaths: Set<string> | undefined;
	let desktopBrandLogo: CourseConfig["brandLogo"];
	let missing: MissingAsset[] = [];
	if (isDesktopExportInput(course)) {
		const resolvedAssetPaths = new Set(
			Array.from(course.resolvedAssets.keys(), normalizeDesktopAssetPath),
		);
		referencedDesktopAssetPaths = new Set<string>();
		if (normalizedCourse.brandLogo) {
			const logo = normalizedCourse.brandLogo;
			const localLogoPath = (url: string): string => {
				const rewritten = rewriteDesktopAssetUrl(url, resolvedAssetPaths);
				const assetPath = rewritten?.split(/[?#]/, 1)[0];
				if (!rewritten || !assetPath?.startsWith("assets/") || !resolvedAssetPaths.has(assetPath)) {
					throw new MissingAssetError("local brand logo", [{ path: url, nodeIds: [] }]);
				}
				referencedDesktopAssetPaths?.add(assetPath);
				return rewritten;
			};
			desktopBrandLogo = {
				localPath: localLogoPath(logo.url),
				darkLocalPath: logo.darkUrl ? localLogoPath(logo.darkUrl) : undefined,
				placement: logo.placement,
				scope: logo.scope,
			};
		}
		for (const assetPath of embeddedAssetPaths(
			[...adaptedContent, styleCarrier],
			resolvedAssetPaths,
		))
			referencedDesktopAssetPaths.add(assetPath);
		const missingNarrationAssets = new Map<string, string[]>();
		const missingCaptionAssets = new Map<string, string[]>();
		const missingAvatarAssets = new Map<string, string[]>();
		const rewritten = await traverseAssetGraph(
			[...adaptedContent, styleCarrier],
			{
				onAsset: ({ key, path, value, block }) => {
					const own = (assets: Map<string, string[]>, asset: string) =>
						assets.set(asset, [...(assets.get(asset) ?? []), block.id]);
					const normalized = normalizeDesktopAssetPath(value.split(/[?#]/, 1)[0]);
					const matched = matchingDesktopAssetPath(value, resolvedAssetPaths);
					if (matched) referencedDesktopAssetPaths?.add(matched);
					if (key === "avatar" && !matched) own(missingAvatarAssets, value);
					if (
						["narrationAudio", "narrationTimings", "audioUrl", "timingsUrl"].includes(key) &&
						normalized.startsWith("assets/") &&
						!matched
					) {
						own(missingNarrationAssets, normalized);
					}
					if (
						key === "src" &&
						path.includes("captionTracks") &&
						!/^https:\/\//i.test(value) &&
						!matched
					)
						own(missingCaptionAssets, value);
				},
				rewriteAsset: ({ value }) => {
					const rewrittenUrl = rewriteDesktopAssetUrl(value, resolvedAssetPaths);
					if (rewrittenUrl) {
						referencedDesktopAssetPaths?.add(
							normalizeDesktopAssetPath(rewrittenUrl.split(/[?#]/, 1)[0]),
						);
					}
					return rewrittenUrl;
				},
			},
			{ assetFields: [...ASSET_FIELDS, "href"] },
		);
		const ownedAssets = (assets: ReadonlyMap<string, string[]>) =>
			[...assets].map(([path, nodeIds]) => ({ path, nodeIds }));
		if (missingNarrationAssets.size > 0) {
			throw new MissingAssetError("narration", ownedAssets(missingNarrationAssets));
		}
		if (missingCaptionAssets.size > 0) {
			throw new MissingAssetError("caption", ownedAssets(missingCaptionAssets));
		}
		if (missingAvatarAssets.size > 0) {
			throw new MissingAssetError("avatar", ownedAssets(missingAvatarAssets));
		}
		const references = [
			...assetReferences(adaptedContent),
			...artworkPages.flatMap((page) => {
				const { cornerImage } = resolvePageSlideStyle(page, normalizedCourse.slideStyles);
				return cornerImage ? [{ value: cornerImage, link: false, nodeIds: [page.id] }] : [];
			}),
		];
		for (const { value } of references) {
			const matched = matchingDesktopAssetPath(value.trim(), resolvedAssetPaths);
			if (matched) referencedDesktopAssetPaths.add(matched);
		}
		missing = missingAssets(references, resolvedAssetPaths);
		styleCarrier = rewritten.at(-1) ?? styleCarrier;
		const rewrittenSource = rewritten[0];
		normalizedCourse.content = splitBlocksIntoPages(
			rewrittenSource?.blocks ?? [],
			normalizedCourse.title,
			rewrittenSource?.data,
		);
	} else {
		normalizedCourse.content = adaptedContent;
	}

	if (canShowGlossary(normalizedCourse)) {
		normalizedCourse.glossaryTerms = collectGlossaryTerms(normalizedCourse.content);
	}

	return {
		normalizedCourse,
		styleCarrier,
		referencedDesktopAssetPaths,
		desktopBrandLogo,
		missingAssets: missing,
	};
}
