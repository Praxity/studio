import { escapeHtml } from "./constants";

export function nestedBlockHtml(block: {
	type?: unknown;
	data?: Record<string, unknown> | null;
}): string {
	const data = block.data ?? {};
	if (block.type === "image")
		return `<img src="${escapeHtml(String(data.src ?? ""))}" alt="${escapeHtml(String(data.alt ?? ""))}">`;
	if (block.type === "code")
		return `<pre><code>${escapeHtml(String(data.code ?? ""))}</code></pre>`;
	return typeof data.content === "string" ? data.content : "";
}
