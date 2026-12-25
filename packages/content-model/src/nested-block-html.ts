import { escapeHtml } from "./constants";

export function nestedBlockHtml(block: {
	type?: unknown;
	data?: Record<string, unknown> | null;
}): string {
	const data = block.data ?? {};
	if (block.type === "image") {
		const src = String(data.src ?? "").replace(/^\/assets\//, "assets/");
		const alt = data.decorative === true ? "" : String(data.alt ?? "");
		return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}"${data.decorative === true ? ' role="presentation"' : ""}>`;
	}
	if (block.type === "code")
		return `<pre><code>${escapeHtml(String(data.code ?? ""))}</code></pre>`;
	return typeof data.content === "string" ? data.content : "";
}
