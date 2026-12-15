import { expect } from "@playwright/test";
import { pageProgressStorageKey } from "../../src/scorm/local-storage-runtime";

export const pageProgressKeyPrefix = pageProgressStorageKey("");

export function isPageProgressKey(key: unknown): boolean {
	return typeof key === "string" && key.startsWith(pageProgressKeyPrefix);
}

export function expectPageProgressValue(value: unknown) {
	expect(typeof value).toBe("string");
	for (const record of Object.values(JSON.parse(String(value)) as Record<string, unknown>))
		expect(Object.keys(record as object).sort()).toEqual(["done", "end", "seconds"]);
}
