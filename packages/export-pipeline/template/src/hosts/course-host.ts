import {
	type ChoiceDependencyEvidence,
	createChoiceDependencyView,
} from "@praxity/shared-blocks/choice-learner-state";
import type { AdmittedChoiceStateFacts } from "@praxity/shared-blocks/choice-state-facts";
import type { LearnerBlockResponseTruncated } from "@praxity/shared-blocks/learner-block-response";
import {
	type LearnerBlockStateRuntime,
	withLearnerStateAuthority,
} from "@praxity/shared-blocks/learner-block-state";
import { selfCheckEpochTicket } from "@praxity/shared-blocks/self-check-consumers";
import { isAbsoluteIri } from "../../../src/scorm/activity-id";
import { getSessionState, readSessionState } from "../../../src/scorm/api/session";
import type { XapiConfig } from "../../../src/scorm/api/xapi";
import { findScormApi, type WindowLike } from "../../../src/scorm/api-discovery";
import { CourseTracker } from "../../../src/scorm/tracking";
import {
	assessmentInteraction,
	assessmentReportingOptions,
	isNonemptyString,
	isString,
	type SCORMRuntime,
} from "../../../src/scorm/types";
import { readCourseHostConfig } from "./course-config";

export { readCourseHostConfig } from "./course-config";

import { isRecord, readJsonElement } from "./host-json";
import { createPrivateBlockStateRuntime } from "./private-block-state";

export type CourseHostFormat = "standalone" | "scorm12" | "scorm2004" | "xapi" | "runtime";

export interface CourseHostConfig extends Partial<AdmittedChoiceStateFacts> {
	version: 1;
	deck?: boolean;
	deckGateIds?: string[];
	deferVisits?: boolean;
	courseId: string;
	pageId: string;
	pageTitle: string;
	currentPage: number;
	totalPages: number;
	currentSlug: string;
	availableSlugs: string[];
	pageIdMap: Record<string, string>;
	completionMethod: "allPages" | "percentage" | "quiz";
	completionThreshold?: number;
	requiredAssessmentIds?: string[];
	passMark?: number;
	scoredAssessmentIds?: string[];
	requiredResultIds?: string[];
	countedRuleKeys?: string[];
	boundedVariableNames?: string[];
	pageRole: "content" | "glossary" | "resources";
	strings: Record<string, string>;
	blockStatePolicy?: Record<string, "device" | "lms">;
}

export interface CourseDeploymentConfig {
	format: CourseHostFormat;
	xapiConfig?: XapiConfig;
	courseActivityId?: string;
}

export interface CourseHostAdapter {
	format: CourseHostFormat;
	readDeploymentConfig?: (doc: Document) => CourseDeploymentConfig | null;
	createRuntime: (
		page: CourseHostConfig,
		deployment: CourseDeploymentConfig,
		win: Window,
	) => SCORMRuntime;
	isFallback?: (runtime: SCORMRuntime) => boolean;
	startRefused?: (runtime: SCORMRuntime, environment: CourseHostEnvironment) => boolean;
	canStartGlossary?: (environment: CourseHostEnvironment) => boolean;
	installLifecycle?: (
		runtime: SCORMRuntime,
		page: CourseHostConfig,
		environment: CourseHostEnvironment,
	) => boolean;
	prepareResume?: (
		environment: CourseHostEnvironment,
	) => (runtime: SCORMRuntime, page: CourseHostConfig) => "redirect" | null;
}

export interface ScormCourseHostAdapter extends CourseHostAdapter {
	readEntry: (win: Window) => string | null;
}

export interface CourseHostEnvironment {
	win: Window;
	doc: Document;
	location: Pick<Location, "href" | "search" | "replace">;
	history: Pick<History, "state" | "replaceState">;
}

type CourseHostWindow = {
	__praxityHostStarted?: CourseHostFormat;
	__praxityBlockState?: LearnerBlockStateRuntime;
	__praxityRuntime?: SCORMRuntime;
	__praxityTracker?: CourseTracker;
};

export interface ConfirmedCourseResume {
	pageId: string;
}

const saveRefused = { status: "not-saved", code: "commit-refused" } as const;
const refusedBlockState: LearnerBlockStateRuntime = {
	get: () => undefined,
	set: () => saveRefused,
	getSaveResult: () => saveRefused,
};

const reportSaveRefused = (view: Window) =>
	view.dispatchEvent(new (view as Window & typeof globalThis).Event("praxity:scorm-session-ended"));

declare global {
	interface Window {
		__praxityResume?: ConfirmedCourseResume;
	}
}

export function initializeCourseHost(
	adapter: CourseHostAdapter,
	environment = browserEnvironment(),
): boolean {
	if (!environment) return false;
	const deployment = (adapter.readDeploymentConfig ?? readBasicCourseDeploymentConfig)(
		environment.doc,
	);
	if (!deployment || deployment.format !== adapter.format) return false;
	const page = readCourseHostConfig(environment.doc);
	if (!page) return false;
	const blockStatePolicy = { ...page.blockStatePolicy };
	const localHost = adapter.format === "standalone" || adapter.format === "runtime";
	if (page.pageRole === "glossary" && !adapter.canStartGlossary?.(environment)) return false;

	const hostView = environment.win as Window & typeof globalThis;
	const hostWindow = hostView as CourseHostWindow;
	const facts = page as CourseHostConfig & AdmittedChoiceStateFacts;
	const bindChoiceEvidence = (provider: LearnerBlockStateRuntime, runtime: SCORMRuntime) => {
		provider.getChoiceDependencyView = () => {
			const rows = runtime.getInteractionEvidence
				? runtime.getInteractionEvidence()
				: runtime.getInteractions();
			return createChoiceDependencyView(
				rows === null
					? {
							...facts,
							choiceStateInvalidIds: [
								...facts.choiceStateInvalidIds,
								...Object.keys(facts.choiceStateQuestions),
								...Object.keys(facts.choiceStateGroups ?? {}),
							],
						}
					: facts,
				{ rows: rows ?? [], readState: (id) => provider.get(id) },
			);
		};
	};
	if (hostWindow.__praxityHostStarted) return false;
	hostWindow.__praxityHostStarted = adapter.format;

	let owner = hostView.__praxitySelfCheckDocument;
	let admitted = false,
		preparing = false,
		privacySettled = !hostView.__praxityPrivacyReady;
	let announcing: ReturnType<NonNullable<typeof owner>["lifetime"]>;
	let trackerLifetime: typeof announcing;
	const bindCommitPreparation = (
		runtime: SCORMRuntime,
		tracker: CourseTracker,
		current: () => boolean,
	) =>
		runtime.setCommitPreparation?.(() => {
			if (current() && hostWindow.__praxityRuntime === runtime) tracker.prepareCommit();
		});
	const createTracker = (runtime: SCORMRuntime, current: () => boolean) =>
		new CourseTracker(withLearnerStateAuthority(runtime, current), {
			totalPages: page.totalPages,
			completionMethod: page.completionMethod,
			completionThreshold: page.completionThreshold,
			requiredAssessmentIds: page.requiredAssessmentIds,
			passMark: page.passMark,
			scoredAssessmentIds: page.scoredAssessmentIds,
			...(localHost
				? {
						reportOutcome: false,
						getAssessmentState: (id: string) => hostWindow.__praxityBlockState?.get(id),
					}
				: {}),
			pageAliases: Object.fromEntries(
				Object.entries(page.pageIdMap).map(([id, slug]) => [slug, id]),
			),
			deferRetryableFailure:
				(adapter.format === "scorm12" || adapter.format === "scorm2004") &&
				!adapter.isFallback?.(runtime),
		});

	const saveOnArrival = (runtime: SCORMRuntime, canComplete = false) => {
		try {
			const completed = runtime.getCompletion() === "completed";
			const completesNow = canComplete && completed;
			const awaitsResult =
				completed && page.passMark !== undefined && runtime.getSuccess?.() === "unknown";
			const savesOnArrival = runtime.refusedSaveOnLeaving?.() === true && !awaitsResult;
			if (savesOnArrival && !completesNow && environment.doc.visibilityState === "hidden") {
				environment.doc.addEventListener(
					"visibilitychange",
					() => environment.win.setTimeout(() => saveOnArrival(runtime)),
					{ once: true },
				);
			} else if (completesNow || savesOnArrival) runtime.commit();
		} catch (error) {
			console.warn(error);
		}
	};

	const recordVisit = (tracker: CourseTracker | undefined, bookmark: string) => {
		const runtime = hostWindow.__praxityRuntime;
		const canComplete =
			page.passMark === undefined &&
			page.completionMethod !== "quiz" &&
			runtime?.getCompletion() === "incomplete";
		tracker?.trackPageVisit(page.pageId, bookmark);
		if (runtime) saveOnArrival(runtime, canComplete);
	};

	const announce = (lifetime = owner?.lifetime()) => {
		const authority = owner;
		if (authority && (!lifetime?.current() || announcing === lifetime)) return;
		announcing = lifetime;
		const provider = hostWindow.__praxityBlockState;
		const runtime = hostWindow.__praxityRuntime;
		if (provider && runtime && hostWindow.__praxityTracker && trackerLifetime !== lifetime) {
			bindChoiceEvidence(provider, runtime);
			const current = () =>
				(!authority || lifetime?.current() === true) && hostWindow.__praxityBlockState === provider;
			const tracker = createTracker(runtime, current);
			hostWindow.__praxityTracker = tracker;
			bindCommitPreparation(runtime, tracker, current);
			trackerLifetime = lifetime;
		}
		if (provider && page.deferVisits && page.pageRole === "content" && !page.deck) {
			const tracker = hostWindow.__praxityTracker;
			const bookmark =
				localHost || adapter.format === "xapi" || (runtime && adapter.isFallback?.(runtime))
					? page.pageId
					: `index.html?praxity-page=${encodeURIComponent(page.pageId)}`;
			provider.finalizeLearner = (pass) => {
				if ((!authority || lifetime?.current()) && pass.current()) recordVisit(tracker, bookmark);
			};
		}
		const publish = () => {
			if ((!authority || lifetime?.current()) && hostWindow.__praxityBlockState === provider) {
				if (lifetime) authority?.admit(lifetime);
				if (authority && !lifetime?.current()) return;
				hostView.dispatchEvent(new hostView.CustomEvent("praxity:runtime-ready", { detail: page }));
			}
		};
		if (privacySettled) publish();
		else
			void hostView.__praxityPrivacyReady?.then(() => {
				privacySettled = true;
				publish();
			});
	};
	const run = (runtime: SCORMRuntime, discovered = owner?.loadTicket() ?? (() => true)) => {
		if (!discovered()) return;
		preparing = true;
		let sessionOpen = true;
		try {
			const resume =
				owner?.lifetime()?.reason === "return" ? undefined : adapter.prepareResume?.(environment);
			runtime.setBlockStatePolicy?.(blockStatePolicy);
			sessionOpen = false;
			if (!runtime.initialize()) throw new Error();
			sessionOpen = true;
			if (!discovered()) {
				preparing = false;
				return;
			}
			hostWindow.__praxityRuntime = runtime;
			const requestedProvider = (
				hostView.__praxityPrivacyBootstrap ?? createPrivateBlockStateRuntime
			)(runtime, page, hostView, adapter.format);
			if (!discovered()) {
				preparing = false;
				return;
			}
			const admittedOwner = owner;
			const installationEpoch = admittedOwner ? admittedOwner.epoch() + 1 : undefined;
			hostWindow.__praxityBlockState = requestedProvider;
			const provider = hostWindow.__praxityBlockState;
			const admittedLifetime = admittedOwner?.lifetime();
			const owned = () =>
				(!admittedOwner ||
					(admittedOwner.epoch() === installationEpoch && admittedLifetime?.current() === true)) &&
				hostWindow.__praxityBlockState === provider;
			preparing = false;
			if (!provider || !owned()) return;
			bindChoiceEvidence(provider, runtime);
			const tracker = createTracker(runtime, owned);
			bindCommitPreparation(runtime, tracker, owned);
			const scormSession = adapter.installLifecycle?.(runtime, page, environment) === true;
			if (!scormSession) {
				hostView.addEventListener("beforeunload", () => hostWindow.__praxityRuntime?.commit());
			}
			if (!owned() || resume?.(runtime, page) === "redirect" || !owned()) return;

			if (!(scormSession && page.pageRole !== "content")) {
				trackerLifetime = admittedLifetime;
				if (!owned()) return;
				hostWindow.__praxityTracker = tracker;
				if (!scormSession)
					hostView.__praxityFinishCourse = (current = selfCheckEpochTicket(environment.doc)) => {
						const active = hostWindow.__praxityTracker ?? tracker;
						const runtime = hostWindow.__praxityRuntime;
						if (runtime) active.finish(false, withLearnerStateAuthority(runtime, current));
						return current();
					};
				if (page.pageRole === "content" && !page.deck) {
					const bookmark =
						localHost || adapter.format === "xapi" || adapter.isFallback?.(runtime) === true
							? page.pageId
							: `index.html?praxity-page=${encodeURIComponent(page.pageId)}`;
					if (!page.deferVisits) recordVisit(tracker, bookmark);
					else {
						saveOnArrival(runtime);
						provider.finalizeLearner = (pass) => {
							if (owned() && pass.current()) recordVisit(tracker, bookmark);
						};
					}
				}
			}
			admitted = true;
			preparing = false;
			if (owner) announce();
			else {
				let provider: LearnerBlockStateRuntime | null | undefined = hostWindow.__praxityBlockState;
				const publishReady = () =>
					provider &&
					hostWindow.__praxityBlockState === provider &&
					hostView.dispatchEvent(
						new hostView.CustomEvent("praxity:runtime-ready", { detail: page }),
					);
				hostView.addEventListener("pagehide", () => (provider = null));
				void (hostView.__praxityPrivacyReady?.then(publishReady) ?? publishReady());
			}
		} catch (error) {
			const root = environment.doc.documentElement;
			const refused = !sessionOpen && adapter.startRefused?.(runtime, environment) === true;
			if (refused && !owner) hostWindow.__praxityBlockState = refusedBlockState;
			if (!owner && root.dataset.praxityLearnerState === "pending")
				hostView.dispatchEvent(new hostView.CustomEvent("praxity:runtime-ready", { detail: page }));
			root.dataset.praxityLearnerState = "failed";
			hostView.dispatchEvent(
				new hostView.CustomEvent("praxity:host-failed", { detail: { sessionOpen } }),
			);
			if (refused) reportSaveRefused(hostView);
			throw error;
		} finally {
			preparing = false;
		}
	};

	let stopDiscovery = () => {};
	const ready = () => {
		const owned = owner?.loadTicket() ?? (() => true);
		if (!owned()) return;
		const runtime = adapter.createRuntime(page, deployment, hostView);
		if (!owned()) return;
		if (!adapter.isFallback?.(runtime) || !hostView.opener) {
			run(runtime, owned);
			return;
		}
		const root = environment.doc.documentElement;
		root.dataset.praxityLearnerState = "pending";
		hostView.addEventListener(
			"praxity:runtime-ready",
			() => delete root.dataset.praxityLearnerState,
			{ once: true },
		);
		let attempts = 0;
		const timer = hostView.setInterval(() => {
			if (!owned()) return;
			attempts++;
			const candidate = adapter.createRuntime(page, deployment, hostView);
			if (!owned()) return;
			if (!adapter.isFallback?.(candidate) || attempts >= 5) {
				hostView.clearInterval(timer);
				run(candidate, owned);
			}
		}, 200);
		stopDiscovery = () => hostView.clearInterval(timer);
	};
	const start = () => {
		const owned = owner?.loadTicket() ?? (() => true);
		const onDomReady = () => {
			if (owned()) ready();
		};
		if (environment.doc.readyState === "loading") {
			environment.doc.addEventListener("DOMContentLoaded", onDomReady, { once: true });
			stopDiscovery = () => environment.doc.removeEventListener("DOMContentLoaded", onDomReady);
		} else ready();
	};
	if (owner) {
		let observed = owner.lifetime();
		const rearm = () => {
			const next = hostView.__praxitySelfCheckDocument;
			const lifetime = next?.lifetime();
			if (next === owner && lifetime === observed) return;
			owner = next;
			observed = lifetime;
			stopDiscovery();
			if (!lifetime || preparing) return;
			if (lifetime.reason === "return") delete hostView.__praxityResume;
			if (admitted) announce(lifetime);
			else start();
		};
		environment.doc.addEventListener("praxity:self-check-owner", rearm);
		start();
	} else start();

	hostView.addEventListener(
		"praxity:assessment-response",
		(event) => {
			const current = selfCheckEpochTicket(environment.doc, event);
			const detail = (event as CustomEvent<Record<string, unknown>>).detail;
			if (!current() || (detail && blockStatePolicy[String(detail.blockId)] === "device"))
				event.stopImmediatePropagation();
		},
		true,
	);

	const reportAssessmentResponse = (event: Event) => {
		const owned = selfCheckEpochTicket(environment.doc, event);
		const tracker = hostWindow.__praxityTracker;
		const runtime = hostWindow.__praxityRuntime;
		if (!tracker || !owned()) return;
		const detail = (event as CustomEvent<Record<string, unknown>>).detail ?? {};
		const interaction = assessmentInteraction(detail, page.pageTitle);
		const { id: blockId, options } = interaction;
		if (blockStatePolicy[blockId] === "lms")
			options.onResponseTruncated = (responseLimit) =>
				owned() &&
				environment.doc.dispatchEvent(
					new hostView.CustomEvent("praxity:assessment-response-truncated", {
						detail: { blockId, responseLimit } satisfies LearnerBlockResponseTruncated,
					}),
				);
		try {
			tracker.trackInteraction(
				blockId,
				interaction.response,
				interaction.correct,
				interaction.score,
				options,
			);
		} catch (error) {
			const result = runtime?.getBlockSaveResult?.(blockId);
			if (result?.status === "not-saved") {
				if (detail.assessmentType === "choice" || result.code === "unreadable-state")
					event.preventDefault();
				return;
			}
			throw error;
		}
		if (owned() && hostWindow.__praxityRuntime === runtime) runtime?.commit(blockId);
	};

	const reportAssessmentGroup = (event: Event) => {
		const owned = selfCheckEpochTicket(environment.doc, event);
		const tracker = hostWindow.__praxityTracker;
		const runtime = hostWindow.__praxityRuntime;
		if (!tracker || !owned()) return;
		const detail = (event as CustomEvent<Record<string, unknown>>).detail ?? {};
		const score = detail.score as number;
		const hasScore = Number.isFinite(score);
		const passed = detail.passed === true;
		const groupId = String(detail.groupId ?? "");
		let submissionView: ChoiceDependencyEvidence | undefined;
		const view = hostWindow.__praxityBlockState?.getChoiceDependencyView?.();
		if (view?.groups && Object.hasOwn(view.groups, groupId)) {
			submissionView =
				view.verifyGroupSubmission?.(groupId, detail, {
					correct: typeof detail.correct === "boolean" ? detail.correct : undefined,
					memberIds: assessmentReportingOptions(detail, page.pageTitle).memberIds,
				}) ?? undefined;
			if (!submissionView) {
				runtime?.abortSubmission?.(groupId);
				event.preventDefault();
				return;
			}
		}
		if (hasScore && runtime) tracker.trackGroupObjective(groupId, score, passed, runtime);
		if (!owned()) return;
		try {
			tracker.trackInteraction(
				groupId,
				hasScore ? `${score}%` : "",
				typeof detail.correct === "boolean" ? detail.correct : hasScore ? passed : undefined,
				hasScore ? score : undefined,
				assessmentReportingOptions(detail, page.pageTitle),
			);
		} catch (error) {
			if (submissionView && runtime?.getBlockSaveResult?.(groupId)?.status === "not-saved") {
				event.preventDefault();
				return;
			}
			throw error;
		}
		if (owned() && hostWindow.__praxityRuntime === runtime) runtime?.commit(groupId);
	};
	environment.doc.addEventListener("praxity:assessment-response", reportAssessmentResponse);
	environment.doc.addEventListener("praxity:assessment-group-complete", reportAssessmentGroup);

	return true;
}

export function initializeScormCourseHost(
	adapter: ScormCourseHostAdapter,
	environment = browserEnvironment(),
): boolean {
	return initializeCourseHost(
		{
			...adapter,
			canStartGlossary: (environment) =>
				readSessionState(
					findScormApi(environment.win, adapter.format === "scorm12" ? "1.2" : "2004")?.api as
						| object
						| null,
					environment.win,
				),
			startRefused: (runtime, environment) =>
				!adapter.isFallback?.(runtime) &&
				!getSessionState(
					findScormApi(environment.win, adapter.format === "scorm12" ? "1.2" : "2004")?.api,
					environment.win,
				)?.closed,
			installLifecycle: (runtime, page, environment) => {
				if (adapter.isFallback?.(runtime)) return false;
				installScormLifecycle(runtime, page, adapter.format, environment);
				return true;
			},
			prepareResume: (environment) => prepareScormResume(adapter, environment),
		},
		environment,
	);
}

function installScormLifecycle(
	runtime: SCORMRuntime,
	page: CourseHostConfig,
	format: CourseHostFormat,
	environment: CourseHostEnvironment,
): void {
	const api = findScormApi(environment.win, format === "scorm12" ? "1.2" : "2004")?.api as
		| object
		| null;
	const session = getSessionState(api, environment.win);
	if (session?.commitRefused) reportSaveRefused(environment.win);
	const finishTracker = new CourseTracker(runtime, page);
	let finished = false;
	const commit = () => {
		if (!finished && !session?.closed) runtime.commit();
	};
	const view: WindowLike = environment.win;
	for (const type of ["beforeunload", "pagehide"]) {
		environment.win.addEventListener(
			type,
			() => {
				view.__praxityLeaving = true;
				environment.win.setTimeout(() => {
					view.__praxityLeaving = false;
				});
			},
			true,
		);
		environment.win.addEventListener(type, commit);
	}
	if (page.pageRole !== "content") return;
	environment.win.__praxityFinishCourse = () => {
		if (finished || session?.closed) return finished || session?.terminationSucceeded === true;
		try {
			finished = finishTracker.finish(true);
			return finished;
		} finally {
			if (finished || session?.closed) {
				const hostWindow = environment.win as CourseHostWindow;
				hostWindow.__praxityRuntime = undefined;
				hostWindow.__praxityTracker = undefined;
				if (!session?.commitRefused) hostWindow.__praxityBlockState = undefined;
			}
		}
	};
}

export function readBasicCourseDeploymentConfig(doc: Document): CourseDeploymentConfig | null {
	const value = readJsonElement(doc, "praxity-deployment-config");
	if (!value) return null;
	if (
		value.format === "standalone" ||
		value.format === "scorm12" ||
		value.format === "scorm2004" ||
		value.format === "runtime"
	) {
		return { format: value.format };
	}
	return null;
}

export function readCourseDeploymentConfig(doc: Document): CourseDeploymentConfig | null {
	const basic = readBasicCourseDeploymentConfig(doc);
	if (basic) return basic;
	const value = readJsonElement(doc, "praxity-deployment-config");
	if (!value) return null;
	if (value.format !== "xapi") return null;
	const courseActivityId = isAbsoluteIri(value.courseActivityId)
		? value.courseActivityId
		: undefined;
	if (value.xapiConfig === undefined)
		return { format: "xapi", ...(courseActivityId ? { courseActivityId } : {}) };
	const xapiConfig = readXapiConfig(value.xapiConfig);
	return xapiConfig
		? { format: "xapi", xapiConfig, ...(courseActivityId ? { courseActivityId } : {}) }
		: null;
}

export function composeScormResumeUrl(href: string, targetSlug: string): string {
	const url = new URL(href);
	url.pathname = url.pathname.replace(/[^/]*$/, `${encodeURIComponent(targetSlug)}.html`);
	url.searchParams.set("praxity-resume", "1");
	return url.href;
}

export function prepareScormResume(
	adapter: ScormCourseHostAdapter,
	environment: CourseHostEnvironment,
): (runtime: SCORMRuntime, page: CourseHostConfig) => "redirect" | null {
	const freshEntry = isFreshResumeEntry(environment.win.performance);
	const api = findScormApi(environment.win, adapter.format === "scorm12" ? "1.2" : "2004")?.api as
		| object
		| null;
	const continuingSession = readSessionState(api, environment.win);
	return (runtime, page) =>
		handleCourseResume(
			runtime,
			page,
			environment,
			continuingSession,
			() =>
				freshEntry &&
				!getSessionState(api, environment.win)?.commitRefused &&
				!adapter.isFallback?.(runtime) &&
				adapter.readEntry(environment.win) === "resume",
		);
}

export function prepareStandaloneResume(
	environment: CourseHostEnvironment,
): (runtime: SCORMRuntime, page: CourseHostConfig) => "redirect" | null {
	let freshEntry = isFreshResumeEntry(environment.win.performance);
	environment.win.addEventListener("pageshow", (event) => {
		if (!event.persisted) return;
		freshEntry = false;
		delete environment.win.__praxityResume;
	});
	return (runtime, page) => handleCourseResume(runtime, page, environment, false, () => freshEntry);
}

function isFreshResumeEntry(performance: Performance): boolean {
	const navigation = performance.getEntriesByType?.("navigation")?.[0] as
		| PerformanceNavigationTiming
		| undefined;
	return !["reload", "back_forward", 1, 2].includes(
		navigation?.type ?? performance.navigation?.type,
	);
}

function handleCourseResume(
	runtime: SCORMRuntime,
	page: CourseHostConfig,
	environment: CourseHostEnvironment,
	continuingSession: boolean,
	admit: () => boolean,
): "redirect" | null {
	if (page.pageRole !== "content" || !admit()) return null;
	const params = new URLSearchParams(environment.location.search);
	const arrival = params.get("praxity-resume");
	const redirected = arrival === "1";
	if (redirected || arrival === "0") {
		try {
			const cleanUrl = new URL(environment.location.href);
			cleanUrl.searchParams.delete("praxity-resume");
			environment.history.replaceState(environment.history.state, "", cleanUrl.href);
		} catch {}
	}
	if (arrival === "0") return null;
	if (!redirected && (continuingSession || page.currentPage !== 1)) return null;
	let bookmark: string | null = null;
	try {
		bookmark = runtime.getBookmark();
	} catch {}
	const savedSlug = resolveBookmarkSlug(bookmark, page.pageIdMap);
	if (!savedSlug || !page.availableSlugs.includes(savedSlug)) return null;
	const deckPageId = page.deck
		? Object.entries(page.pageIdMap).find(([, slug]) => slug === savedSlug)?.[0]
		: undefined;
	const fragment = environment.location.href.split("#")[1];
	if (page.deck && fragment) {
		if (!redirected) return null;
	} else if (redirected && savedSlug !== page.currentSlug) return null;
	if (savedSlug === page.currentSlug || redirected) {
		environment.win.__praxityResume = {
			pageId: deckPageId ?? page.pageId,
		};
		return null;
	}
	environment.location.replace(composeScormResumeUrl(environment.location.href, savedSlug));
	return "redirect";
}

function resolveBookmarkSlug(
	bookmark: string | null,
	pageIdMap: Record<string, string>,
): string | null {
	if (!bookmark) return null;
	let pageId = bookmark;
	try {
		pageId =
			new URL(bookmark, "https://praxity.invalid/").searchParams.get("praxity-page") || bookmark;
	} catch {}
	return Object.hasOwn(pageIdMap, pageId) ? pageIdMap[pageId] : bookmark;
}

function browserEnvironment(): CourseHostEnvironment | null {
	if (typeof window === "undefined" || typeof document === "undefined") return null;
	return { win: window, doc: document, location: window.location, history: window.history };
}

function readXapiConfig(value: unknown): XapiConfig | null {
	if (
		!isRecord(value) ||
		!isNonemptyString(value.endpoint) ||
		!isNonemptyString(value.auth) ||
		!(value.actorMode === "lms" || value.actorMode === "manual") ||
		!(value.activityBase === undefined || isString(value.activityBase))
	) {
		return null;
	}
	const actor = value.actor;
	if (
		actor !== undefined &&
		(!isRecord(actor) || !isNonemptyString(actor.name) || !isNonemptyString(actor.mbox))
	) {
		return null;
	}
	return {
		endpoint: value.endpoint,
		auth: value.auth,
		actorMode: value.actorMode,
		...(value.activityBase ? { activityBase: value.activityBase } : {}),
		...(actor ? { actor: { name: actor.name as string, mbox: actor.mbox as string } } : {}),
	};
}
