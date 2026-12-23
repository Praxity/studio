import { expect, it } from "vitest";
import { frameEdgeFocus } from "../course-preview-frame";

it("focuses a frame edge only when the entry left no element focused", () => {
	document.body.innerHTML = '<a href="#main">Skip</a><main id="main"></main><button>Last</button>';
	const [skip, last] = [...document.querySelectorAll<HTMLElement>("a,button")];
	const focusEdge = frameEdgeFocus(window);
	window.dispatchEvent(new FocusEvent("focus"));
	focusEdge("first");
	expect(document.activeElement).toBe(skip);
	focusEdge("last");
	expect(document.activeElement).toBe(skip);
	window.dispatchEvent(new FocusEvent("focus"));
	last.focus();
	focusEdge("first");
	expect(document.activeElement).toBe(last);
	window.dispatchEvent(new FocusEvent("focus"));
	focusEdge("first");
	expect(document.activeElement).toBe(skip);
});
