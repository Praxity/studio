import { filterPrivateSuspendData } from "@praxity/shared-blocks/block-state-policy";
import type { LearnerBlockSaveResult } from "@praxity/shared-blocks/learner-block-state";
import {
	LEARNER_STATE_MAX_BYTES,
	type LearnerStateValue,
} from "@praxity/shared-blocks/learner-state";
import { findWindowProperty } from "../api-discovery.ts";
import {
	isWordedAnswer,
	SCORM12_RESPONSE_LIMIT,
	truncateInteractionResponse,
} from "../interaction-response";
import { LocalStorageRuntime } from "../local-storage-runtime";
import { appendPrivateScorm12Interaction } from "../private-scorm12-policy";
import {
	preflightScorm12SuspendData,
	SCORM12_SUSPEND_DATA_LIMIT,
	type Scorm12CourseRecords,
	type Scorm12SuspendData,
	scorm12CompactSuspendDataCodec,
	scorm12CourseRoom,
} from "../scorm12-suspend-data";
import {
	assessmentEvidenceMetadata,
	assessmentRowsEvidence,
	type InteractionEvidence,
	type InteractionRecord,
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

export function readScorm12InteractionEvidence(
	input: string | Scorm12SuspendData,
): InteractionEvidence[] | null {
	const data = typeof input === "string" ? scorm12CompactSuspendDataCodec.parse(input) : input;
	return data ? assessmentRowsEvidence(data.interactions) : null;
}

interface SCORM12API {
	LMSInitialize(param: string): string;
	LMSFinish(param: string): string;
	LMSGetValue(element: string): string;
	LMSSetValue(element: string, value: string): string;
	LMSCommit(param: string): string;
	LMSGetLastError(): string;
	LMSGetErrorString(errorCode: string): string;
	LMSGetDiagnostic(errorCode: string): string;
}

export { SCORM12_SUSPEND_DATA_LIMIT, type Scorm12SuspendData };

export class Scorm12Runtime implements SCORMRuntime {
	readonly destinations = LMS_DESTINATIONS;
	setBlockStatePolicy(policy: Readonly<Record<string, "device" | "lms">>): void {
		this.blockStatePolicy = { ...policy };
	}
	getLearnerId(): string | null {
		this.ensureInitialized();
		return this.lmsGetValue("cmi.core.student_id").trim() || null;
	}

	getLearnerIdentity(): { learnerId: string; attemptId: string; newAttempt: boolean } | null {
		const learnerId = this.getLearnerId();
		return learnerId
			? {
					learnerId,
					...deviceAttemptId(this, this.session, this.lmsGetValue("cmi.core.entry")),
				}
			: null;
	}

	private api: SCORM12API | null = null;
	private initialized = false;
	private session: ScormSessionState | null = null;
	private blockStatePolicy: Readonly<Record<string, "device" | "lms">> = {};

	private submission?: { blockId: string; data: Scorm12SuspendData };
	private reportingSubmission = false;
	private readonly suspendData = new SuspendDataReader<Scorm12SuspendData>(
		(raw) => scorm12CompactSuspendDataCodec.parse(raw),
		() => ({ visitedPages: [], interactions: [] }),
		"1.2",
	);
	private readonly requireCourseRoom?: ReturnType<typeof scorm12CourseRoom>;
	private heldDrafts?: LocalStorageRuntime;
	private heldMemory = new Map<string, LearnerStateValue>();
	constructor(
		private readonly courseId?: string,
		courseRecords?: Scorm12CourseRecords,
	) {
		if (courseRecords) this.requireCourseRoom = scorm12CourseRoom(courseRecords);
	}
	getUnsavedBlockState(blockId: string) {
		return this.heldMemory.has(blockId)
			? this.heldMemory.get(blockId)
			: this.heldDrafts?.getBlockState(blockId);
	}
	setUnsavedBlockState(blockId: string, value: LearnerStateValue): boolean {
		this.heldMemory.set(blockId, value);
		return this.heldDrafts?.setBlockState(blockId, value) ?? false;
	}
	private blockSaveResults = new Map<string, LearnerBlockSaveResult>();

	stageSubmission(blockId: string, write: () => boolean): boolean {
		if (this.session?.commitRefused) return false;
		this.ensureInitialized();
		if (this.submission) throw new Error("A SCORM submission is already pending");
		const data = this.loadSuspendPayload();
		if (this.suspendData.unreadable) return false;
		this.submission = { blockId, data };
		try {
			this.blockSaveResults.set(blockId, { status: "pending" });
			if (write()) return true;
		} catch (error) {
			this.submission = undefined;
			this.blockSaveResults.set(blockId, { status: "not-saved", code: "runtime-write-failed" });
			throw error;
		}
		this.submission = undefined;
		this.blockSaveResults.set(blockId, { status: "not-saved", code: "runtime-write-failed" });
		return false;
	}

	abortSubmission(blockId: string): void {
		if (this.submission?.blockId !== blockId) return;
		this.submission = undefined;
		this.blockSaveResults.set(blockId, { status: "not-saved", code: "runtime-write-failed" });
	}

	getBlockSaveResult(blockId: string) {
		if (this.session?.commitRefused)
			return { status: "not-saved" as const, code: "commit-refused" as const };
		if (this.blockStatePolicy[blockId] === "device") return undefined;
		this.loadSuspendPayload();
		return this.suspendData.unreadable
			? { status: "not-saved" as const, code: "unreadable-state" as const }
			: this.blockSaveResults.get(blockId);
	}

	initialize(): boolean {
		if (this.session?.closed) return false;
		if (this.initialized) return true;

		this.api =
			(findWindowProperty(window, "API") as unknown as SCORM12API | null | undefined) ?? null;
		if (!this.api) return false;
		this.session ??=
			getSessionState(this.api) ?? writeSessionState(this.api, readSessionState(this.api));
		if (this.session?.commitRefused) return (this.initialized = true);
		if (!this.session || this.session.closed) return false;

		const startedAt = Date.now();
		if (!readSessionState(this.api) && this.api.LMSInitialize("") !== "true") {
			const code = String(this.api.LMSGetLastError());
			if (code !== "101") {
				this.throwIfError("LMSInitialize");
				return false;
			}
			this.lmsGetValue("cmi.core.lesson_status");
		}
		this.session = writeSessionState(this.api, true);
		if (!this.session) return false;
		this.session.startedAt ??= startedAt;

		this.loadSuspendPayload();
		const currentStatus = this.lmsGetValue("cmi.core.lesson_status");
		if (!currentStatus || currentStatus === "not attempted" || currentStatus === "browsed") {
			if (!this.lmsSetValue("cmi.core.lesson_status", "incomplete")) return false;
		}
		this.initialized = true;
		return true;
	}

	terminate(explicitFinish = false): boolean {
		if (this.session?.closed) return this.session.terminationSucceeded;
		this.ensureInitialized();
		this.loadSuspendPayload();
		const session = this.session;
		if (!session) return false;
		session.prepareCommit?.();
		if (!this.flushCompletion()) return false;
		if (
			explicitFinish &&
			!this.suspendData.unreadable &&
			!session.courseFailure &&
			!["failed", "passed"].includes(this.lmsGetValue("cmi.core.lesson_status")) &&
			!this.lmsSetValue("cmi.core.lesson_status", "completed")
		)
			return false;
		if (!this.commitToLms()) return false;
		session.closed = true;
		session.initialized = false;
		this.initialized = false;
		session.terminationSucceeded = this.api?.LMSFinish("") === "true";
		return session.terminationSucceeded;
	}

	trackPageVisit(pageId: string): void {
		this.ensureInitialized();
		const data = this.loadSuspendPayload();
		if (!data.visitedPages.includes(pageId)) {
			data.visitedPages.push(pageId);
		}
		this.saveSuspendPayload(data);
	}

	getVisitedPages(): string[] {
		this.ensureInitialized();
		return this.loadSuspendPayload().visitedPages;
	}

	trackInteraction(
		id: string,
		response: string,
		correct?: boolean,
		score?: number,
		options?: TrackInteractionOptions,
	): void {
		if (this.session?.commitRefused || this.blockStatePolicy[id] === "device") return;
		this.ensureInitialized();
		if (this.submission && this.submission.blockId !== id)
			throw new Error("Another SCORM submission is pending");
		const data = this.loadSuspendPayload();
		if (options?.assessmentType === "choice" && response.length > 255) {
			this.submission = undefined;
			this.blockSaveResults.set(id, { status: "not-saved", code: "runtime-write-failed" });
			throw new Error("Choice response exceeds the SCORM 1.2 CMIFeedback limit");
		}
		const storedResponse =
			options?.assessmentType === "choice"
				? response
				: truncateInteractionResponse(response, SCORM12_RESPONSE_LIMIT);
		const isRating = options?.assessmentType === "rating";
		if (isRating && this.suspendData.unreadable) return;
		if (!isRating)
			data.interactions = recordInteraction(data.interactions, {
				id,
				response: "",
				correct,
				score,
				...assessmentEvidenceMetadata(options),
				timestamp: Date.now(),
			});
		this.reportingSubmission = true;
		try {
			if (!isRating && !this.saveSuspendPayload(data, options?.assessmentType === "textResponse"))
				throw new Error("ESCORM12STORAGE");
			this.blockSaveResults.delete(id);
		} catch (error) {
			this.blockSaveResults.set(id, { status: "not-saved", code: "runtime-write-failed" });
			throw error;
		} finally {
			this.submission = undefined;
			this.reportingSubmission = false;
		}

		try {
			const count = this.api?.LMSGetValue("cmi.interactions._count") ?? "";
			const hasCount = /^\d+$/.test(count) && Number.isSafeInteger(Number(count));
			if (isRating && !hasCount) return;
			const privateAppend = Object.values(this.blockStatePolicy).includes("device");
			let idx: number | undefined;
			if (privateAppend) {
				idx = appendPrivateScorm12Interaction(
					this.session,
					(key) => this.lmsGetValue(key),
					(key, value) => this.lmsSetValue(key, value),
					id,
					data.interactions.length - 1,
				);
			} else {
				idx = hasCount ? Number(count) : data.interactions.length - 1;
			}
			if (
				idx !== undefined &&
				(privateAppend || this.lmsSetValue(`cmi.interactions.${idx}.id`, id))
			) {
				this.setReportValue(
					`cmi.interactions.${idx}.type`,
					options?.assessmentType === "choice" || isWordedAnswer(options?.assessmentType)
						? "performance"
						: options?.assessmentType === "textResponse" || options?.assessmentType === "fillBlank"
							? "fill-in"
							: isRating
								? "numeric"
								: "choice",
				);
				this.setReportValue(
					`cmi.interactions.${idx}.result`,
					options?.result ?? (correct === undefined ? "neutral" : correct ? "correct" : "wrong"),
				);
				if (score !== undefined) {
					this.setReportValue(`cmi.interactions.${idx}.weighting`, String(score));
				}
				this.setReportValue(`cmi.interactions.${idx}.student_response`, storedResponse);
			}
		} catch (error) {
			console.warn(error);
		}
		if (storedResponse.length < response.length)
			options?.onResponseTruncated?.(storedResponse.length);
	}

	private setReportValue(element: string, value: string): void {
		try {
			this.lmsSetValue(element, value);
		} catch (error) {
			console.warn(`${element}: ${error}`);
		}
	}

	getInteractions(): InteractionRecord[] {
		this.ensureInitialized();
		let interactions = this.loadSuspendPayload().interactions;
		interactions = interactions.filter((record) => this.blockStatePolicy[record.id] !== "device");
		return interactions.map((record) => ({ ...record, ...assessmentEvidenceMetadata(record) }));
	}

	getInteractionEvidence(): InteractionEvidence[] | null {
		return readScorm12InteractionEvidence(this.loadSuspendPayload());
	}

	setCourseFailure(failed: boolean): void {
		this.ensureInitialized();
		if (this.session) this.session.courseFailure = failed;
	}

	trackObjective(id: string, score: number, passed: boolean): void {
		this.loadSuspendPayload();
		if (this.suspendData.unreadable) return;
		if (this.session?.commitRefused || this.blockStatePolicy[id] === "device") return;
		this.ensureInitialized();
		try {
			const n = writeObjectiveId(
				id,
				(element) => this.lmsGetValue(element),
				(element, value) => this.api?.LMSSetValue(element, value) === "true",
			);
			if (n === undefined) return;
			this.optionalSetValue(`cmi.objectives.${n}.score.raw`, String(score));
			this.optionalSetValue(`cmi.objectives.${n}.status`, passed ? "passed" : "failed");
		} catch {}
	}

	setCompletion(status: "incomplete" | "completed" | "passed" | "failed"): void {
		this.ensureInitialized();
		this.loadSuspendPayload();
		if (!this.suspendData.unreadable && this.session) this.session.pendingCompletion = status;
	}

	refusedSaveOnLeaving(): boolean {
		return this.session?.leavingRefused === true;
	}

	hasUnsavedCompletion(): boolean {
		return this.session?.completionUnsaved === true;
	}

	getCompletion(): string {
		this.ensureInitialized();
		return this.session?.pendingCompletion ?? this.lmsGetValue("cmi.core.lesson_status");
	}

	setScore(raw: number, min: number, max: number): void {
		this.ensureInitialized();
		this.loadSuspendPayload();
		if (this.suspendData.unreadable) return;
		this.lmsSetValue("cmi.core.score.raw", String(raw));
		this.lmsSetValue("cmi.core.score.min", String(min));
		this.lmsSetValue("cmi.core.score.max", String(max));
	}

	getScore(): { raw: number; min: number; max: number } | null {
		this.ensureInitialized();
		const raw = this.lmsGetValue("cmi.core.score.raw");
		if (raw === "") return null;
		return {
			raw: Number(raw),
			min: Number(this.lmsGetValue("cmi.core.score.min")),
			max: Number(this.lmsGetValue("cmi.core.score.max")),
		};
	}

	setBookmark(pageId: string): void {
		this.ensureInitialized();
		this.lmsSetValue("cmi.core.lesson_location", pageId);
	}

	getBookmark(): string | null {
		this.ensureInitialized();
		const val = this.lmsGetValue("cmi.core.lesson_location");
		return val === "" ? null : val;
	}

	setSuspendData(data: string, savedDraftId?: string): boolean {
		this.ensureInitialized();
		const payload = this.loadSuspendPayload();
		payload.custom = data;
		const saved = this.saveSuspendPayload(payload, true);
		if (saved && savedDraftId && !this.submission) this.blockSaveResults.delete(savedDraftId);
		return saved;
	}

	getSuspendData(): string | null {
		this.ensureInitialized();
		const payload = this.loadSuspendPayload();
		return payload.custom ?? null;
	}

	setCommitPreparation(prepare: () => void): void {
		if (this.session) this.session.prepareCommit = prepare;
	}

	commit(answeredId?: string): boolean {
		if (this.session?.closed) return false;
		this.ensureInitialized();
		this.loadSuspendPayload();
		this.session?.prepareCommit?.();
		return this.commitToLms(answeredId);
	}

	private commitToLms(answeredId?: string): boolean {
		if (
			!this.session ||
			this.session.closed ||
			!this.flushCompletion() ||
			!this.prepareExit() ||
			!this.lmsSetValue("cmi.core.session_time", sessionTime(this.session, "1.2"))
		)
			return false;
		return commitScormSession(this.session, () => this.api?.LMSCommit(""), undefined, answeredId);
	}

	private flushCompletion(): boolean {
		if (this.suspendData.unreadable) return true;
		const pending = this.session?.pendingCompletion;
		if (pending === undefined || !this.session) return true;
		this.session.completionUnsaved = true;
		if (!this.lmsSetValue("cmi.core.lesson_status", pending)) return false;
		if (this.session.pendingCompletion === pending) delete this.session.pendingCompletion;
		return true;
	}

	private prepareExit(): boolean {
		const terminal = ["completed", "passed"].includes(this.lmsGetValue("cmi.core.lesson_status"));
		return this.lmsSetValue("cmi.core.exit", terminal ? "" : "suspend");
	}

	private canCallLms(): boolean {
		return !!this.api && sessionAllowsCalls(this.session);
	}

	private ensureInitialized(): void {
		if (!this.initialized || (!this.session?.commitRefused && !this.canCallLms())) {
			throw new Error("SCORM 1.2 runtime is not initialized. Call initialize() first.");
		}
	}

	private lmsGetValue(element: string): string {
		if (!this.canCallLms()) return "";
		const value = this.api?.LMSGetValue(element) ?? "";
		this.throwIfError(`LMSGetValue("${element}")`);
		return value;
	}

	private lmsSetValue(element: string, value: string): boolean {
		if (!this.canCallLms()) return false;
		const result = this.api?.LMSSetValue(element, value);
		if (result !== "true") {
			this.throwIfError(`LMSSetValue("${element}", "${value}")`);
		}
		return result === "true";
	}

	private optionalSetValue(element: string, value: string): void {
		if (this.canCallLms()) this.api?.LMSSetValue(element, value);
	}

	private throwIfError(context: string): void {
		const code = String(this.api?.LMSGetLastError() ?? "0");
		if (code !== "0") {
			const message = String(this.api?.LMSGetErrorString(code) ?? "Unknown error");
			const diagnostic = String(this.api?.LMSGetDiagnostic(code) ?? "");
			throw new Error(
				`SCORM 1.2 error in ${context}: [${code}] ${message}${diagnostic ? ` (${diagnostic})` : ""}`,
			);
		}
	}

	private readSuspendData(): string | undefined {
		if (!this.canCallLms()) return undefined;
		return this.suspendData.read(
			() => this.api?.LMSGetValue("cmi.suspend_data") ?? "",
			() => this.api?.LMSGetLastError() ?? "0",
			this.session,
		);
	}

	private loadSuspendPayload(): Scorm12SuspendData {
		if (this.submission) return JSON.parse(JSON.stringify(this.submission.data));
		return this.suspendData.load(
			() => this.readSuspendData(),
			this.session,
			(raw) => {
				if (this.courseId && raw.length <= LEARNER_STATE_MAX_BYTES) {
					try {
						const learnerId = this.lmsGetValue("cmi.core.student_id").trim();
						if (learnerId)
							this.heldDrafts = new LocalStorageRuntime(
								window.sessionStorage,
								JSON.stringify(["scorm12-unsaved", this.courseId, learnerId, raw]),
							);
					} catch {
						this.heldDrafts = undefined;
					}
				}
			},
		);
	}

	private saveSuspendPayload(data: Scorm12SuspendData, keepCourseRoom = false): boolean {
		if (this.suspendData.unreadable) return false;
		if (this.submission && !this.reportingSubmission) {
			this.submission.data = data;
			return true;
		}
		if (data.custom) data.custom = filterPrivateSuspendData(data.custom, this.blockStatePolicy);
		data = JSON.parse(filterPrivateSuspendData(JSON.stringify(data), this.blockStatePolicy));
		const serialized = preflightScorm12SuspendData(
			data,
			scorm12CompactSuspendDataCodec.serialize(data),
			scorm12CompactSuspendDataCodec.parse,
		);
		if (keepCourseRoom)
			this.requireCourseRoom?.(data, () =>
				this.suspendData.load(() => this.readSuspendData(), this.session),
			);
		return this.lmsSetValue("cmi.suspend_data", serialized);
	}
}
