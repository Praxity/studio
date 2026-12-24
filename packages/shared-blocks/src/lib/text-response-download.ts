import { strToU8, zipSync } from "fflate";
import { nameText, withoutDefinitions } from "../viewer/name-text";

export type TextResponseDownloadFormat = "txt" | "docx";

function escapeXml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

function paragraphs(value: string, style?: string): string {
	return value
		.split(/\r?\n/)
		.map(
			(line) =>
				`<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${escapeXml(line || " ")}</w:t></w:r></w:p>`,
		)
		.join("");
}

export function createTextResponsesDocx(
	entries: Array<{ question: string; response: string; savedDate?: string }>,
): Uint8Array {
	const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${entries.map(({ question, response, savedDate }) => paragraphs(question, "Heading1") + paragraphs(response) + (savedDate ? paragraphs(savedDate) : "")).join("")}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
	return zipSync(
		{
			"[Content_Types].xml": strToU8(
				'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
			),
			"_rels/.rels": strToU8(
				'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
			),
			"word/document.xml": strToU8(documentXml),
			"word/_rels/document.xml.rels": strToU8(
				'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
			),
			"word/styles.xml": strToU8(
				'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="160"/></w:pPr><w:rPr><w:sz w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style></w:styles>',
			),
		},
		{ level: 6 },
	);
}

function safeFilename(question: string, extension: TextResponseDownloadFormat): string {
	const stem = question
		.normalize("NFKD")
		.replace(/[^\p{L}\p{N}]+/gu, "-")
		.replace(/^-|-$/g, "")
		.slice(0, 60)
		.toLowerCase();
	return `${stem || "response"}.${extension}`;
}

export function downloadTextResponse(
	format: TextResponseDownloadFormat,
	question: string,
	response: string,
	savedDate?: string,
): void {
	downloadTextResponses(format, question, [{ question, response, savedDate }]);
}

export function downloadTextResponses(
	format: TextResponseDownloadFormat,
	title: string,
	entries: Array<{ question: string; response: string; savedDate?: string }>,
): void {
	const blob =
		format === "docx"
			? new Blob([createTextResponsesDocx(entries).slice().buffer as ArrayBuffer], {
					type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
				})
			: new Blob(
					[
						entries
							.map(
								({ question, response, savedDate }) =>
									`${question}\n\n${response}\n${savedDate ? `${savedDate}\n` : ""}`,
							)
							.join("\n"),
					],
					{ type: "text/plain;charset=utf-8" },
				);
	const url = URL.createObjectURL(blob);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = safeFilename(title, format);
	anchor.click();
	setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function downloadAssessmentGroup(
	format: TextResponseDownloadFormat,
	title: string,
	members: HTMLElement[],
	fallback: string,
): void {
	downloadTextResponses(
		format,
		title,
		members.map((member, index) => ({
			savedDate: member.querySelector("[data-journal-saved-date]")?.textContent?.trim(),
			question: [
				nameText(
					member.querySelector(".praxity-assessment-stem-content, .praxity-assessment-stem"),
				).replace(/\s*required$/i, "") || fallback.replace("{index}", String(index + 1)),
				...[
					...(withoutDefinitions(member.querySelector(".praxity-assessment-stem-body"))
						?.childNodes ?? []),
				]
					.map((paragraph) => paragraph.textContent?.trim())
					.filter((paragraph): paragraph is string => Boolean(paragraph)),
			].join("\n\n"),
			response:
				member.querySelector<HTMLInputElement | HTMLTextAreaElement>(
					"textarea,input:not([type=hidden])",
				)?.value ?? "",
		})),
	);
}
