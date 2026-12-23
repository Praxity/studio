const KEYBOARD_CONTROLS =
	'nav,form,input,textarea,select,button,a,summary,audio,video,[contenteditable]:not([contenteditable="false"]),[role="button"],[role="textbox"],[role="slider"],[role="spinbutton"],[role="radiogroup"],[role="radio"],[role="listbox"],[role="combobox"],[role="menu"],[role="menubar"],[role="tablist"],[role="tree"],[role="treegrid"],[role="grid"],[role="scrollbar"],[role="toolbar"],[data-praxity-swipe-ignore]';

export function keepsArrowKeys(target: Element): boolean {
	return target.closest(KEYBOARD_CONTROLS) !== null;
}
