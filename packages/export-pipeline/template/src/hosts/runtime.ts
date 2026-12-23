import { isNonemptyString } from "../../../src/scorm/types";
import { readJsonElement } from "./host-json";
import { initializeLocalHost } from "./local-host";
import { sendRuntimeAnswers } from "./runtime-answers";

export function initializeRuntimeHost(): boolean {
	const served = document.querySelector<HTMLMetaElement>('meta[name="praxity-learner"]');
	const learner = served?.content;
	if (!initializeLocalHost("runtime", learner)) return false;
	const version = readJsonElement(document, "praxity-deployment-config")?.version;
	if (learner && isNonemptyString(version))
		sendRuntimeAnswers(window, {
			version,
			learner,
			signedInUntil: Date.now() + Number(served.dataset.signedInFor),
		});
	return true;
}

initializeRuntimeHost();
