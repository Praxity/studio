const KEY = "praxity-learner";

export function followPageLearner(win: Window & typeof globalThis, learner: string): () => boolean {
	const isCurrent = () => {
		try {
			return (win.localStorage.getItem(KEY) ?? learner) === learner;
		} catch {
			return true;
		}
	};
	try {
		win.localStorage.setItem(KEY, learner);
	} catch {}
	keepInputsOutOfHistory(win);
	if (!isCurrent()) return () => true;
	const follow = () => {
		if (isCurrent()) return;
		win.document.documentElement.style.visibility = "hidden";
		win.document.body.inert = true;
		win.location.reload();
	};
	win.addEventListener("storage", follow);
	win.addEventListener("pageshow", follow);
	win.document.addEventListener("visibilitychange", follow);
	return isCurrent;
}

function keepInputsOutOfHistory(win: Window & typeof globalThis): void {
	const doc = win.document;
	const form = doc.createElement("form");
	form.id = "praxity-learner-inputs";
	form.hidden = true;
	form.setAttribute("autocomplete", "off");
	doc.body.append(form);
	const cover = () => {
		for (const control of doc.querySelectorAll<
			HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
		>(":is(input,select,textarea):not([autocomplete=off])")) {
			control.setAttribute("autocomplete", "off");
			if (control.localName !== "textarea") continue;
			if (control.form) control.form.setAttribute("autocomplete", "off");
			else control.setAttribute("form", form.id);
		}
	};
	cover();
	new win.MutationObserver(cover).observe(doc.body, { childList: true, subtree: true });
}
