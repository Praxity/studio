import { initializeLocalHost } from "./local-host";

export function initializeRuntimeHost(): boolean {
	return initializeLocalHost("runtime");
}

initializeRuntimeHost();
