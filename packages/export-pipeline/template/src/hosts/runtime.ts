import { isNonemptyString } from "../../../src/scorm/types";
import { readJsonElement } from "./host-json";
import { initializeLocalHost } from "./local-host";
import { followPageLearner } from "./page-learner";
import { sendRuntimeEvents } from "./runtime-answers";
import { followLessons, type RuntimeLessonPages } from "./runtime-lessons";

export function initializeRuntimeHost(): boolean {
	const served = document.querySelector<HTMLMetaElement>('meta[name="praxity-learner"]');
	const learner = served?.content;
	const isCurrent = learner ? followPageLearner(window, learner) : undefined;
	if (!initializeLocalHost("runtime", learner)) return false;
	const deployment = readJsonElement(document, "praxity-deployment-config");
	const version = deployment?.version;
	const pageId = readJsonElement(document, "praxity-host-config")?.pageId;
	if (learner && isCurrent && isNonemptyString(version)) {
		const report = sendRuntimeEvents(window, {
			version,
			learner,
			isCurrent,
			signedInUntil: Date.now() + Number(served.dataset.signedInFor),
		});
		if (isNonemptyString(pageId) && Array.isArray(deployment?.lessons))
			followLessons(window, learner, pageId, deployment.lessons as RuntimeLessonPages[], report);
	}
	return true;
}

initializeRuntimeHost();
