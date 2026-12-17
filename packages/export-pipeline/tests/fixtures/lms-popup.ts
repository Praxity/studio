import type { Page } from "@playwright/test";

export async function openFromLms(lms: Page, courseUrl: string): Promise<Page> {
	const [course] = await Promise.all([
		lms.waitForEvent("popup"),
		lms.evaluate((url) => {
			window.open(url);
		}, courseUrl),
	]);
	return course;
}
