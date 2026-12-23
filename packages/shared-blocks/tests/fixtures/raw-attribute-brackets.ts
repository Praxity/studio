import { renderedHtmlTree } from "../../src/sanitize";

export function writeRawAttributeBrackets(): () => void {
	let prototype: object = renderedHtmlTree("<p>Text</p>");
	while (!Object.hasOwn(prototype, "innerHTML")) prototype = Object.getPrototypeOf(prototype);
	const original = Object.getOwnPropertyDescriptor(prototype, "innerHTML");
	if (!original?.get) throw new Error("Expected an innerHTML getter");
	const read = original.get;
	Object.defineProperty(prototype, "innerHTML", {
		...original,
		get() {
			return String(read.call(this)).replace(/="[^"]*"/g, (value) =>
				value.replaceAll("&lt;", "<").replaceAll("&gt;", ">"),
			);
		},
	});
	const restore = () => Object.defineProperty(prototype, "innerHTML", original);
	if (renderedHtmlTree('<i title="a > b">Text</i>').innerHTML !== '<i title="a > b">Text</i>') {
		restore();
		throw new Error("Expected raw angle brackets in attribute values");
	}
	return restore;
}
