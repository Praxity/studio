import { resolveLocale } from "@praxity/shared-blocks/i18n/locale";
import { saveRefusedStrings } from "@praxity/shared-blocks/i18n/save-refused-strings";
import type { ScormSaveRefusal } from "../../src/scorm/api/session";
import { keepPlace } from "./load-notice";

const QUESTIONS = '[data-island="assessment"],[data-island="assessmentGroup"]';
const GROUPED = "[data-assessment-group],[data-assessment-group-context]";
const WHOLE = `[data-block-id],form,.praxity-float-region,${GROUPED}`;

export function installSaveNotice(doc: Document, view: Window & typeof globalThis) {
	view.addEventListener("praxity:scorm-session-ended", (event) => {
		const { answeredId } = (event as CustomEvent<ScormSaveRefusal | null>).detail ?? {};
		const answered = answeredId ? doc.getElementById(`block-${answeredId}`) : null;
		if (answered?.matches(QUESTIONS) || doc.querySelector("[data-save-notice]")) return;
		const slides = doc.querySelector(".deck-workspace");
		const top = slides ?? doc.querySelector("#main-content > *");
		if (!top) return;
		const notice = doc.createElement("p");
		notice.className = "praxity-resume-summary praxity-text-error";
		notice.dataset.saveNotice = "";
		notice.lang = resolveLocale(doc.documentElement.lang);
		const text = saveRefusedStrings[resolveLocale(notice.lang)];
		notice.textContent = text;
		const seen = slides ? undefined : firstSeen(doc, view, top, notice);
		if (seen) notice.className = "praxity-load-notice praxity-text-error";
		keepPlace(
			doc,
			view,
			() => {
				(seen ?? top).before(notice);
				notice.style.minHeight = `${notice.offsetHeight}px`;
				notice.textContent = "";
			},
			seen,
		);
		notice.setAttribute("role", "status");
		view.setTimeout(() => {
			notice.textContent = text;
			notice.style.minHeight = "";
		}, 100);
	});
}

function firstSeen(doc: Document, view: Window, top: Element, notice: HTMLElement) {
	const main = top.parentElement as HTMLElement;
	if (!view.scrollY && !main.scrollTop) return;
	main.append(notice);
	const room = notice.offsetHeight + 16;
	notice.remove();
	return [...main.querySelectorAll("[data-block-id]")].find((block) => {
		const { left, width, height, top } = block.getBoundingClientRect();
		const shows = (y: number) => main.contains(doc.elementFromPoint(left + width / 2, y));
		return (
			height > 0 &&
			!block.matches(GROUPED) &&
			!block.parentElement?.closest(WHOLE) &&
			shows(top - room) &&
			shows(top + room)
		);
	});
}
