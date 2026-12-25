import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
	type OperationRefusal,
	type OperationRefusalCode,
	operationRefusalCodes,
} from "@praxity/grammar/src/operations/contract.ts";
import { CourseSettingError } from "../shared/course-manifest";
import { OldFormatError } from "../shared/old-format-error";
import { projectIdentityRecoveryAdvice } from "../shared/project-write-errors";
import type { CliExecution } from "./cli";
import en from "./cli-messages/en.json" with { type: "json" };
import fr from "./cli-messages/fr.json" with { type: "json" };
import type { PageSelectionRefusal } from "./operations/block-inspection";
import type { OperationService, SourceRefusal } from "./operations/operation-service";
import { sourceErrorRepair } from "./studio/identity-review";

const messages = { en: en.edit, fr: fr.edit };
type Language = keyof typeof messages;

export const editExitCodes = {
	ok: 0,
	failed: 1,
	"invalid-args": 2,
	"empty-text": 9,
	"line-break": 10,
	"unsupported-syntax": 11,
	"list-marker": 12,
	settings: 13,
	"source-invalid": 14,
	"bad-yaml": 15,
	"identity-retirement-pending": 16,
	orphaned: 3,
	ambiguous: 4,
	stale: 5,
	"not-allowed": 6,
	conflict: 7,
	"escapes-range": 8,
} as const satisfies Record<OperationRefusalCode | "failed" | "ok", number>;
export type EditExitCode = (typeof editExitCodes)[keyof typeof editExitCodes];

export const editRefusalCatalogue = Object.fromEntries(
	([...operationRefusalCodes, "failed"] as const).map((code) => [
		code,
		{
			en: messages.en[code],
			fr: messages.fr[code],
			exitCode: editExitCodes[code],
		},
	]),
) as Record<OperationRefusalCode | "failed", { en: string; fr: string; exitCode: EditExitCode }>;

function languageFromArgs(args: string[]): Language {
	return args[args.indexOf("--lang") + 1] === "fr" ? "fr" : "en";
}

interface RefusalMessage {
	key: keyof (typeof messages)[Language];
	params: Record<string, string | number>;
	candidates?: PageSelectionRefusal["candidates"];
}

class EditRefusal extends Error {
	constructor(
		readonly code: OperationRefusalCode | "failed",
		readonly pageSelection?: RefusalMessage,
		readonly sourceError?: SourceRefusal,
		readonly reason?: OperationRefusal["reason"],
	) {
		super(code);
	}
}
function invalid(): never {
	throw new EditRefusal("invalid-args");
}

export function editHelp(args: string[]): string {
	const codes = Object.entries(editExitCodes)
		.map(([code, status]) => `${status}=${code}`)
		.join(", ");
	return `  praxity edit <course> <operation> [--at <address|uuid|rendered-node-id> | --line <file:line[-end]> | --page <name|number|file:page> --block <number> | --find <text>] [--rendered] [--arg k=v] [--dry-run] [--expect-revision <sha256>] [--json] [--lang en|fr]\n\n${messages[languageFromArgs(args)].renderedUsage}\n${messages[languageFromArgs(args)].exitCodes.replace("{codes}", codes)}`;
}

export async function runInspectBlocksCli(args: string[]): Promise<CliExecution> {
	const language = languageFromArgs(args);
	try {
		if (!args[1] || args[1].startsWith("-") || !["--blocks", "--text-fields"].includes(args[2]))
			invalid();
		const seen = new Set<string>();
		for (let i = 3; i < args.length; i++) {
			const option = args[i];
			if (seen.has(option)) invalid();
			seen.add(option);
			if (option === "--json") continue;
			if (option === "--eligibility" && args[2] === "--blocks") continue;
			if (option !== "--lang" || !["en", "fr"].includes(args[++i])) invalid();
		}
		const { inspectBlocks, inspectTextFields } = await import("./operations/block-inspection");
		const inventory =
			args[2] === "--text-fields"
				? await inspectTextFields(resolve(args[1]))
				: await inspectBlocks(resolve(args[1]), seen.has("--eligibility"));
		return {
			exitCode: editExitCodes.ok,
			stdout: `${JSON.stringify(inventory)}\n`,
			stderr: "",
		};
	} catch (error) {
		return failure(error, language, true, messages[language].inspectUsage);
	}
}

export async function runInspectReportingCli(args: string[]): Promise<CliExecution> {
	const language = languageFromArgs(args);
	const text = messages[language];
	const json = args.includes("--json");
	try {
		const options = new Map<string, string>();
		for (let i = 3; i < args.length; i++) {
			const key = args[i];
			if (options.has(key)) invalid();
			if (key === "--json") {
				options.set(key, "");
				continue;
			}
			if (!["--at", "--line", "--page", "--block", "--find", "--option", "--lang"].includes(key))
				invalid();
			const value = args[++i];
			if (value === undefined || value.startsWith("--")) invalid();
			options.set(key, value);
		}
		if (
			!args[1] ||
			args[1].startsWith("-") ||
			["--at", "--line", "--page", "--find"].filter((key) => options.has(key)).length !== 1 ||
			options.has("--page") !== options.has("--block") ||
			![undefined, "en", "fr"].includes(options.get("--lang"))
		)
			invalid();
		const { DONT_KNOW } = await import("@praxity/shared-blocks/assessment-choice");
		const requested = options.get("--option");
		if (
			requested !== undefined &&
			requested !== DONT_KNOW &&
			!(/^[1-9]\d*$/u.test(requested) && Number.isSafeInteger(Number(requested)))
		)
			invalid();
		const option =
			requested === undefined ? undefined : requested === DONT_KNOW ? DONT_KNOW : Number(requested);
		const { readCourseInventory, selectPageBlocks, PageSelectionRefusal } = await import(
			"./operations/block-inspection"
		);
		const inventory = await readCourseInventory(resolve(args[1]));
		const selected = selectBlock(inventory, options, selectPageBlocks, PageSelectionRefusal);
		if (selected.slug === null)
			throw new EditRefusal("not-allowed", { key: "reportingUnpublished", params: {} });
		const lesson = inventory.lessons.get(selected.file);
		if (!lesson) throw new EditRefusal("orphaned");
		const [{ xapiChoiceExample }, { resolveDesignSettings }, { moduleDeckOptions }] =
			await Promise.all([
				import("@praxity/export-pipeline/xapi-choice-example"),
				import("../shared/settings-inheritance"),
				import("../shared/module-deck"),
			]);
		const example = xapiChoiceExample({
			pages: lesson.pages,
			blockId: selected.nodeId,
			locale: resolveDesignSettings(null, inventory.manifest, lesson.frontmatter).locale,
			moduleDeck: moduleDeckOptions(
				inventory.manifest.moduleDeck,
				lesson.blocks,
				lesson.frontmatter,
			),
			courseId: inventory.courseId,
			option,
			actor: { name: text.reportingActor, mbox: "mailto:learner@example.invalid" },
			statementId: "00000000-0000-4000-8000-000000000000",
			timestamp: "2026-01-01T09:00:00.000Z",
		});
		if (example.status === "unsupported")
			throw new EditRefusal("not-allowed", { key: "reportingUnsupported", params: {} });
		if (example.status === "missing-option")
			throw new EditRefusal("invalid-args", {
				key: option === DONT_KNOW ? "reportingDontKnow" : "reportingOption",
				params: { count: example.optionCount },
			});
		const block = {
			address: selected.address,
			nodeId: selected.nodeId,
			file: selected.file,
			pageNumber: selected.pageNumber,
			blockNumber: selected.blockNumber,
		};
		const base = {
			schema: "praxity-inspect-reporting/1",
			ok: true,
			simulation: true,
			format: "xapi",
			experimental: true,
			courseIdentity: inventory.storedCourseId === inventory.courseId ? "saved" : "provisional",
			interactionIdentity:
				selected.target.ref.kind === "node" && selected.target.ref.nodeId !== null
					? "saved"
					: "provisional",
			block,
		};
		if (example.status === "private") {
			const explanations = { simulation: text.reportingSimulation, device: text.reportingPrivate };
			return {
				exitCode: editExitCodes.ok,
				stdout: json
					? `${JSON.stringify({ ...base, reporting: "device-only", reason: "private-choice", answer: null, statement: null, explanations })}\n`
					: `${explanations.simulation}\n${explanations.device}\n`,
				stderr: "",
			};
		}
		const result = {
			correct: text.reportingCorrect,
			incorrect: text.reportingIncorrect,
			"dont-know":
				example.statement.result?.score === undefined
					? text.reportingDontKnowUngraded
					: text.reportingDontKnowResult,
			"no-correct-answer": text.reportingNoCorrectAnswer,
		}[example.result];
		const explanations = {
			...(base.courseIdentity === "provisional"
				? { identity: text.reportingTransient }
				: base.interactionIdentity === "provisional"
					? { identity: text.reportingTransientQuestion }
					: {}),
			simulation: text.reportingSimulation,
			answer: (option === undefined
				? text.reportingFirstOption
				: option === DONT_KNOW
					? text.reportingSelectedDontKnow
					: text.reportingSelected
			).replace(
				/\{(option|label|result)\}/gu,
				(_match, key: "option" | "label" | "result") =>
					({ option: String(example.option), label: example.label, result })[key],
			),
			device: text.reportingDevice,
			withActor: text.reportingWithActor,
			withoutActor: text.reportingWithoutActor,
		};
		const { identity, simulation, answer, device, withActor, withoutActor } = explanations;
		return {
			exitCode: editExitCodes.ok,
			stdout: json
				? `${JSON.stringify({
						...base,
						reporting: "xapi",
						answer: {
							source: option === undefined ? "first-option" : "selected",
							option: example.option,
							label: example.label,
							result: example.result,
						},
						statement: example.statement,
						explanations,
					})}\n`
				: `${[identity, simulation, answer, device, withActor, JSON.stringify(example.statement, null, 2), withoutActor].filter(Boolean).join("\n")}\n`,
			stderr: "",
		};
	} catch (error) {
		return failure(error, language, json, text.reportingUsage);
	}
}

export async function runEditCli(args: string[]): Promise<CliExecution> {
	const language = languageFromArgs(args);
	const json = args.includes("--json");
	try {
		if (args.includes("--batch")) throw new EditRefusal("not-allowed");
		const options = new Map<string, string>();
		const values: Record<string, unknown> = {};
		let dryRun = false;
		for (let i = 3; i < args.length; i++) {
			const key = args[i];
			if (key === "--json" || key === "--dry-run" || key === "--rendered") {
				if (options.has(key)) invalid();
				options.set(key, "");
				if (key === "--dry-run") dryRun = true;
				continue;
			}
			if (
				![
					"--at",
					"--line",
					"--page",
					"--block",
					"--find",
					"--arg",
					"--expect-revision",
					"--lang",
				].includes(key)
			)
				invalid();
			const value = args[++i];
			if (value === undefined || value.startsWith("--")) invalid();
			if (key === "--arg") {
				const separator = value.indexOf("=");
				const name = value.slice(0, separator);
				if (
					separator < 1 ||
					["__proto__", "prototype", "constructor"].includes(name) ||
					Object.hasOwn(values, name)
				)
					invalid();
				const raw = value.slice(separator + 1);
				let parsed: unknown = raw;
				try {
					parsed = JSON.parse(raw);
				} catch {}
				values[name] = parsed;
			} else {
				if (options.has(key)) invalid();
				options.set(key, value);
				if (key === "--lang") {
					if (value !== "en" && value !== "fr") invalid();
				}
			}
		}
		if (!args[1] || args[1].startsWith("-") || !args[2] || args[2].startsWith("-")) invalid();
		if (
			["--at", "--line", "--page", "--find"].filter((key) => options.has(key)).length !== 1 ||
			options.has("--page") !== options.has("--block")
		)
			throw new EditRefusal("invalid-args", { key: "oneSelector", params: {} });
		if (options.has("--rendered") && (args[2] !== "setText" || !options.has("--at"))) invalid();
		const expected = options.get("--expect-revision");
		if (expected !== undefined && !/^[a-f0-9]{64}$/u.test(expected)) invalid();
		const root = resolve(args[1]);
		const { readBlockInventory, selectPageBlocks, PageSelectionRefusal } = await import(
			"./operations/block-inspection"
		);
		const { OperationService } = await import("./operations/operation-service");
		const inventory = await readBlockInventory(root);
		const service = new OperationService(root);
		const fields =
			args[2] === "setText" &&
			options.has("--at") &&
			(options.has("--rendered") ||
				!inventory.blocks.some((block) => block.nodeId === options.get("--at")))
				? inventory.textFields.filter((field) => field.nodeId === options.get("--at"))
				: [];
		if (fields.length > 1) throw new EditRefusal("ambiguous");
		const field = fields[0];
		if (options.has("--rendered") && !field) throw new EditRefusal("orphaned");
		let result:
			| Awaited<ReturnType<OperationService["resolve"]>>
			| Awaited<ReturnType<OperationService["apply"]>>;
		const summary = messages[language].applied.replace("{operation}", args[2]);
		if (field) {
			if (!expected) throw new EditRefusal("invalid-args", { key: "renderedUsage", params: {} });
			if (Object.keys(values).some((key) => !["field", "text"].includes(key)))
				throw new EditRefusal("invalid-args", await argumentsMessage("setText"));
			const request = {
				transactionId: randomUUID(),
				operation: "setText",
				file: field.file,
				nodeId: field.nodeId,
				baseRevision: expected,
				expectedText: field.text,
				field: values.field,
				text: values.text,
			};
			result = dryRun
				? await service.canvasTextResolve(request)
				: await service.canvasTextApply(request);
		} else {
			const selected = selectBlock(inventory, options, selectPageBlocks, PageSelectionRefusal);
			const request = {
				transactionId: randomUUID(),
				operation: args[2],
				files: inventory.files,
				targets: [selected.target],
				args: values,
			};
			result = dryRun
				? await service.resolve(request, {
						expectedRevision: expected
							? { path: selected.file, baseRevision: expected }
							: undefined,
					})
				: await service.apply(request, {
						expectedRevision: expected
							? { path: selected.file, baseRevision: expected }
							: undefined,
					});
		}
		if (!result.ok)
			throw new EditRefusal(
				result.code,
				result.code === "invalid-args" ? await argumentsMessage(args[2]) : undefined,
				result.sourceError,
				result.reason,
			);
		const output = {
			schema: 1,
			ok: true,
			dryRun,
			operation: args[2],
			files: result.files,
			intent: result.intent,
			mapping: result.mapping,
			summary: result.summary,
			diagnostics: result.diagnostics,
			focus: result.focus,
		};
		return {
			exitCode: editExitCodes.ok,
			stdout: json
				? `${JSON.stringify(output)}\n`
				: `${dryRun ? messages[language].dryRun : summary}\n`,
			stderr:
				"writeResult" in result &&
				typeof result.writeResult === "object" &&
				result.writeResult !== null &&
				"cleanupError" in result.writeResult &&
				result.writeResult.cleanupError
					? `${messages[language].cleanup}\n`
					: "",
		};
	} catch (error) {
		return failure(error, language, json);
	}
}

async function argumentsMessage(operation: string): Promise<RefusalMessage | undefined> {
	const { operationRegistry, setTextFields } = await import("@praxity/operations");
	if (!Object.hasOwn(operationRegistry, operation))
		return { key: "unknownOperation", params: { operation } };
	if (["insertBlock", "insertPage", "pasteBlocks", "mergeBlocks"].includes(operation))
		return { key: "needsLessonFile", params: { operation } };
	if (operation === "setText")
		return { key: "setTextArguments", params: { fields: setTextFields.join(", ") } };
	const names = operationRegistry[operation].join(", ");
	return names ? { key: "operationArguments", params: { operation, arguments: names } } : undefined;
}

type BlockInspection = typeof import("./operations/block-inspection");

function selectBlock(
	inventory: Awaited<ReturnType<BlockInspection["readBlockInventory"]>>,
	options: ReadonlyMap<string, string>,
	selectPageBlocks: BlockInspection["selectPageBlocks"],
	PageSelectionRefusal: BlockInspection["PageSelectionRefusal"],
) {
	let candidates = inventory.blocks;
	if (options.has("--at"))
		candidates = candidates.filter(
			(b) => b.address === options.get("--at") || b.nodeId === options.get("--at"),
		);
	if (options.has("--find")) {
		const text = options.get("--find") ?? "";
		if (!text) invalid();
		candidates = candidates.filter((b) => b.kind !== "page" && b.source.includes(text));
	}
	if (options.has("--line")) {
		const match = /^(.+):(\d+)(?:-(\d+))?$/u.exec(options.get("--line") ?? "");
		if (!match) invalid();
		const start = Number(match[2]);
		const end = Number(match[3] ?? match[2]);
		if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start)
			invalid();
		candidates = candidates.filter(
			(b) => b.file === match[1] && b.startLine <= start && b.endLine >= end,
		);
		const depth = Math.max(...candidates.map((b) => b.path.length));
		candidates = candidates.filter((b) => b.path.length === depth);
	}
	if (options.has("--page")) {
		const page = options.get("--page") ?? "";
		const block = options.get("--block") ?? "";
		if (!/^[1-9]\d*$/u.test(block) || !Number.isSafeInteger(Number(block))) invalid();
		try {
			candidates = selectPageBlocks(inventory, page, Number(block));
		} catch (error) {
			if (error instanceof PageSelectionRefusal) throw new EditRefusal(error.code, error);
			throw error;
		}
	}
	if (!candidates.length) throw new EditRefusal("orphaned");
	if (candidates.length !== 1) throw new EditRefusal("ambiguous");
	return candidates[0];
}

function failure(
	error: unknown,
	language: Language,
	json: boolean,
	invalidMessage?: string,
): CliExecution {
	const code = error instanceof EditRefusal ? error.code : "failed";
	const pageSelection = error instanceof EditRefusal ? error.pageSelection : undefined;
	const reason = error instanceof EditRefusal ? error.reason : undefined;
	const message = pageSelection
		? messages[language][pageSelection.key].replace(/\{(\w+)\}/gu, (match, key) =>
				String(pageSelection.params[key] ?? match),
			)
		: code === "invalid-args" && invalidMessage
			? invalidMessage
			: ((reason && sourceErrorRepair(language, reason)) ?? editRefusalCatalogue[code][language]);
	const exitCode = editExitCodes[code];
	const candidates = pageSelection?.candidates;
	const sourceError = error instanceof EditRefusal ? error.sourceError : undefined;
	const details =
		code === "failed"
			? {
					reason:
						projectIdentityRecoveryAdvice(error, language) ??
						(error instanceof Error
							? (
									CourseSettingError.in(language, error) ??
									OldFormatError.in(language, error) ??
									error
								).message
							: String(error)),
				}
			: sourceError
				? {
						reason: [
							`${sourceError.file}:${sourceError.line}`,
							sourceErrorRepair(language, sourceError),
						]
							.filter(Boolean)
							.join(": "),
					}
				: undefined;
	return {
		exitCode,
		stdout: json
			? `${JSON.stringify({ schema: 1, ok: false, code, message, ...(candidates ? { candidates } : {}), ...(details ? { details } : {}) })}\n`
			: "",
		stderr: json ? "" : `${message}\n${details ? `${details.reason}\n` : ""}`,
	};
}
