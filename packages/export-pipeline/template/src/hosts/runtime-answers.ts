import { getSignInNotices } from "@praxity/shared-blocks/i18n/sign-in-notices";
import { selfCheckEpochTicket } from "@praxity/shared-blocks/self-check-consumers";
import { runtimeUuid } from "../../../src/scorm/api/runtime-uuid";
import { isRecord, parseJsonRecord } from "./host-json";
import type { LessonEvent } from "./runtime-lessons";

const FIRST_RETRY_DELAY = 30_000;
const LONGEST_RETRY_DELAY = 600_000;
const EXPIRY_TOLERANCE = 60_000;
const ANSWER = "choice-attempt";
const WRITTEN = "written-answer-exists";

interface Waiting {
	answer: Record<string, unknown>;
	answeredAt: number;
}

export interface RuntimePage {
	version: string;
	learner: string;
	isCurrent: () => boolean;
	signedInUntil: number;
}

export function sendRuntimeEvents(
	win: Window & typeof globalThis,
	page: RuntimePage,
): (kind: LessonEvent, lessonId: string) => void {
	const recorded = `praxity-lesson:${page.learner}:`;
	const store = waitingAnswers(win, `praxity-answer:${page.learner}:`);
	const notice = signInNotice(win);
	const sending = new Set<string>();
	let timer: number | undefined;
	let delay = FIRST_RETRY_DELAY;

	const show = (reason: "expired" | "ended", { kind }: Record<string, unknown>) => {
		if (kind === ANSWER) notice.show(reason);
	};
	const send = async (id: string, { answer, answeredAt }: Waiting, justGiven = false) => {
		if (sending.has(id)) return;
		sending.add(id);
		const status = await win
			.fetch("/api/course-events", {
				method: "POST",
				headers: { "Content-Type": "application/json", "Praxity-Learner": page.learner },
				body: JSON.stringify({ ...answer, age: Math.max(0, Date.now() - answeredAt) }),
				keepalive: true,
			})
			.then(
				(response) => response.status,
				() => 0,
			);
		sending.delete(id);
		const signedOut = status === 401 || status === 412;
		if (status !== 0 && status !== 429 && status < 500 && !signedOut) {
			if (answer.lessonId) remember(win, `${recorded}${answer.kind}:${answer.lessonId}`);
			store.remove(id);
			delay = FIRST_RETRY_DELAY;
			if (status < 400) {
				notice.clear();
				resend();
			}
			return;
		}
		if (signedOut) {
			const expired = status === 401 && Date.now() >= page.signedInUntil - EXPIRY_TOLERANCE;
			if (expired) show("expired", answer);
			else if (justGiven) {
				show("ended", answer);
				store.remove(id);
			}
		}
		if (timer !== undefined || !store.all().size) return;
		timer = win.setTimeout(resend, delay);
		delay = Math.min(delay * 2, LONGEST_RETRY_DELAY);
	};
	const resend = () => {
		win.clearTimeout(timer);
		timer = undefined;
		for (const [id, waiting] of [...store.all()]) void send(id, waiting);
	};

	win.addEventListener("online", resend);
	win.addEventListener("pagehide", resend);
	win.document.addEventListener("visibilitychange", () => {
		if (win.document.visibilityState === "visible") resend();
	});
	const record = (event: Record<string, unknown>) => {
		const id = runtimeUuid();
		const answer = { attemptId: id, kind: ANSWER, contentVersion: page.version, ...event };
		if (!page.isCurrent()) return show("ended", answer);
		const waiting = { answer, answeredAt: Date.now() };
		store.add(id, waiting);
		void send(id, waiting, true);
	};
	win.document.addEventListener("praxity:assessment-response", (event) => {
		const current = selfCheckEpochTicket(win.document, event);
		const detail = (event as CustomEvent<Record<string, unknown>>).detail;
		const selectedOptionIds = detail?.selectedOptionIds;
		if (!current() || event.defaultPrevented || !Array.isArray(selectedOptionIds)) return;
		record({
			questionId: detail.blockId,
			selectedOptionIds,
			response: detail.result === "neutral" ? "dont-know" : "selected",
			try: detail.attemptsUsed,
		});
	});
	win.document.addEventListener("praxity:highlight-checked", (event) => {
		const { blockId, selectedOptionIds } = (event as CustomEvent).detail;
		record({ questionId: blockId, selectedOptionIds, response: "selected", try: 1 });
	});
	const recordWritten = (event: Event) => {
		const { blockId, blockType } = (event as CustomEvent).detail;
		if (event.type === "praxity:block-interaction" && blockType !== "selfCheck") return;
		if (selfCheckEpochTicket(win.document, event)()) record({ kind: WRITTEN, questionId: blockId });
	};
	win.document.addEventListener("praxity:block-interaction", recordWritten);
	win.document.addEventListener("praxity:distractor-answer-checked", recordWritten);
	resend();
	return (kind, lessonId) => {
		if (isRemembered(win, `${recorded}${kind}:${lessonId}`)) return;
		for (const { answer } of store.all().values())
			if (answer.kind === kind && answer.lessonId === lessonId) return;
		record({ kind, lessonId });
	};
}

function remember(win: Window, key: string): void {
	try {
		win.sessionStorage.setItem(key, "1");
	} catch {}
}

function isRemembered(win: Window, key: string): boolean {
	try {
		return win.sessionStorage.getItem(key) !== null;
	} catch {
		return false;
	}
}

function waitingAnswers(win: Window, prefix: string) {
	const waiting = new Map<string, Waiting>();
	let storage: Storage | undefined;
	try {
		storage = win.localStorage;
		for (const key of Object.keys(storage).filter((key) => key.startsWith(prefix))) {
			const saved = parseJsonRecord(storage.getItem(key));
			if (isRecord(saved?.answer) && typeof saved.answeredAt === "number")
				waiting.set(key.slice(prefix.length), {
					answer: saved.answer,
					answeredAt: saved.answeredAt,
				});
			else storage.removeItem(key);
		}
	} catch {}
	return {
		all: (): ReadonlyMap<string, Waiting> => waiting,
		add(id: string, answer: Waiting) {
			waiting.set(id, answer);
			try {
				storage?.setItem(prefix + id, JSON.stringify(answer));
			} catch {}
		},
		remove(id: string) {
			waiting.delete(id);
			try {
				storage?.removeItem(prefix + id);
			} catch {}
		},
	};
}

function signInNotice(win: Window) {
	const doc = win.document;
	const notices = getSignInNotices(doc.documentElement.lang);
	const dialog = doc.createElement("dialog");
	dialog.dataset.signInNotice = "";
	dialog.setAttribute("aria-labelledby", "praxity-sign-in-notice");
	dialog.style.cssText =
		"box-sizing:border-box;max-inline-size:min(28rem,calc(100vw - 2rem));padding:1.5rem;border:1px solid currentColor;border-radius:.5rem;background:var(--praxity-color-surface,Canvas);color:var(--praxity-color-text,CanvasText);font-family:var(--praxity-font-family);line-height:1.5";
	doc.body.append(dialog);
	let shown: "expired" | "ended" | undefined;
	const show = (reason: "expired" | "ended") => {
		if (shown === reason || shown === "ended") return;
		shown = reason;
		const text = doc.createElement("p");
		text.id = "praxity-sign-in-notice";
		text.style.cssText = "margin:0 0 1rem";
		text.textContent = notices[reason].text;
		const link = doc.createElement("a");
		link.href = win.location.pathname;
		link.textContent = notices[reason].action;
		link.style.cssText = "display:inline-block;padding-block:.5rem;color:inherit";
		dialog.replaceChildren(text, link);
		if (reason === "expired") {
			const close = doc.createElement("button");
			close.type = "button";
			close.textContent = notices.close;
			close.style.cssText =
				"margin-inline-start:1.5rem;padding:.5rem 1rem;border:1px solid currentColor;border-radius:.25rem;background:none;color:inherit;font:inherit;cursor:pointer";
			close.addEventListener("click", () => dialog.close());
			dialog.append(close);
		}
		if (!dialog.open) dialog.showModal();
	};
	dialog.addEventListener("close", () => {
		if (shown === "ended") dialog.showModal();
	});
	return {
		show,
		clear() {
			if (shown !== "expired") return;
			shown = undefined;
			dialog.close();
		},
	};
}
