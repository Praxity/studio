import type { PraxityBlock } from "@praxity/content-model";
import { learnerRuntime } from "@praxity/shared-blocks/learner-block-state";
import {
	flattenLogicBlocks,
	type LogicBlockLike,
} from "@praxity/shared-blocks/logic/flatten-blocks";
import { checkAnswered, pageState } from "@praxity/shared-blocks/page-progress";
import {
	createSelfCheckIntersectionObserver,
	observeSelfCheckLifetime,
	selfCheckConsumers,
	selfCheckEpochTicket,
	setSelfCheckTimeout,
	shouldAttachIslandAutomatically,
} from "@praxity/shared-blocks/self-check-consumers";
import { deviceStateScope } from "../hosts/private-block-state";

export interface PageProgressRecord {
	seconds: number;
	end: boolean;
	done: boolean;
}

interface PageFacts {
	pageId: string;
	checkIds: string[];
	requiredSeconds: number;
	blocks: Map<string, LogicBlockLike>;
}

const TICK_MS = 1000;
const MAX_TICK_SECONDS = 5;

function storageKey(doc: Document, current: () => boolean): string | undefined {
	const courseId = doc.getElementById("praxity-course-meta")?.dataset.courseId;
	const runtime = learnerRuntime(current, doc) as
		| { getLearnerIdentity?(): { learnerId?: string } | null }
		| undefined;
	return courseId && runtime
		? `praxity-progress:${deviceStateScope(courseId, runtime.getLearnerIdentity?.()?.learnerId)}`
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

export function readPageProgress(
	win: Window = window,
): Readonly<Record<string, PageProgressRecord>> {
	try {
		const key = storageKey(win.document, selfCheckEpochTicket(win.document));
		const records: Record<string, PageProgressRecord> = {};
		for (const [pageId, value] of Object.entries(key ? readAll(win, key) : {})) {
			const record = admitRecord(value);
			if (record) records[pageId] = record;
		}
		return records;
	} catch {
		return {};
	}
}

function readFacts(doc: Document): PageFacts | undefined {
	try {
		const config = JSON.parse(doc.getElementById("praxity-config")?.textContent ?? "") as {
			pageId?: unknown;
			blocks?: unknown;
			pageProgress?: { progressCheckIds?: unknown; requiredSeconds?: unknown };
		};
		const facts = config.pageProgress;
		if (
			typeof config.pageId !== "string" ||
			!Array.isArray(facts?.progressCheckIds) ||
			typeof facts.requiredSeconds !== "number"
		)
			return undefined;
		return {
			pageId: config.pageId,
			checkIds: facts.progressCheckIds.filter((id): id is string => typeof id === "string"),
			requiredSeconds: facts.requiredSeconds,
			blocks: new Map(
				flattenLogicBlocks(
					Array.isArray(config.blocks) ? (config.blocks as LogicBlockLike[]) : [],
				).map((block) => [block.id, block]),
			),
		};
	} catch {
		return undefined;
	}
}

function counts(element: HTMLElement | null, main: HTMLElement): boolean {
	if (!element || element.closest("[data-group-oneof-unselected]")) return false;
	for (let node: HTMLElement | null = element; node && node !== main; node = node.parentElement)
		if (node.hidden && (node.hasAttribute("data-block-id") || node.matches(".praxity-section")))
			return false;
	return true;
}

function track(
	win: Window,
	facts: PageFacts,
	main: HTMLElement,
	lifetime: () => boolean,
): () => void {
	const doc = win.document;
	const key = storageKey(doc, lifetime);
	if (!key) return () => {};
	const abort = new AbortController();
	const current = () => lifetime() && !abort.signal.aborted;
	let record: PageProgressRecord = { seconds: 0, end: false, done: false };
	try {
		record = admitRecord(readAll(win, key)[facts.pageId]) ?? record;
	} catch {}
	if (record.done) return () => {};
	let last = Date.now();

	const save = () => {
		try {
			const all = readAll(win, key);
			all[facts.pageId] = { ...record, seconds: Math.floor(record.seconds) };
			win.localStorage.setItem(key, JSON.stringify(all));
		} catch {}
	};
	const answered = () => {
		const provider = win.__praxityBlockState;
		const choices = provider?.getChoiceDependencyView?.() ?? {
			rows: [],
			questions: {},
			signatures: {},
			readState: (id: string) => provider?.get(id),
		};
		const selfChecks = selfCheckConsumers(doc);
		return facts.checkIds
			.filter((id) =>
				counts(doc.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"]`), main),
			)
			.map((id) =>
				checkAnswered(id, {
					block: (blockId) => facts.blocks.get(blockId) as PraxityBlock | undefined,
					choices,
					selfChecks,
				}),
			);
	};
	const evaluate = () => {
		if (!current()) return;
		record.done =
			pageState({
				visited: true,
				endReached: record.end,
				seconds: record.seconds,
				requiredSeconds: facts.requiredSeconds,
				checksAnswered: answered(),
			}) === "done";
		save();
		if (record.done) abort.abort();
	};
	const tick = () => {
		const now = Date.now();
		if (doc.visibilityState === "visible")
			record.seconds += Math.min(MAX_TICK_SECONDS, Math.max(0, (now - last) / 1000));
		last = now;
		evaluate();
		if (current()) setSelfCheckTimeout(tick, TICK_MS, current);
	};
	doc.addEventListener(
		"visibilitychange",
		() => {
			last = Date.now();
		},
		{ signal: abort.signal },
	);
	for (const type of [
		"praxity:block-interaction",
		"praxity:self-check-completion",
		"praxity:visibility-change",
	])
		doc.addEventListener(type, evaluate, { signal: abort.signal });
	const sentinel = doc.createElement("div");
	sentinel.setAttribute("aria-hidden", "true");
	sentinel.dataset.pageProgressEnd = "";
	main.append(sentinel);
	const bar = doc.getElementById("praxity-page-nav");
	const covered =
		bar && ["sticky", "fixed"].includes(win.getComputedStyle(bar).position)
			? bar.getBoundingClientRect().height
			: 0;
	const observer = createSelfCheckIntersectionObserver(
		current,
		(entries) => {
			if (!entries.some((entry) => entry.isIntersecting)) return;
			observer.disconnect();
			record.end = true;
			evaluate();
		},
		{ rootMargin: `0px 0px -${Math.round(covered)}px 0px` },
	);
	abort.signal.addEventListener("abort", () => {
		observer.disconnect();
		sentinel.remove();
	});
	setSelfCheckTimeout(tick, TICK_MS, current);
	if (record.end) evaluate();
	else observer.observe(sentinel);
	return () => abort.abort();
}

export function attachIsland(win: Window = window): () => void {
	const facts = readFacts(win.document);
	const main = win.document.getElementById("main-content");
	if (!facts || !main) return () => {};
	return observeSelfCheckLifetime((current) => track(win, facts, main, current), win.document);
}

if (shouldAttachIslandAutomatically()) attachIsland();
