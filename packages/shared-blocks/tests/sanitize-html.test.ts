import { encodeInlineIconNodes } from "@praxity/content-model/inline-icons";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { processMathSpans } from "../src/math/process-math-spans";
import { htmlToPlainText, sanitizeHtml, splitHeadingContent } from "../src/sanitize";
import { writeRawAttributeBrackets } from "./fixtures/raw-attribute-brackets";

describe("htmlToPlainText", () => {
	it("decodes entities once and preserves French non-breaking spaces", () => {
		expect(htmlToPlainText("<p>Classez <em>chaque énoncé</em>&nbsp;: fait\u202f?</p>")).toBe(
			"Classez chaque énoncé \u00a0: fait\u202f?",
		);
		expect(htmlToPlainText("A\u00a0: B\u202f? &#160; &#x202f; &amp; &eacute;")).toBe(
			"A\u00a0: B\u202f? \u00a0 \u202f & é",
		);
		expect(htmlToPlainText("Literal &amp;nbsp; &lt;img src=x&gt;")).toBe(
			"Literal &nbsp; <img src=x>",
		);
	});
	it("keeps tag boundaries and removes unsafe content without executing it", () => {
		expect(
			htmlToPlainText("<p>First</p><p>Second</p><script>secret()</script><style>p{}</style>"),
		).toBe("First Second");
	});
	it("retains generated MathML text used in accessible labels", () => {
		expect(htmlToPlainText("<math><mi>x</mi><mo>&lt;</mo><mn>2</mn></math>")).toBe("x < 2");
	});
});

describe("sanitizeHtml", () => {
	it("strips SVG elements from authored HTML", () => {
		const input =
			'<svg xmlns="http://www.w3.org/2000/svg"><path d="M 0 0 L 10 10"/><circle cx="5" cy="5" r="4"/></svg>';
		const output = sanitizeHtml(input);

		expect(output).not.toContain("<svg");
		expect(output).not.toContain("<path");
		expect(output).not.toContain("<circle");
	});

	it("keeps a text tooltip fallback without sanitized markup", () => {
		const output = sanitizeHtml(
			'<span data-tooltip-content="&lt;strong&gt;Safe&lt;/strong&gt;&lt;img src=x onerror=alert(1)&gt;">Term</span>',
		);
		const container = document.createElement("div");
		container.innerHTML = output;
		const fallback = container.querySelector(".inline-tooltip-fallback");

		expect(fallback?.textContent).toBe(" (Safe)");
		expect(fallback?.children).toHaveLength(0);
	});
});

describe("`>` in attribute values", () => {
	const field = (attributes: string, name = "title") =>
		`<span ${name}="a > b" ${attributes}>word</span>`;
	const icon = `data-praxity-inline-icon="star" data-praxity-inline-icon-nodes="${encodeInlineIconNodes([["path", { d: "M1 1" }]])}"`;
	const math = 'class="praxity-math-inline" data-math-latex="x"';
	const parse = (html: string) => {
		const root = document.createElement("div");
		root.innerHTML = html;
		return root;
	};
	let restore = () => {};

	beforeEach(() => {
		restore = writeRawAttributeBrackets();
	});
	afterEach(() => restore());

	it("keeps the tooltip", () => {
		const root = parse(sanitizeHtml(field('data-tooltip-content="5 > 3"')));
		expect(root.querySelector(".inline-tooltip-fallback")?.textContent).toBe(" (5 > 3)");
		expect(root.querySelector("[title]")?.getAttribute("title")).toBe("a > b");
	});

	it.each([undefined, { interactive: false }, { interactive: "links" as const }])(
		"keeps the icon with options %o",
		(options) => {
			const root = parse(sanitizeHtml(field(icon), options));
			expect(root.querySelectorAll("svg path")).toHaveLength(1);
		},
	);

	it.each([undefined, { interactive: false }, { interactive: "links" as const }])(
		"keeps the math with options %o",
		(options) => {
			const root = parse(processMathSpans(sanitizeHtml(field(math), options)));
			expect(root.querySelectorAll("math")).toHaveLength(1);
		},
	);

	it.each(["heading", "body"] as const)("keeps the math in a split %s", (part) => {
		const html = part === "heading" ? field(math) : `<p>Heading</p><div>${field(math)}</div>`;
		const root = parse(processMathSpans(splitHeadingContent(html)[part]));
		expect(root.querySelectorAll("math")).toHaveLength(1);
	});

	it("keeps the math when a data attribute name contains a wide space", () => {
		const root = parse(processMathSpans(sanitizeHtml(field(math, "data-x\u3000y"))));
		expect(root.querySelectorAll("math")).toHaveLength(1);
	});

	it("keeps the value in ordinary links, images and quotes", () => {
		const root = parse(
			sanitizeHtml(
				'<a href="https://example.com/?a=1&amp;b=2" title="a > b">Link</a><img src="a.png" alt="x -> y"><em title="He said &quot;hi&quot; &amp;lt;">Text &lt;</em>',
			),
		);
		expect(root.querySelector("a")?.getAttribute("href")).toBe("https://example.com/?a=1&b=2");
		expect(root.querySelector("a")?.getAttribute("title")).toBe("a > b");
		expect(root.querySelector("img")?.getAttribute("alt")).toBe("x -> y");
		expect(root.querySelector("em")?.getAttribute("title")).toBe('He said "hi" &lt;');
		expect(root.querySelector("em")?.textContent).toBe("Text <");
	});
});
