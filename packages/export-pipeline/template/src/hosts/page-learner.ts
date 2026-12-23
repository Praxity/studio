const KEY = "praxity-learner";

export function followPageLearner(win: Window, learner: string): () => boolean {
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
	const follow = () => {
		if (!isCurrent()) win.location.reload();
	};
	win.addEventListener("storage", follow);
	win.addEventListener("pageshow", follow);
	win.document.addEventListener("visibilitychange", follow);
	return isCurrent;
}
