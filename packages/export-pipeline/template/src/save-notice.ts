import { resolveLocale } from "@praxity/shared-blocks/i18n/locale";
import { saveRefusedStrings } from "@praxity/shared-blocks/i18n/save-refused-strings";
import type { ScormSaveRefusal } from "../../src/scorm/api/session";
import { keepPlace } from "./load-notice";

const QUESTIONS = '[data-island="assessment"],[data-island="assessmentGroup"]';

export function installSaveNotice(doc: Document, view: Window & typeof globalThis) {
	view.addEventListener("praxity:scorm-session-ended", (event) => {
		const { answeredId } = (event as CustomEvent<ScormSaveRefusal | null>).detail ?? {};
		const activity = answeredId ? doc.getElementById(`block-${answeredId}`) : null;
		if (activity?.matches(QUESTIONS) || doc.querySelector("[data-save-notice]")) return;
		const slides = doc.querySelector(".deck-workspace");
		const place = slides ?? activity ?? doc.querySelector("#main-content > *");
		const notice = doc.createElement("p");
		notice.className = `${!slides && activity ? "praxity-load-notice" : "praxity-resume-summary"} praxity-text-error`;
		notice.dataset.saveNotice = "";
		notice.lang = resolveLocale(doc.documentElement.lang);
		notice.setAttribute("role", "status");
		const tell = () => notice.append(saveRefusedStrings[resolveLocale(notice.lang)]);
		keepPlace(doc, view, () => place?.before(notice));
		view.setTimeout(() => keepPlace(doc, view, tell), 100);
	});
}
