const KEYBOARD_CONTROLS =
	'nav,form,input,textarea,select,button,a,summary,audio,video,[contenteditable]:not([contenteditable="false"]),[role="button"],[role="textbox"],[role="slider"],[role="spinbutton"],[role="radiogroup"],[role="radio"],[role="listbox"],[role="combobox"],[role="menu"],[role="menubar"],[role="tablist"],[role="tree"],[role="treegrid"],[role="grid"],[role="scrollbar"],[role="toolbar"],[data-praxity-swipe-ignore]';
const CONTENT_SCROLLERS =
	".praxity-table-scroll-region,.praxity-code-pre,.praxity-math-block,.praxity-hotspot-scroll,.praxity-matrix-table-wrap,.praxity-categorize-table-wrap";

export function isKeyboardControl(target: Element): boolean {
	return target.closest(KEYBOARD_CONTROLS) !== null;
}

export function keepsArrowKeys(target: Element): boolean {
	return isKeyboardControl(target) || target.closest(CONTENT_SCROLLERS) !== null;
}
