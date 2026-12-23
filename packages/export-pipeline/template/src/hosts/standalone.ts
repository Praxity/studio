import { initializeLocalHost } from "./local-host";

export function initializeStandaloneHost(): boolean {
	return initializeLocalHost("standalone");
}

initializeStandaloneHost();
