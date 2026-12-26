import {
	type HtmlFragment,
	type PreparedHtmlCourse,
	renderHtmlDocument,
	renderPageFragments,
} from "../html-gen.ts";
import { fillReviewerNotes, REVIEWER_NOTES_SLOT } from "../reviewer-notes.ts";
import { bindSelfCheckAssets, bindSelfCheckDocument } from "../self-check.ts";
import { bindWriteDistractorsAssets } from "../write-distractors.ts";
import type { CourseContext } from "./course-context.ts";

export type Fragment = HtmlFragment;
export interface CompiledPage {
	pageId: string;
	documentSlug: string;
	order: string[];
	fragments: Map<string, Fragment>;
	html: string;
}

export function preparePageCompiler(context: CourseContext): PreparedHtmlCourse {
	return context.htmlRendering;
}
function pageEntry(context: CourseContext, pageId: string) {
	const page = context.pages.find((page) => page.id === pageId);
	if (!page) throw new Error(`Unknown course context page: ${pageId}`);
	return page;
}
function pageFacts(context: CourseContext, pageId: string) {
	const entry = pageEntry(context, pageId);
	const prepared = preparePageCompiler(context);
	const page = prepared.config.pages.find((page) => page.id === pageId);
	const runtime = prepared.pageRuntimePlans.get(pageId);
	if (!page || !runtime) throw new Error(`Missing render facts for page: ${pageId}`);
	return { entry, prepared, page, runtime };
}

export function compilePage(context: CourseContext, pageId: string): CompiledPage {
	const { entry, prepared, page, runtime } = pageFacts(context, pageId);
	const fragments = new Map<string, Fragment>();
	const order: string[] = [];
	for (const fragment of renderPageFragments(prepared.config, page, new Set(runtime.islands), {
		unresolvedNodes: context.unresolvedNodes,
	})) {
		if (!fragment.id || fragments.has(fragment.id))
			throw new Error(`Duplicate or empty page fragment identity: ${fragment.id}`);
		order.push(fragment.id);
		fragments.set(fragment.id, {
			...fragment,
			html: bindWriteDistractorsAssets(
				bindSelfCheckAssets(fragment.html, context.selfCheckRuntime, page.blocks),
				context.writeDistractorsRuntime,
				page.blocks,
			),
		});
	}
	return {
		pageId,
		documentSlug: entry.documentSlug,
		order,
		fragments,
		html: order.map((id) => fragments.get(id)?.html).join("\n"),
	};
}

export function compileDocument(
	context: CourseContext,
	slug: string,
): {
	html: string;
	pages: CompiledPage[];
	stylesheetsUsed: string[];
} {
	const document = context.documents.find((document) => document.slug === slug);
	if (!document) throw new Error(`Unknown course document: ${slug}`);
	const prepared = preparePageCompiler(context);
	const pages = document.pageIds.map((id) => compilePage(context, id));
	const contents = new Map(pages.map((page) => [page.pageId, page.html]));
	return { ...renderDocumentFrame(context, slug, prepared, contents), pages };
}

function renderDocumentFrame(
	context: CourseContext,
	slug: string,
	prepared: PreparedHtmlCourse,
	contents: ReadonlyMap<string, string>,
) {
	const stylesheets = new Set<string>();
	const replacements: string[] = [];
	const marker = (html: string) => `\0praxity-fragment:${replacements.push(html) - 1}\0`;
	let shell = renderHtmlDocument(
		prepared,
		slug,
		context.htmlOutput ?? {},
		(page) => {
			const content = contents.get(page.id);
			if (content === undefined) throw new Error(`Missing compiled page content: ${page.id}`);
			return marker(content);
		},
		stylesheets,
	);
	shell = bindSelfCheckDocument(shell, context.selfCheckRuntime, context.pages);
	const seen = new Set<number>();
	let html = shell.replace(/\0praxity-fragment:(\d+)\0/g, (_match, key: string) => {
		const index = Number(key);
		const replacement = replacements[index];
		if (replacement === undefined || seen.has(index))
			throw new Error("Ambiguous HTML fragment marker.");
		seen.add(index);
		return replacement;
	});
	if (seen.size !== replacements.length) throw new Error("Missing HTML fragment marker.");
	if (prepared.config.reviewMode) {
		if (!prepared.courseFiles) throw new Error("Review HTML needs the course's document list.");
		const pageIds = context.documents.find((document) => document.slug === slug)?.pageIds ?? [];
		const pages = prepared.config.pages.filter((page) => pageIds.includes(page.id));
		const notes = fillReviewerNotes(
			html,
			`${slug}.html`,
			pages.flatMap((page) => page.blocks),
			prepared.courseFiles,
			pages[0]?.locale ?? prepared.config.sourceLocale,
			prepared.config.reviewerImageSources,
		);
		html = html.replace(REVIEWER_NOTES_SLOT, () => notes);
	}
	return { html, stylesheetsUsed: [...stylesheets] };
}
