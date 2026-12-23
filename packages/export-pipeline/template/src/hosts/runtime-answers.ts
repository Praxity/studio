import { selfCheckEpochTicket } from "@praxity/shared-blocks/self-check-consumers";
import { runtimeUuid } from "../../../src/scorm/api/runtime-uuid";

const FIRST_RETRY_DELAY = 30_000;
const LONGEST_RETRY_DELAY = 600_000;

export function sendRuntimeAnswers(win: Window & typeof globalThis, contentVersion: string): void {
	const waiting = new Map<Record<string, unknown>, number>();
	let timer: number | undefined;
	let delay = FIRST_RETRY_DELAY;

	const send = async (answer: Record<string, unknown>, answeredAt: number) => {
		waiting.delete(answer);
		const status = await win
			.fetch("/api/course-events", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ ...answer, age: Math.max(0, Date.now() - answeredAt) }),
				keepalive: true,
			})
			.then(
				(response) => response.status,
				() => 0,
			);
		if (status !== 0 && status !== 429 && status < 500) {
			delay = FIRST_RETRY_DELAY;
			if (status < 400) resend();
			return;
		}
		waiting.set(answer, answeredAt);
		if (timer !== undefined) return;
		timer = win.setTimeout(resend, delay);
		delay = Math.min(delay * 2, LONGEST_RETRY_DELAY);
	};
	const resend = () => {
		win.clearTimeout(timer);
		timer = undefined;
		for (const [answer, answeredAt] of [...waiting]) void send(answer, answeredAt);
	};

	win.addEventListener("online", resend);
	win.addEventListener("pagehide", resend);
	win.document.addEventListener("praxity:assessment-response", (event) => {
		const current = selfCheckEpochTicket(win.document, event);
		const detail = (event as CustomEvent<Record<string, unknown>>).detail;
		const selectedOptionIds = detail?.selectedOptionIds;
		if (!current() || event.defaultPrevented || !Array.isArray(selectedOptionIds)) return;
		void send(
			{
				attemptId: runtimeUuid(),
				kind: "choice-attempt",
				contentVersion,
				questionId: detail.blockId,
				selectedOptionIds,
				response: detail.result === "neutral" ? "dont-know" : "selected",
			},
			Date.now(),
		);
	});
}
