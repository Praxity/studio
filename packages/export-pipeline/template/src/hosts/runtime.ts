import { isNonemptyString } from "../../../src/scorm/types";
import { readJsonElement } from "./host-json";
import { initializeLocalHost } from "./local-host";
import { followPageLearner } from "./page-learner";
import { sendRuntimeAnswers } from "./runtime-answers";

export function initializeRuntimeHost(): boolean {
	const served = document.querySelector<HTMLMetaElement>('meta[name="praxity-learner"]');
	const learner = served?.content;
	const isCurrent = learner ? followPageLearner(window, learner) : undefined;
	if (!initializeLocalHost("runtime", learner)) return false;
	const version = readJsonElement(document, "praxity-deployment-config")?.version;
	if (learner && isCurrent && isNonemptyString(version))
		sendRuntimeAnswers(window, {
			version,
			learner,
			isCurrent,
			signedInUntil: Date.now() + Number(served.dataset.signedInFor),
		});
	return true;
}

initializeRuntimeHost();
