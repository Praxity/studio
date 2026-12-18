import type { PraxityBlock } from "@praxity/content-model";
import { interpolate } from "@praxity/shared-blocks/i18n/interpolate";
import { resolveLocale } from "@praxity/shared-blocks/i18n/locale";
import { learnerRuntime } from "@praxity/shared-blocks/learner-block-state";
import { hiddenByLogic } from "@praxity/shared-blocks/logic/block-element";
import {
	flattenLogicBlocks,
	type LogicBlockLike,
} from "@praxity/shared-blocks/logic/flatten-blocks";
import { checkAnswered, pageState } from "@praxity/shared-blocks/page-progress";
import {
	createSelfCheckIntersectionObserver,
	createSelfCheckResizeObserver,
	observeSelfCheckLifetime,
	requestSelfCheckFrame,
	selfCheckConsumers,
	selfCheckEpochTicket,
	setSelfCheckTimeout,
	shouldAttachIslandAutomatically,
} from "@praxity/shared-blocks/self-check-consumers";
import { pageProgressStorageKey } from "../../../src/scorm/local-storage-runtime";
import type { SCORMRuntime } from "../../../src/scorm/types";
import { deviceStateScope } from "../hosts/private-block-state";

export interface PageProgressRecord {
	seconds: number;
	end: boolean;
	done: boolean;
}

interface OutlineFacts {
	pageId: string;
	pageIdMap: Record<string, string>;
	pageIds: string[];
	locale: string;
	strings: OutlineStrings;
}

interface OutlineStrings {
	progressStarted?: string;
	progressDone?: string;
	pageCount?: string;
	pagesDone?: string;
	pagesDoneOne?: string;
}

interface PageFacts {
	pageId: string;
	checkIds: string[];
	requiredSeconds: number;
	blocks: Map<string, LogicBlockLike>;
}

type Progress = "started" | "done";

const TICK_MS = 1000;
const MAX_INTERVAL_SECONDS = 5;

function storageKey(doc: Document, current: () => boolean): string | undefined {
	const courseId = doc.getElementById("praxity-course-meta")?.dataset.courseId;
	const runtime = learnerRuntime(current, doc) as Pick<SCORMRuntime, "getLearnerId"> | undefined;
	const learnerId = runtime?.getLearnerId?.();
	return courseId && runtime && learnerId !== null
		? pageProgressStorageKey(deviceStateScope(courseId, learnerId))
		: undefined;
}

function admitRecord(value: unknown): PageProgressRecord | undefined {
	if (!value || typeof value !== "object") return undefined;
	const { seconds, end, done } = value as Record<string, unknown>;
	return typeof seconds === "number" &&
		Number.isFinite(seconds) &&
		seconds >= 0 &&
		typeof end === "boolean" &&
		typeof done === "boolean"
		? { seconds, end, done }
		: undefined;
}

function readAll(win: Window, key: string): Record<string, unknown> {
	const parsed = JSON.parse(win.localStorage.getItem(key) ?? "{}") as unknown;
	return parsed && typeof parsed === "object" && !Array.isArray(parsed)
		? (parsed as Record<string, unknown>)
		: {};
}

function mergeRecords(
	mine: PageProgressRecord,
	stored: PageProgressRecord | undefined,
): PageProgressRecord {
	return stored
		? {
				seconds: Math.max(mine.seconds, stored.seconds),
				end: mine.end || stored.end,
				done: mine.done || stored.done,
			}
		: mine;
}

function readRecords(
	win: Window,
	key: string | undefined,
): Readonly<Record<string, PageProgressRecord>> | undefined {
	if (!key) return undefined;
	const records: Record<string, PageProgressRecord> = {};
	try {
		for (const [pageId, value] of Object.entries(readAll(win, key))) {
			const record = admitRecord(value);
			if (record) records[pageId] = record;
		}
	} catch {
		return undefined;
	}
	return records;
}

export function readPageProgress(
	win: Window = window,
): Readonly<Record<string, PageProgressRecord>> {
	try {
		return readRecords(win, storageKey(win.document, selfCheckEpochTicket(win.document))) ?? {};
	} catch {
		return {};
	}
}

function paintCount(
	doc: Document,
	{ pageIds, locale, strings }: OutlineFacts,
	records: Readonly<Record<string, PageProgressRecord>> | undefined,
): void {
	const header = doc.querySelector("[data-pages-done]");
	const total = pageIds.length;
	const count = records ? pageIds.filter((id) => records[id]?.done).length : total;
	const template = !records
		? strings.pageCount
		: new Intl.PluralRules(locale).select(count) === "one"
			? strings.pagesDoneOne
			: strings.pagesDone;
	if (header && template) header.textContent = interpolate(template, { count, total });
}

function paint(
	doc: Document,
	facts: OutlineFacts,
	saved: Readonly<Record<string, PageProgressRecord>> | undefined,
	visited: ReadonlySet<string>,
): void {
	paintCount(doc, facts, saved);
	const records = saved ?? {};
	const pageProgress = (id: string): Progress | undefined =>
		records[id]?.done
			? "done"
			: id === facts.pageId ||
					records[id] ||
					visited.has(id) ||
					visited.has(facts.pageIdMap[id] ?? "")
				? "started"
				: undefined;
	for (const link of doc.querySelectorAll<HTMLElement>(
		".praxity-outline-fallback a:is([data-page-id],[data-module-pages])",
	)) {
		const pages = (
			link.dataset.modulePages
				? (JSON.parse(link.dataset.modulePages) as string[])
				: [link.dataset.pageId ?? ""]
		).map(pageProgress);
		const progress =
			pages.length && pages.every((state) => state === "done")
				? "done"
				: pages.some(Boolean)
					? "started"
					: undefined;
		if (progress) link.dataset.progress = progress;
		else delete link.dataset.progress;
		const label = link.querySelector<HTMLElement>(".praxity-nav-progress-label");
		const text =
			progress && facts.strings[progress === "done" ? "progressDone" : "progressStarted"];
		if (!label) continue;
		label.textContent = text ? `, ${text}` : "";
		label.hidden = !text;
	}
}

function readFacts(doc: Document): { outline?: OutlineFacts; tracking?: PageFacts } {
	try {
		const config = JSON.parse(doc.getElementById("praxity-config")?.textContent ?? "") as {
			pageId?: unknown;
			blocks?: unknown;
			pageIdMap?: Record<string, string>;
			pages?: Array<{ id: string }>;
			totalPages?: number;
			sourceLocale?: string;
			strings?: OutlineStrings;
			pageProgress?: { progressCheckIds?: unknown; requiredSeconds?: unknown };
		};
		const pageId = typeof config.pageId === "string" ? config.pageId : "";
		const facts = config.pageProgress;
		return {
			outline: {
				pageId,
				pageIdMap: config.pageIdMap ?? {},
				pageIds: (config.pages ?? []).slice(0, config.totalPages).map(({ id }) => id),
				locale: resolveLocale(config.sourceLocale ?? "en"),
				strings: config.strings ?? {},
			},
			tracking:
				pageId &&
				Array.isArray(facts?.progressCheckIds) &&
				typeof facts.requiredSeconds === "number"
					? {
							pageId,
							checkIds: facts.progressCheckIds.filter((id): id is string => typeof id === "string"),
							requiredSeconds: facts.requiredSeconds,
							blocks: new Map(
								flattenLogicBlocks(
									Array.isArray(config.blocks) ? (config.blocks as LogicBlockLike[]) : [],
								).map((block) => [block.id, block]),
							),
						}
					: undefined,
		};
	} catch {
		return {};
	}
}

function track(
	win: Window,
	facts: PageFacts,
	main: HTMLElement,
	lifetime: () => boolean,
	repaint: () => void,
): () => void {
	const doc = win.document;
	const key = storageKey(doc, lifetime);
	if (!key || (learnerRuntime(lifetime, doc) as SCORMRuntime | undefined)?.getViewOnlyMemory?.())
		return () => {};
	const abort = new AbortController();
	const signal = abort.signal;
	const current = () => lifetime() && !signal.aborted;
	let record: PageProgressRecord = { seconds: 0, end: false, done: false };
	let answered = false;
	let generation = 0;
	let intersecting = false;
	let visibleSince = doc.visibilityState === "visible" ? Date.now() : undefined;

	const save = () => {
		try {
			const all = readAll(win, key);
			const stored = admitRecord(all[facts.pageId]);
			record = mergeRecords(record, stored);
			const next = { ...record, seconds: Math.floor(record.seconds) };
			if (
				stored?.seconds !== next.seconds ||
				stored.end !== next.end ||
				stored.done !== next.done
			) {
				all[facts.pageId] = next;
				win.localStorage.setItem(key, JSON.stringify(all));
			}
		} catch {}
		if (!record.done) return;
		repaint();
		abort.abort();
	};
	const selfCheck = doc.documentElement.dataset.praxityIslands?.split(",").includes("selfCheck");
	const settled = () => !selfCheck || selfCheckConsumers(doc)?.settled() !== false;
	const decide = () => {
		if (!current()) return;
		record.done =
			record.done ||
			(settled() &&
				pageState({
					visited: true,
					endReached: record.end,
					seconds: record.seconds,
					requiredSeconds: facts.requiredSeconds,
					checksAnswered: [answered],
				}) === "done");
		save();
	};
	const readAnswers = () => {
		const candidates = facts.checkIds.filter((id) => {
			const element = main.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"]`);
			return (
				element !== null &&
				!element.closest("[data-group-oneof-unselected]") &&
				!hiddenByLogic(element, main)
			);
		});
		if (!candidates.length) return true;
		const provider = win.__praxityBlockState;
		const choices = provider?.getChoiceDependencyView?.() ?? {
			rows: [],
			questions: {},
			signatures: {},
			readState: (id: string) => provider?.get(id),
		};
		const selfChecks = selfCheckConsumers(doc);
		return candidates.every((id) =>
			checkAnswered(id, {
				block: (blockId) => facts.blocks.get(blockId) as PraxityBlock | undefined,
				choices,
				selfChecks,
			}),
		);
	};
	const refresh = () => {
		answered = false;
		if (!current()) return;
		const latest = ++generation;
		requestSelfCheckFrame(
			() =>
				requestSelfCheckFrame(() => {
					if (latest !== generation) return;
					answered = readAnswers();
					decide();
				}, current),
			current,
		);
	};
	const accrue = () => {
		if (visibleSince === undefined) return;
		const now = Date.now();
		record.seconds += Math.min(MAX_INTERVAL_SECONDS, Math.max(0, (now - visibleSince) / 1000));
		visibleSince = now;
	};
	const tick = () => {
		if (!current()) return;
		if (visibleSince !== undefined) {
			accrue();
			decide();
		}
		if (current()) setSelfCheckTimeout(tick, TICK_MS, current);
	};
	const bar = doc.getElementById("praxity-page-nav");
	const sentinel = doc.createElement("div");
	sentinel.setAttribute("aria-hidden", "true");
	sentinel.dataset.pageProgressEnd = "";
	const checkEnd = () => {
		if (record.end || !intersecting || !current()) return;
		const edge = bar?.getBoundingClientRect();
		const root = doc.documentElement;
		if (
			bar &&
			edge &&
			edge.height > 0 &&
			["sticky", "fixed"].includes(win.getComputedStyle(bar).position) &&
			sentinel.getBoundingClientRect().top > edge.top &&
			(win.scrollY + win.innerHeight < root.scrollHeight - 1 ||
				main.scrollTop + main.clientHeight < main.scrollHeight - 1)
		)
			return;
		record.end = true;
		decide();
	};
	const observer = createSelfCheckIntersectionObserver(current, (entries) => {
		intersecting = entries.some((entry) => entry.isIntersecting);
		checkEnd();
	});
	const barObserver = bar ? createSelfCheckResizeObserver(current, checkEnd) : undefined;

	try {
		record = mergeRecords(record, admitRecord(readAll(win, key)[facts.pageId]));
	} catch {}
	if (record.done) return () => {};
	doc.addEventListener(
		"visibilitychange",
		() => {
			if (doc.visibilityState === "visible") visibleSince ??= Date.now();
			else {
				accrue();
				visibleSince = undefined;
				save();
			}
		},
		{ signal },
	);
	win.addEventListener(
		"pageshow",
		() => {
			if (doc.visibilityState === "visible") visibleSince = Date.now();
			save();
			refresh();
		},
		{ signal },
	);
	for (const type of [
		"praxity:block-interaction",
		"praxity:self-check-completion",
		"praxity:visibility-change",
		"praxity:islands-ready",
	])
		(type === "praxity:islands-ready" ? win : doc).addEventListener(type, refresh, { signal });
	doc.addEventListener("scroll", checkEnd, { capture: true, passive: true, signal });
	win.addEventListener("resize", checkEnd, { signal });
	main.append(sentinel);
	signal.addEventListener("abort", () => {
		observer.disconnect();
		barObserver?.disconnect();
		sentinel.remove();
	});
	if (record.end) decide();
	else {
		observer.observe(sentinel);
		if (bar) barObserver?.observe(bar);
	}
	setSelfCheckTimeout(tick, TICK_MS, current);
	refresh();
	return () => abort.abort();
}

export function attachIsland(win: Window = window): () => void {
	const doc = win.document;
	const { outline, tracking } = readFacts(doc);
	const main = doc.getElementById("main-content");
	if (!outline) return () => {};
	return observeSelfCheckLifetime((current) => {
		const repaint = () =>
			paint(
				doc,
				outline,
				readRecords(win, storageKey(doc, current)),
				new Set(learnerRuntime(current, doc)?.getVisitedPages?.() ?? []),
			);
		repaint();
		const abort = new AbortController();
		win.addEventListener(
			"pageshow",
			(event) => {
				if (event.persisted && current()) repaint();
			},
			{ signal: abort.signal },
		);
		const stop = tracking && main ? track(win, tracking, main, current, repaint) : () => {};
		return () => {
			abort.abort();
			stop();
		};
	}, doc);
}

if (shouldAttachIslandAutomatically()) attachIsland();
