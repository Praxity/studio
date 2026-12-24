import type { LearnerBlockStateRuntime } from "@praxity/shared-blocks/learner-block-state";
import { Scorm12Runtime } from "../../src/scorm/api/scorm12";
import { Scorm2004Runtime } from "../../src/scorm/api/scorm2004";
import { XapiRuntime } from "../../src/scorm/api/xapi";
import type { SCORMRuntime } from "../../src/scorm/types";
import { assessmentInteraction } from "../../src/scorm/types";
import type { CourseHostConfig } from "../../template/src/hosts/course-host";
import { createPrivateBlockStateRuntime } from "../../template/src/hosts/private-block-state";
import { moodleStoresScorm12Response, moodleStoresScorm2004Response } from "./moodle-interactions";

export const REPORTING_FORMATS = ["scorm12", "scorm2004", "xapi"] as const;
export type ReportingFormat = (typeof REPORTING_FORMATS)[number];

export interface ReportedAnswer {
	id: string;
	type?: string;
	text?: string;
	result?: string;
	score?: string;
}

function lms(format: "scorm12" | "scorm2004", values: Record<string, string>) {
	const responseField = format === "scorm12" ? "student_response" : "learner_response";
	const accepts =
		format === "scorm12" ? moodleStoresScorm12Response : moodleStoresScorm2004Response;
	const write = (key: string, value: string) => {
		const [, row, field] = /^cmi\.interactions\.(\d+)\.(\w+)$/.exec(key) ?? [];
		if (field === responseField && !accepts(values[`cmi.interactions.${row}.type`], value))
			return "false";
		values[key] = value;
		if (field === "id") values["cmi.interactions._count"] = String(Number(row) + 1);
		return "true";
	};
	const yes = () => "true";
	const read = (key: string) => values[key] ?? "";
	const none = () => "";
	return format === "scorm12"
		? {
				LMSInitialize: yes,
				LMSFinish: yes,
				LMSCommit: yes,
				LMSGetValue: read,
				LMSSetValue: write,
				LMSGetLastError: () => "0",
				LMSGetErrorString: none,
				LMSGetDiagnostic: none,
			}
		: {
				Initialize: yes,
				Terminate: yes,
				Commit: yes,
				GetValue: read,
				SetValue: write,
				GetLastError: () => "0",
				GetErrorString: none,
				GetDiagnostic: none,
			};
}

export function openReportingCourse(
	format: ReportingFormat,
	values: Record<string, string> = {},
	blockStatePolicy: Record<string, "device" | "lms"> = {},
) {
	const statements: Array<{ verb: { id: string }; object: never; result: never }> = [];
	const fetchBefore = globalThis.fetch;
	let runtime: SCORMRuntime;
	if (format === "xapi") {
		globalThis.fetch = async (_url, init) => {
			statements.push(JSON.parse(String(init?.body)));
			return new Response(null, { status: 200 });
		};
		runtime = new XapiRuntime(
			{
				endpoint: "https://lrs.example/xapi/statements",
				auth: "Basic example",
				actorMode: "manual",
				actor: { mbox: "mailto:learner@example.com" },
			},
			"course",
			{
				getItem: (key: string) => values[key] ?? null,
				setItem: (key: string, value: string) => {
					values[key] = value;
				},
				removeItem: (key: string) => {
					delete values[key];
				},
			} as unknown as Storage,
		);
	} else {
		const win = {
			[format === "scorm12" ? "API" : "API_1484_11"]: lms(format, values),
		} as unknown as Window;
		Object.assign(win, { parent: win });
		if (format === "scorm12")
			Object.assign(window, { API: (win as Window & { API?: unknown }).API });
		runtime = format === "scorm12" ? new Scorm12Runtime("course") : new Scorm2004Runtime(win);
	}
	runtime.initialize();
	runtime.setBlockStatePolicy?.(blockStatePolicy);
	const provider: LearnerBlockStateRuntime = createPrivateBlockStateRuntime(
		runtime,
		{ courseId: "course", strings: {}, blockStatePolicy } as unknown as CourseHostConfig,
		window,
	);
	window.__praxityBlockState = provider;
	const report = (event: Event) => {
		const { id, response, correct, score, options } = assessmentInteraction(
			(event as CustomEvent<Record<string, unknown>>).detail,
			"Page",
		);
		runtime.trackInteraction(id, response, correct, score, options);
	};
	document.addEventListener("praxity:assessment-response", report);
	return {
		provider,
		runtime,
		values,
		reported(): ReportedAnswer[] {
			if (format === "xapi")
				return statements
					.filter(({ verb }) => verb.id.endsWith("/answered"))
					.map(({ object, result }) => {
						const { id, definition } = object as {
							id: string;
							definition: { interactionType?: string };
						};
						const { response, success, score } = result as {
							response: string;
							success?: boolean;
							score?: { raw: number };
						};
						return {
							id: id.split("/").at(-1) ?? "",
							type: definition.interactionType,
							text: response,
							result: success === undefined ? "neutral" : success ? "correct" : "incorrect",
							score: score && String(score.raw),
						};
					});
			const count = Number(values["cmi.interactions._count"] ?? 0);
			const field = (row: number, name: string) => values[`cmi.interactions.${row}.${name}`];
			return Array.from({ length: count }, (_, row) => ({
				id: field(row, "id"),
				type: field(row, "type"),
				text: field(row, format === "scorm12" ? "student_response" : "learner_response"),
				result: field(row, "result")?.replace("wrong", "incorrect"),
				score: field(row, "weighting"),
			}));
		},
		close() {
			document.removeEventListener("praxity:assessment-response", report);
			globalThis.fetch = fetchBefore;
			delete window.__praxityBlockState;
			delete (window as Window & { API?: unknown }).API;
		},
	};
}
