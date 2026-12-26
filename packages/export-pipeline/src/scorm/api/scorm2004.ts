import { filterPrivateSuspendData } from "@praxity/shared-blocks/block-state-policy";
import type { LearnerBlockSaveResult } from "@praxity/shared-blocks/learner-block-state";
import { findWindowProperty, type WindowLike } from "../api-discovery.ts";
import {
	isWordedAnswer,
	SCORM2004_RESPONSE_LIMIT,
	truncateInteractionResponse,
} from "../interaction-response";
import {
	assessmentEvidenceMetadata,
	assessmentRowsEvidence,
	type InteractionEvidence,
	type InteractionRecord,
	interactionDescription,
	LMS_DESTINATIONS,
	recordInteraction,
	type SCORMRuntime,
	type TrackInteractionOptions,
} from "../types.ts";
import { deviceAttemptId } from "./device-attempt";
import { writeObjectiveId } from "./objective-slots";
import {
	commitScormSession,
	getSessionState,
	readSessionState,
	type ScormSessionState,
	sessionAllowsCalls,
	writeSessionState,
} from "./session.ts";
import { sessionTime } from "./session-time.ts";
import { SuspendDataReader } from "./suspend-data-reader";

export function readScorm2004InteractionEvidence(raw: string): InteractionEvidence[] | null {
	try {
		const value = JSON.parse(raw) as { interactions?: unknown } | null;
		if (!Array.isArray(value?.interactions)) return null;
		return assessmentRowsEvidence(value.interactions);
	} catch {
		return null;
	}
}

const CHOICE_SELECTION_LIMIT = 36;
const LINE_BREAK = /\r\n|[\n\r\u2028\u2029]/gu;

function scormInteractionType(
	{ assessmentType, answerInWords }: TrackInteractionOptions,
	response: string,
): string {
	if (assessmentType === "assessmentGroup" || answerInWords || isWordedAnswer(assessmentType))
		return "other";
	if (assessmentType === "textResponse" || assessmentType === "fillBlank") return "long-fill-in";
	if (assessmentType === "rating") return "likert";
	return response.split("[,]").length > CHOICE_SELECTION_LIMIT ? "other" : "choice";
}

function learnerResponse(type: string, response: string): string {
	if (type === "choice") return response.replaceAll("-", "_");
	return truncateInteractionResponse(response, SCORM2004_RESPONSE_LIMIT).replace(LINE_BREAK, " ");
}

export interface SCORM2004API {
	Initialize(param: string): string;
	Terminate(param: string): string;
	GetValue(element: string): string;
	SetValue(element: string, value: string): string;
	Commit(param: string): string;
	GetLastError(): string;
	GetErrorString(errorCode: string): string;
	GetDiagnostic(errorCode: string): string;
}

export type { WindowLike } from "../api-discovery.ts";

export class Scorm2004Runtime implements SCORMRuntime {
	readonly destinations = LMS_DESTINATIONS;
	setBlockStatePolicy(policy: Readonly<Record<string, "device" | "lms">>): void {
		this.blockStatePolicy = { ...policy };
	}
	getLearnerId(): string | null {
		return this.getValue("cmi.learner_id").trim() || null;
	}

	getLearnerIdentity(): { learnerId: string; attemptId: string; newAttempt: boolean } | null {
		const learnerId = this.getLearnerId();
		return learnerId
			? {
					learnerId,
					...deviceAttemptId(this, this.session, this.getValue("cmi.entry")),
				}
			: null;
	}

	private api: SCORM2004API | null = null;
	private initialized = false;
	private session: ScormSessionState | null = null;
	private interactionCount = 0;
	private readonly suspendData = new SuspendDataReader<Record<string, unknown>>(
		(raw) => {
			try {
				return JSON.parse(raw) as Record<string, unknown>;
			} catch {
				return null;
			}
		},
		() => ({}),
		"2004",
	);
	private win: WindowLike;
	private blockStatePolicy: Readonly<Record<string, "device" | "lms">> = {};

	constructor(
		win?: WindowLike,
		private readonly graded = true,
	) {
		this.win =
			win ??
			(typeof window !== "undefined"
				? (window as unknown as WindowLike)
				: ({ parent: null as unknown as WindowLike } as WindowLike));
	}

	findAPI(): boolean {
		this.api = (findWindowProperty(this.win, "API_1484_11") as SCORM2004API | null) ?? null;
		return this.api !== null;
	}

	initialize(): boolean {
		if (this.session?.closed) return false;
		if (this.initialized) return true;
		if (!this.api && !this.findAPI()) {
			return false;
		}
		this.session ??=
			getSessionState(this.api, this.win) ??
			writeSessionState(this.api, readSessionState(this.api, this.win), this.win);
		if (this.session?.commitRefused) return (this.initialized = true);
		if (!this.session || this.session.closed) return false;
		const startedAt = Date.now();
		if (!readSessionState(this.api, this.win)) {
			const result = this.api?.Initialize("");
			if (result !== "true") {
				const code = String(this.api?.GetLastError() ?? "0");
				if (code !== "103") return false;
			}
		}
		this.session = writeSessionState(this.api, true, this.win);
		if (!this.session) return false;
		this.session.startedAt ??= startedAt;
		this.loadSuspendDataObject();
		this.decideViewOnly();
		const completion = this.getLmsValue("cmi.completion_status") || "unknown";
		if (["unknown", "not attempted"].includes(completion)) {
			if (!this.setLmsValue("cmi.completion_status", "incomplete")) return false;
		}
		this.interactionCount =
			Number.parseInt(this.getLmsValue("cmi.interactions._count") || "0", 10) || 0;
		this.initialized = true;
		return true;
	}

	getViewOnlyMemory(): Map<string, string> | undefined {
		return this.session?.viewOnlyMemory ?? undefined;
	}

	private decideViewOnly(): void {
		if (!this.session || this.session.viewOnlyMemory !== undefined) return;
		const mode = this.getLmsValue("cmi.mode");
		const completed = this.getLmsValue("cmi.completion_status") === "completed";
		const unfinished =
			this.graded && completed && this.getLmsValue("cmi.success_status") !== "passed";
		const viewOnly =
			mode === "browse" ||
			(!unfinished &&
				(completed || mode === "review" || this.getLmsValue("cmi.credit") === "no-credit"));
		if (!viewOnly) {
			this.session.viewOnlyMemory = null;
			return;
		}
		if (this.graded && mode !== "browse" && this.setLmsValue("cmi.exit", "suspend"))
			this.api?.Commit("");
		const suspended = this.readSuspendData() ?? "";
		this.suspendData.unreadable = false;
		this.session.viewOnlyMemory = new Map([["cmi.suspend_data", suspended]]);
	}

	terminate(explicitFinish = false): boolean {
		if (this.session?.closed) return this.session.terminationSucceeded;
		if (!this.initialized || !this.api || !this.session) return false;
		this.loadSuspendDataObject();
		const session = this.session;
		session.prepareCommit?.();
		if (!this.flushCompletion()) return false;
		if (
			explicitFinish &&
			!this.suspendData.unreadable &&
			!session.courseFailure &&
			!this.setLmsValue("cmi.completion_status", "completed")
		)
			return false;
		if (!this.commitToLms()) return false;
		session.closed = true;
		session.initialized = false;
		this.initialized = false;
		session.terminationSucceeded = this.api?.Terminate("") === "true";
		return session.terminationSucceeded;
	}

	getValue(element: string): string {
		return this.initialized && this.canCallLms() ? this.getLmsValue(element) : "";
	}

	setValue(element: string, value: string): boolean {
		if (element === "cmi.suspend_data")
			value = filterPrivateSuspendData(value, this.blockStatePolicy);
		return this.initialized && this.canCallLms() && this.setLmsValue(element, value);
	}

	getBlockSaveResult(blockId: string): LearnerBlockSaveResult | undefined {
		if (this.session?.commitRefused) return { status: "not-saved", code: "commit-refused" };
		if (this.getViewOnlyMemory()) return { status: "saved", destination: "memory" };
		if (this.blockStatePolicy[blockId] === "device") return undefined;
		this.loadSuspendDataObject();
		return this.suspendData.unreadable
			? { status: "not-saved", code: "unreadable-state" }
			: undefined;
	}

	setCommitPreparation(prepare: () => void): void {
		if (this.session) this.session.prepareCommit = prepare;
	}

	commit(answeredId?: string): boolean {
		if (!this.initialized || !this.canCallLms()) return false;
		this.loadSuspendDataObject();
		this.session?.prepareCommit?.();
		return this.commitToLms(answeredId);
	}

	private commitToLms(answeredId?: string): boolean {
		if (
			!this.session ||
			this.session.closed ||
			!this.flushCompletion() ||
			!this.prepareExit() ||
			!this.setLmsValue("cmi.session_time", sessionTime(this.session, "2004"))
		)
			return false;
		if (this.getViewOnlyMemory()) return true;
		return commitScormSession(this.session, () => this.api?.Commit(""), this.win, answeredId);
	}

	private flushCompletion(): boolean {
		if (this.suspendData.unreadable) return true;
		const pending = this.session?.pendingCompletion;
		if (pending === undefined || !this.session) return true;
		this.session.completionUnsaved = true;
		if (!this.setLmsValue("cmi.completion_status", pending)) return false;
		if (this.session.pendingCompletion === pending) delete this.session.pendingCompletion;
		return true;
	}

	private prepareExit(): boolean {
		const finished =
			!this.graded &&
			this.getLmsValue("cmi.completion_status") === "completed" &&
			(!this.session?.successTracked || this.getLmsValue("cmi.success_status") === "passed");
		return this.setLmsValue("cmi.exit", finished ? "normal" : "suspend");
	}

	private canCallLms(): boolean {
		return !!this.api && sessionAllowsCalls(this.session);
	}

	private getLmsValue(element: string): string {
		if (element === "cmi.suspend_data") return this.readSuspendData() ?? "";
		const held = this.getViewOnlyMemory()?.get(element);
		if (held !== undefined) return held;
		const value = this.api?.GetValue(element) ?? "";
		this.checkError(element);
		return value;
	}

	private setLmsValue(element: string, value: string): boolean {
		if (element === "cmi.suspend_data") {
			this.loadSuspendDataObject();
			if (this.suspendData.unreadable) return false;
		}
		const memory = this.getViewOnlyMemory();
		if (memory) {
			memory.set(element, value);
			return true;
		}
		const result = this.api?.SetValue(element, value);
		this.checkError(element);
		return result === "true";
	}

	getLastError(): string {
		if (!this.canCallLms()) {
			return "0";
		}
		return this.api?.GetLastError() ?? "0";
	}

	private checkError(element: string): void {
		const code = this.api?.GetLastError() ?? "0";
		if (code !== "0") {
			const message = this.api?.GetErrorString(code);
			const diagnostic = this.api?.GetDiagnostic(code);
			console.warn(
				`[SCORM 2004] ${element} Error ${code}: ${message}${diagnostic ? ` (${diagnostic})` : ""}`,
			);
		}
	}

	trackPageVisit(pageId: string): void {
		const data = this.loadSuspendDataObject();
		const pages: string[] = (data.visitedPages as string[]) ?? [];
		if (!pages.includes(pageId)) {
			pages.push(pageId);
			data.visitedPages = pages;
			this.saveSuspendDataObject(data);
		}
	}

	getVisitedPages(): string[] {
		const data = this.loadSuspendDataObject();
		return (data.visitedPages as string[]) ?? [];
	}

	trackInteraction(
		id: string,
		response: string,
		correct?: boolean,
		score?: number,
		options?: TrackInteractionOptions,
	): void {
		if (this.blockStatePolicy[id] === "device") return;
		this.loadSuspendDataObject();
		if (this.suspendData.unreadable) throw new Error("ESCORM2004STORAGE");
		const n = this.interactionCount;
		const storedResponse =
			options?.assessmentType === "choice"
				? response
				: truncateInteractionResponse(response, SCORM2004_RESPONSE_LIMIT);

		const accepted = this.setValue(`cmi.interactions.${n}.id`, id);
		if (accepted) this.interactionCount++;

		const data = this.loadSuspendDataObject();
		data.interactions = recordInteraction((data.interactions as InteractionRecord[]) ?? [], {
			id,
			response: storedResponse,
			correct,
			score,
			...assessmentEvidenceMetadata(options),
			timestamp: Date.now(),
		});
		this.saveSuspendDataObject(data);

		if (accepted) {
			const type = scormInteractionType(options ?? {}, storedResponse);
			this.report(`cmi.interactions.${n}.type`, type);
			const answer = learnerResponse(type, storedResponse);
			if (answer || type === "long-fill-in")
				this.report(`cmi.interactions.${n}.learner_response`, answer);
			this.report(
				`cmi.interactions.${n}.result`,
				options?.result ?? (correct === undefined ? "neutral" : correct ? "correct" : "incorrect"),
			);
			this.report(
				`cmi.interactions.${n}.description`,
				interactionDescription(
					options?.description ?? `Interaction ${id}`,
					options?.language ?? "",
				),
			);

			if (score !== undefined) {
				this.report(`cmi.interactions.${n}.weighting`, String(score));
			}

			this.report(`cmi.interactions.${n}.timestamp`, new Date().toISOString().replace(/\dZ$/, "Z"));
		}
		if (storedResponse.length < response.length && !this.getViewOnlyMemory())
			options?.onResponseTruncated?.(storedResponse.length);
	}

	private report(element: string, value: string): void {
		try {
			this.setValue(element, value);
		} catch (error) {
			console.warn(element, error);
		}
	}

	getInteractions(): InteractionRecord[] {
		const data = this.loadSuspendDataObject();
		const interactions = (data.interactions as InteractionRecord[]) ?? [];
		const reportable = interactions.filter(
			(record) => this.blockStatePolicy[record.id] !== "device",
		);
		return reportable.map((record) => ({ ...record, ...assessmentEvidenceMetadata(record) }));
	}

	getInteractionEvidence(): InteractionEvidence[] | null {
		return assessmentRowsEvidence((this.loadSuspendDataObject().interactions as unknown[]) ?? []);
	}

	setCourseFailure(failed: boolean): void {
		if (this.initialized && this.canCallLms() && this.session) this.session.courseFailure = failed;
	}

	trackObjective(id: string, score: number, passed: boolean): void {
		this.loadSuspendDataObject();
		if (this.suspendData.unreadable) return;
		if (this.blockStatePolicy[id] === "device") return;
		try {
			const n = writeObjectiveId(
				id,
				(element) => {
					const value = this.getValue(element);
					return this.getLastError() === "0" ? value : null;
				},
				(element, value) => this.setValue(element, value),
			);
			if (n === undefined) return;
			this.setValue(`cmi.objectives.${n}.score.raw`, String(score));
			this.setValue(`cmi.objectives.${n}.success_status`, passed ? "passed" : "failed");
		} catch {}
	}

	setCompletion(status: "incomplete" | "completed" | "passed" | "failed"): void {
		this.loadSuspendDataObject();
		if (this.suspendData.unreadable) return;
		if (!this.initialized || !this.canCallLms() || !this.session) return;
		if (status === "incomplete" || status === "completed") {
			this.session.pendingCompletion = status;
		} else if (status === "passed" || status === "failed") {
			this.setSuccess(status);
			this.session.pendingCompletion = "completed";
		}
	}

	refusedSaveOnLeaving(): boolean {
		return this.session?.leavingRefused === true;
	}

	hasUnsavedCompletion(): boolean {
		return this.session?.completionUnsaved === true;
	}

	getCompletion(): string {
		if (!this.initialized || !this.canCallLms() || this.getViewOnlyMemory()) return "unknown";
		return this.session?.pendingCompletion ?? (this.getValue("cmi.completion_status") || "unknown");
	}

	setSuccess(status: "passed" | "failed" | "unknown"): void {
		this.loadSuspendDataObject();
		if (this.suspendData.unreadable) return;
		if (!this.initialized || !this.canCallLms()) return;
		if (this.session) this.session.successTracked = true;
		if (
			status === "unknown" &&
			this.getSuccess() === "passed" &&
			!this.getInteractions().some(({ score }) => Number.isFinite(score))
		)
			return;
		this.setValue("cmi.success_status", status);
	}

	getSuccess(): string {
		return this.getValue("cmi.success_status") || "unknown";
	}

	setScore(raw: number, min: number, max: number): void {
		this.loadSuspendDataObject();
		if (this.suspendData.unreadable) return;
		this.setValue("cmi.score.raw", String(raw));
		this.setValue("cmi.score.min", String(min));
		this.setValue("cmi.score.max", String(max));

		const range = max - min;
		if (range > 0) {
			const scaled = Math.max(-1, Math.min(1, (raw - min) / range));
			this.setValue("cmi.score.scaled", String(scaled));
		}
	}

	getScore(): { raw: number; min: number; max: number } | null {
		const raw = this.getValue("cmi.score.raw");
		const min = this.getValue("cmi.score.min");
		const max = this.getValue("cmi.score.max");
		if (!raw) {
			return null;
		}
		return {
			raw: Number.parseFloat(raw),
			min: Number.parseFloat(min) || 0,
			max: Number.parseFloat(max) || 100,
		};
	}

	setBookmark(pageId: string): void {
		this.setValue("cmi.location", pageId);
	}

	getBookmark(): string | null {
		const value = this.getValue("cmi.location");
		return value || null;
	}

	setSuspendData(data: string): boolean {
		return this.setValue("cmi.suspend_data", data);
	}

	getSuspendData(): string | null {
		this.loadSuspendDataObject();
		const value = this.readSuspendData();
		return value || null;
	}

	private readSuspendData(): string | undefined {
		if (!this.canCallLms()) return undefined;
		const held = this.getViewOnlyMemory()?.get("cmi.suspend_data");
		if (held !== undefined) return held;
		return this.suspendData.read(
			() => this.api?.GetValue("cmi.suspend_data") ?? "",
			() => this.api?.GetLastError() ?? "0",
			this.session,
		);
	}

	private loadSuspendDataObject(): Record<string, unknown> {
		return this.suspendData.load(() => this.readSuspendData(), this.session);
	}

	private saveSuspendDataObject(obj: Record<string, unknown>): void {
		this.setValue("cmi.suspend_data", JSON.stringify(obj));
	}
}
