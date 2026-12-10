import { escapeJsonForScript } from "@praxity/content-model/constants";
import { resolveLocale } from "@praxity/shared-blocks/i18n/locale";
import { imagesMissingAltText } from "@praxity/shared-blocks/image-a11y";
import { isLogicBlock } from "@praxity/shared-blocks/logic/flatten-blocks";
import { renderedHtmlTree } from "@praxity/shared-blocks/sanitize";
import type { PraxityBlock } from "@praxity/shared-blocks/types";
import { wrapReviewOnly } from "./review-only.ts";

export interface ReviewerNote {
	blockId?: string;
	href?: string;
	link?: number;
	node?: string;
	slide?: string;
	text: string;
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
	},
};

const RESERVED_HOST = /(?:^|\.)(?:example\.(?:com|org|net)|example|invalid|test)$/i;
const SCHEME = /^([a-z][a-z\d+.-]*):/i;
const COURSE_HOST = "course.invalid";
const COURSE_DIR = "/praxity-course-root/";
const LINK_SCOPE = ".praxity-resources-page, .praxity-glossary-page";

function short(text: string): string {
	const characters = Array.from(text);
	return characters.length > 60 ? `${characters.slice(0, 59).join("")}…` : text;
}

function label(element: Element): string {
	return short((element.textContent ?? "").replace(/\s+/g, " ").trim());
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
	if (isBlock(value)) found.push(value as PraxityBlock);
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
	const found: { note: ReviewerNote; element: Element }[] = [];
	const add = (
		element: Element,
		owner: Element | null,
		text: string,
		link?: { href: string; index?: number; node?: string },
	) => {
		const blockId = owner?.getAttribute("data-block-id");
		const slide = element.closest("[data-deck-slide]")?.getAttribute("data-deck-slide");
		found.push({
			element,
			note: {
				...(blockId ? { blockId } : {}),
				...(link ? { href: link.href } : {}),
				...(link?.index === undefined ? {} : { link: link.index }),
				...(link?.node ? { node: link.node } : {}),
				...(slide ? { slide } : {}),
				text,
			},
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
		const card = link.closest("[data-card-item]");
		const item = card && owner?.contains(card) ? card : null;
		const scope = key || host !== link ? null : (item ?? owner ?? link.closest(LINK_SCOPE));
		if (!owner && !scope) continue;
		const href = link.getAttribute("href") ?? "";
		const problem = linkProblem(href.trim(), file, ids, course);
		if (problem)
			add(key ?? host, owner, t[problem](label(link) || href, href), {
				href,
				...(scope ? { index: Array.from(scope.querySelectorAll("a[href]")).indexOf(link) } : {}),
				...(scope && item ? { node: item.getAttribute("data-node-id") ?? undefined } : {}),
			});
	}
	for (const button of Array.from(tree.querySelectorAll('[data-action="goToPage"]'))) {
		const target = button.getAttribute("data-target-page") ?? "";
		if (!course.pageIds.has(target))
			add(
				button,
				button.closest("[data-block-id]"),
				t.missingPage(label(button) || target, target),
			);
	}
	const walk = (list: readonly PraxityBlock[], owner: Element | undefined) => {
		for (const block of list) {
			const element = rendered.get(block.id) ?? owner;
			if (element)
				for (const image of imagesMissingAltText(block)) {
					const name = typeof image.src === "string" ? imageName(image.src) : "";
					add(element, element, name ? t.image(name) : t.unnamedImage);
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
