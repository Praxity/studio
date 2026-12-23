import { getSignInNotices } from "@praxity/shared-blocks/i18n/sign-in-notices";
import { selfCheckEpochTicket } from "@praxity/shared-blocks/self-check-consumers";
import { runtimeUuid } from "../../../src/scorm/api/runtime-uuid";
import { isRecord, parseJsonRecord } from "./host-json";

const FIRST_RETRY_DELAY = 30_000;
const LONGEST_RETRY_DELAY = 600_000;
const EXPIRY_TOLERANCE = 60_000;

interface Waiting {
	answer: Record<string, unknown>;
	answeredAt: number;
}

export interface RuntimePage {
	version: string;
	learner: string;
	signedInUntil: number;
}

export function sendRuntimeAnswers(win: Window & typeof globalThis, page: RuntimePage): void {
	const store = waitingAnswers(win, `praxity-answer:${page.learner}:`);
	const showNotice = signInNotice(win);
	const sending = new Set<string>();
	let timer: number | undefined;
	let delay = FIRST_RETRY_DELAY;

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
			store.remove(id);
			delay = FIRST_RETRY_DELAY;
			if (status < 400) {
				showNotice();
				resend();
			}
			return;
		}
		if (signedOut) {
			const expired = status === 401 && Date.now() >= page.signedInUntil - EXPIRY_TOLERANCE;
			if (expired) showNotice("expired");
			else if (justGiven) {
				showNotice("ended");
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
	win.document.addEventListener("praxity:assessment-response", (event) => {
		const current = selfCheckEpochTicket(win.document, event);
		const detail = (event as CustomEvent<Record<string, unknown>>).detail;
		const selectedOptionIds = detail?.selectedOptionIds;
		if (!current() || event.defaultPrevented || !Array.isArray(selectedOptionIds)) return;
		const id = runtimeUuid();
		const waiting = {
			answer: {
				attemptId: id,
				kind: "choice-attempt",
				contentVersion: page.version,
				questionId: detail.blockId,
				selectedOptionIds,
				response: detail.result === "neutral" ? "dont-know" : "selected",
				try: detail.attemptsUsed,
			},
			answeredAt: Date.now(),
		};
		store.add(id, waiting);
		void send(id, waiting, true);
	});
	resend();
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

function signInNotice(win: Window): (reason?: "expired" | "ended") => void {
	const doc = win.document;
	const region = doc.createElement("div");
	region.dataset.signInNotice = "";
	region.setAttribute("role", "status");
	region.style.cssText = "position:sticky;bottom:0;z-index:10";
	doc.body.append(region);
	return (reason) => {
		if (!reason) return region.replaceChildren();
		const { text, action } = getSignInNotices(doc.documentElement.lang)[reason];
		const notice = doc.createElement("p");
		notice.style.cssText =
			"margin:0;padding:var(--space-3);background:var(--praxity-color-surface,Canvas);color:var(--praxity-color-text,CanvasText);border-block-start:2px solid currentColor;font-family:var(--praxity-font-family)";
		const link = doc.createElement("a");
		link.href = win.location.pathname;
		link.textContent = action;
		link.style.color = "inherit";
		notice.append(`${text} `, link);
		region.replaceChildren(notice);
	};
}
