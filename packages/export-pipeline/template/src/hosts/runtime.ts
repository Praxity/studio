import { isNonemptyString } from "../../../src/scorm/types";
import { readJsonElement } from "./host-json";
import { initializeLocalHost } from "./local-host";
import { sendRuntimeAnswers } from "./runtime-answers";

export function initializeRuntimeHost(): boolean {
	if (!initializeLocalHost("runtime")) return false;
	const version = readJsonElement(document, "praxity-deployment-config")?.version;
	if (isNonemptyString(version)) sendRuntimeAnswers(window, version);
	return true;
}

initializeRuntimeHost();
