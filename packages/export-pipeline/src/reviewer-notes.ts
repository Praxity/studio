import { escapeJsonForScript } from "@praxity/content-model/constants";
import { resolveLocale } from "@praxity/shared-blocks/i18n/locale";
import { imagesMissingAltText } from "@praxity/shared-blocks/image-a11y";
import { isLogicBlock } from "@praxity/shared-blocks/logic/flatten-blocks";
import { renderedHtmlTree } from "@praxity/shared-blocks/sanitize";
import type { PraxityBlock } from "@praxity/shared-blocks/types";
import { wrapReviewOnly } from "./review-only.ts";

export interface ReviewerNote {
	slide?: string;
	text: string;
}

export interface CourseFiles {
	pageIds: ReadonlySet<string>;
	files: ReadonlySet<string>;
}

export type ImageSources = ReadonlyMap<string, unknown>;

type LinkProblem = "empty" | "placeholder" | "missingPage" | "missingTarget";

const EN_LINK = (text: string) => (text ? `Link “${text}”` : "A link with no text");
const FR_LINK = (text: string) => (text ? `Le lien « ${text} »` : "Un lien sans texte");

const STRINGS = {
	en: {
		empty: (text: string) => `${EN_LINK(text)} has no destination.`,
		placeholder: (text: string, href: string) =>
			`${EN_LINK(text)} goes to “${href}”, which is a placeholder address.`,
		missingPage: (text: string, href: string) =>
			`${EN_LINK(text)} goes to “${href}”, a page this course doesn’t have.`,
		missingTarget: (text: string, href: string) =>
			`${EN_LINK(text)} goes to “${href}”, which isn’t on this page.`,
		image: (name: string) => `Image “${name}” has no alt text and isn’t marked decorative.`,
		unnamedImage: "An image with no file name has no alt text and isn’t marked decorative.",
	},
	fr: {
		empty: (text: string) => `${FR_LINK(text)} n’a pas de destination.`,
		placeholder: (text: string, href: string) =>
			`${FR_LINK(text)} mène à « ${href} », une adresse d’exemple.`,
		missingPage: (text: string, href: string) =>
			`${FR_LINK(text)} mène à « ${href} », une page que ce cours n’a pas.`,
		missingTarget: (text: string, href: string) =>
			`${FR_LINK(text)} mène à « ${href} », qui n’est pas sur cette page.`,
		image: (name: string) =>
			`L’image « ${name} » n’a pas de texte de remplacement et n’est pas marquée comme décorative.`,
		unnamedImage:
			"Une image sans nom de fichier n’a pas de texte de remplacement et n’est pas marquée comme décorative.",
	},
};

const imageKey = (block: PraxityBlock, location: string) => `${block.id}\n${location}`;

const RESERVED_HOST = /(?:^|\.)(?:example\.(?:com|org|net)|example|invalid|test)$/i;
const SCHEME = /^([a-z][a-z\d+.-]*):/i;
const COURSE_HOST = "course.invalid";
const COURSE_DIR = "/praxity-course-root/";
const LINK_SCOPE = ".praxity-resources-page, .praxity-glossary-page";
const HIDDEN_TEXT = ".praxity-sr-only, [hidden], template, script, style";
function short(text: string): string {
	const characters = Array.from(text);
	return characters.length > 60 ? `${characters.slice(0, 59).join("")}…` : text;
}

function shownText(element: Element): string {
	const copy = element.cloneNode(true) as Element;
	for (const extra of Array.from(copy.querySelectorAll(HIDDEN_TEXT))) extra.remove();
	return short((copy.textContent ?? "").replace(/\s+/g, " ").trim());
}

function decoded(value: string): string {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
}

function hostOf(href: string): string | null {
	try {
		return new URL(href.startsWith("//") ? `https:${href}` : href).hostname.replace(/\.$/, "");
	} catch {
		return null;
	}
}

function linkProblem(
	href: string,
	file: string,
	ids: ReadonlySet<string>,
	course: CourseFiles,
): LinkProblem | null {
	if (!href) return "empty";
	if (href === "#") return "placeholder";
	const scheme = SCHEME.exec(href)?.[1].toLowerCase();
	if (scheme === "javascript") return "placeholder";
	if (scheme === "http" || scheme === "https" || (!scheme && href.startsWith("//"))) {
		const host = hostOf(href);
		return host && RESERVED_HOST.test(host) ? "placeholder" : null;
	}
	if (scheme || href.startsWith("/")) return null;
	let url: URL;
	try {
		url = new URL(href, `https://${COURSE_HOST}${COURSE_DIR}${file}`);
	} catch {
		return null;
	}
	if (url.host !== COURSE_HOST) return null;
	if (!url.pathname.startsWith(COURSE_DIR)) return "missingPage";
	const path = decoded(url.pathname.slice(COURSE_DIR.length));
	if (path === file) {
		const id = decoded(url.hash.slice(1).split(":~:")[0]);
		return !id || id.toLowerCase() === "top" || ids.has(id) ? null : "missingTarget";
	}
	return /\.html?$/i.test(path) && !course.files.has(path) ? "missingPage" : null;
}

function imageName(src: string): string {
	return src.startsWith("data:") ? "" : decoded(src.split(/[?#]/)[0].split("/").pop() ?? "");
}

function childBlocks(value: unknown, found: PraxityBlock[] = []): PraxityBlock[] {
	if (isLogicBlock(value)) found.push(value as PraxityBlock);
	else if (Array.isArray(value)) for (const item of value) childBlocks(item, found);
	else if (value && typeof value === "object")
		for (const child of Object.values(value)) childBlocks(child, found);
	return found;
}

export function authoredImageSources(
	pages: readonly { blocks: readonly PraxityBlock[] }[],
): Map<string, unknown> {
	const sources = new Map<string, unknown>();
	const walk = (list: readonly PraxityBlock[]) => {
		for (const block of list) {
			for (const image of imagesMissingAltText(block))
				sources.set(imageKey(block, image.location), image.src);
			walk(childBlocks(block.data));
		}
	};
	for (const page of pages) walk(page.blocks);
	return sources;
}

function documentReviewerNotes(
	bodyHtml: string,
	file: string,
	blocks: readonly PraxityBlock[],
	course: CourseFiles,
	locale: string,
	imageSources: ImageSources | undefined,
): ReviewerNote[] {
	const t = STRINGS[resolveLocale(locale)];
	const tree = renderedHtmlTree(bodyHtml);
	const elements = Array.from(tree.querySelectorAll("*"));
	const position = new Map(elements.map((element, index) => [element, index]));
	const ids = new Set(elements.map((element) => element.id).filter(Boolean));
	const rendered = new Map<string, Element>();
	for (const element of elements) {
		const id = element.getAttribute("data-block-id");
		if (id && !rendered.has(id)) rendered.set(id, element);
	}
	const found: { note: ReviewerNote; element: Element }[] = [];
	const add = (element: Element, text: string) => {
		const slide = element.closest("[data-deck-slide]")?.getAttribute("data-deck-slide");
		found.push({ element, note: { ...(slide ? { slide } : {}), text } });
	};

	const links = [
		...Array.from(tree.querySelectorAll("a[href]"), (link) => ({ link, host: link })),
		...Array.from(tree.querySelectorAll("template")).flatMap((host) =>
			Array.from(host.content.querySelectorAll("a[href]"), (link) => ({ link, host })),
		),
	];
	for (const { link, host } of links) {
		const key = host.closest(".prx-answer-key");
		const owner = (key?.previousElementSibling ?? host).closest("[data-block-id]");
		if (!owner && !link.closest(LINK_SCOPE)) continue;
		const href = link.getAttribute("href") ?? "";
		const problem = linkProblem(href.trim(), file, ids, course);
		if (problem) add(key ?? host, t[problem](shownText(link), href));
	}
	for (const button of Array.from(tree.querySelectorAll('[data-action="goToPage"]'))) {
		const target = button.getAttribute("data-target-page") ?? "";
		if (!course.pageIds.has(target)) add(button, t.missingPage(shownText(button), target));
	}
	const walk = (list: readonly PraxityBlock[], owner: Element | undefined) => {
		for (const block of list) {
			const element = rendered.get(block.id) ?? owner;
			if (element)
				for (const image of imagesMissingAltText(block)) {
					const key = imageKey(block, image.location);
					const src = imageSources?.has(key) ? imageSources.get(key) : image.src;
					const name = typeof src === "string" ? imageName(src) : "";
					add(element, name ? t.image(name) : t.unnamedImage);
				}
			walk(childBlocks(block.data), element);
		}
	};
	walk(blocks, undefined);

	return found
		.map((entry, index) => ({ ...entry, index }))
		.sort(
			(a, b) =>
				(position.get(a.element) ?? 0) - (position.get(b.element) ?? 0) || a.index - b.index,
		)
		.map(({ note }) => note);
}

export const REVIEWER_NOTES_SLOT = wrapReviewOnly("reviewer-notes", "");

export function fillReviewerNotes(
	documentHtml: string,
	file: string,
	blocks: readonly PraxityBlock[],
	course: CourseFiles,
	locale: string,
	imageSources?: ImageSources,
): string {
	const body = documentHtml.slice(documentHtml.search(/<body[\s>]/));
	const notes = documentReviewerNotes(body, file, blocks, course, locale, imageSources);
	return wrapReviewOnly(
		"reviewer-notes",
		`<script type="application/json" data-praxity-reviewer-notes>${escapeJsonForScript(JSON.stringify(notes))}</script>`,
	);
}
