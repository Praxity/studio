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
	where?: string;
}

export interface CourseFiles {
	pageIds: ReadonlySet<string>;
	files: ReadonlySet<string>;
}

type LinkProblem = "empty" | "placeholder" | "missingPage" | "missingTarget";

const STRINGS = {
	en: {
		empty: (text: string) => `Link “${text}” has no destination.`,
		placeholder: (text: string, href: string) =>
			`Link “${text}” goes to “${href}”, which is a placeholder address.`,
		missingPage: (text: string, href: string) =>
			`Link “${text}” goes to “${href}”, a page this course doesn’t have.`,
		missingTarget: (text: string, href: string) =>
			`Link “${text}” goes to “${href}”, which isn’t on this page.`,
		image: (name: string) => `Image “${name}” has no alt text and isn’t marked decorative.`,
		unnamedImage: "An image has no alt text and isn’t marked decorative.",
		block: (text: string) => `In the block that starts “${text}”`,
		question: (text: string) => `In the question “${text}”`,
		feedback: (text: string) => `In the feedback for “${text}”`,
		heading: (text: string) => `Under the heading “${text}”`,
		resource: (text: string) => `In the resource “${text}”`,
	},
	fr: {
		empty: (text: string) => `Le lien « ${text} » n’a pas de destination.`,
		placeholder: (text: string, href: string) =>
			`Le lien « ${text} » mène à « ${href} », une adresse d’exemple.`,
		missingPage: (text: string, href: string) =>
			`Le lien « ${text} » mène à « ${href} », une page que ce cours n’a pas.`,
		missingTarget: (text: string, href: string) =>
			`Le lien « ${text} » mène à « ${href} », qui n’est pas sur cette page.`,
		image: (name: string) =>
			`L’image « ${name} » n’a pas de texte de remplacement et n’est pas marquée comme décorative.`,
		unnamedImage:
			"Une image n’a pas de texte de remplacement et n’est pas marquée comme décorative.",
		block: (text: string) => `Dans le bloc qui commence par « ${text} »`,
		question: (text: string) => `Dans la question « ${text} »`,
		feedback: (text: string) => `Dans la rétroaction de « ${text} »`,
		heading: (text: string) => `Sous le titre « ${text} »`,
		resource: (text: string) => `Dans la ressource « ${text} »`,
	},
};

const RESERVED_HOST = /(?:^|\.)(?:example\.(?:com|org|net)|example|invalid|test)$/i;
const SCHEME = /^([a-z][a-z\d+.-]*):/i;
const COURSE_HOST = "course.invalid";
const COURSE_DIR = "/praxity-course-root/";
const LINK_SCOPE = ".praxity-resources-page, .praxity-glossary-page";
const STEM = ".praxity-assessment-stem";
const HEADING = "main h1, main h2, main h3, main h4, main h5, main h6";
const HIDDEN_TEXT =
	'.praxity-sr-only, [hidden], [aria-hidden="true"], template, script, style, .prx-answer-key';
const PHRASING = "a, abbr, b, code, em, i, kbd, mark, q, s, small, strong, sub, sup, u";

function short(text: string): string {
	const characters = Array.from(text);
	return characters.length > 60 ? `${characters.slice(0, 59).join("")}…` : text;
}

function label(element: Element): string {
	return short((element.textContent ?? "").replace(/\s+/g, " ").trim());
}

function shownText(element: Element | null | undefined): string {
	if (!element) return "";
	const copy = element.cloneNode(true) as Element;
	for (const extra of Array.from(copy.querySelectorAll(HIDDEN_TEXT))) extra.remove();
	for (const part of Array.from(copy.querySelectorAll("*")))
		if (!part.matches(PHRASING)) part.after(" ");
	return short(
		(copy.textContent ?? "")
			.replace(/\s+/g, " ")
			.replace(/ ([,.)])/g, "$1")
			.trim(),
	);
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
		const id = decoded(url.hash.slice(1));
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

function documentReviewerNotes(
	bodyHtml: string,
	file: string,
	blocks: readonly PraxityBlock[],
	course: CourseFiles,
	locale: string,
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
	const headings = elements.filter((element) => element.matches(HEADING));
	const blockWhere = (owner: Element, feedback = false): string | undefined => {
		const stem = shownText(owner.querySelector(STEM));
		if (stem) return feedback ? t.feedback(stem) : t.question(stem);
		const start = shownText(owner);
		if (start) return feedback ? t.feedback(start) : t.block(start);
		const at = position.get(owner) ?? 0;
		const heading = headings.filter((element) => (position.get(element) ?? 0) < at).pop();
		const title = shownText(heading);
		return title ? t.heading(title) : undefined;
	};
	const entryWhere = (link: Element): string | undefined => {
		const title = shownText(
			link.closest(".praxity-resource-item")?.querySelector(".praxity-resource-item-title"),
		);
		return title ? t.resource(title) : undefined;
	};
	const found: { note: ReviewerNote; element: Element }[] = [];
	const add = (element: Element, text: string, where: string | undefined) => {
		const slide = element.closest("[data-deck-slide]")?.getAttribute("data-deck-slide");
		found.push({
			element,
			note: { ...(slide ? { slide } : {}), text, ...(where ? { where } : {}) },
		});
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
		if (problem)
			add(
				key ?? host,
				t[problem](label(link) || href, href),
				owner ? blockWhere(owner, Boolean(key) || host !== link) : entryWhere(link),
			);
	}
	for (const button of Array.from(tree.querySelectorAll('[data-action="goToPage"]'))) {
		const target = button.getAttribute("data-target-page") ?? "";
		if (!course.pageIds.has(target)) {
			const owner = button.closest("[data-block-id]");
			add(
				button,
				t.missingPage(label(button) || target, target),
				owner ? blockWhere(owner) : undefined,
			);
		}
	}
	const walk = (list: readonly PraxityBlock[], owner: Element | undefined) => {
		for (const block of list) {
			const element = rendered.get(block.id) ?? owner;
			if (element)
				for (const image of imagesMissingAltText(block)) {
					const name = typeof image.src === "string" ? imageName(image.src) : "";
					add(element, name ? t.image(name) : t.unnamedImage, blockWhere(element));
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
): string {
	const body = documentHtml.slice(documentHtml.search(/<body[\s>]/));
	const notes = documentReviewerNotes(body, file, blocks, course, locale);
	return wrapReviewOnly(
		"reviewer-notes",
		`<script type="application/json" data-praxity-reviewer-notes>${escapeJsonForScript(JSON.stringify(notes))}</script>`,
	);
}
