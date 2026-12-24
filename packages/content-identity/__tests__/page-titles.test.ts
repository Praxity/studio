import { describe, expect, it } from "vitest";
import type { IdentityResolution } from "../src/index";
import { lost, nodes, session } from "./identity-session";

const choice = (question: string, right: string) =>
	`::: choice ${question}\n(x) ${right}\n( ) None of these\n:::\n`;
const ladders = "Set the ladder on level ground.\n";
const boxes = choice("How do you hold a heavy box?", "Close to the body");
const exits = choice("When may you go back inside?", "Once a warden says so");
const week = (n: number) =>
	`# Week ${n}: ladders\n\n${ladders}\n# Quick recall from week ${n - 1}\n\n${boxes}\n# Check for week ${n}\n\n${exits}`;
const pagesOf = (state: IdentityResolution) =>
	state.sourceMappings
		.filter(({ id }) => nodes(state)[id].kind === "page")
		.map(({ id }) => {
			const title = state.sourceMappings.find(
				(mapping) =>
					nodes(state)[mapping.id].type === "reader-role:title" &&
					nodes(state)[mapping.id].parent === id,
			);
			return [id, title?.id];
		});

describe("a page title edited by hand follows its page", () => {
	it.each([
		["every page renumbered", week(5)],
		["one page with a completely new title", week(4).replace("Quick recall from week 3", "Boxes")],
		[
			"a retitled page that also has a new paragraph elsewhere in the lesson",
			`${week(4).replace("Quick recall from week 3", "Boxes")}\nAsk your supervisor.\n`,
		],
	])("%s", (_, edited) => {
		const { before, apply } = session({ "01.prax": week(4) });
		const after = apply({ "01.prax": edited });
		expect(lost(before, after)).toEqual([]);
		expect(after.unresolved).toEqual([]);
		expect(after.contested ?? []).toEqual([]);
		expect(pagesOf(after)).toEqual(pagesOf(before));
	});

	it("and an accordion's title follows its accordion", () => {
		const page = (title: string) =>
			`# Lifting\n\n::: accordion ${title}\n:: Before\nLook at the load and clear the path in front of you.\n:: After\nPut it down slowly and check your back.\n:::\n`;
		const { before, apply } = session({ "01.prax": page("Steps") });
		expect(lost(before, apply({ "01.prax": page("What to do") }))).toEqual([]);
	});

	it("keeps the saved title of a page whose content also changed a little", () => {
		const page = (title: string, end: string) =>
			`# ${title}\n\nBend your knees, keep the load close to your body and look ahead.\n\n${boxes}\n${exits}${end}`;
		const { before, apply } = session({ "01.prax": page("Lifting safely", "") });
		const after = apply({ "01.prax": page("Moving loads", "\nAsk for help.\n") });
		expect(lost(before, after)).toEqual([]);
		expect(pagesOf(after)).toEqual(pagesOf(before));
	});
});

describe("a retitled page stays unmatched when it can't be told from a copy", () => {
	it("after a page is duplicated, both are retitled and the original is reworded", () => {
		const { before, apply } = session({
			"01.prax": `# Start\n\n${ladders}\n# Lifting\n\n${boxes}`,
		});
		const after = apply({
			"01.prax": `# Start\n\n${ladders}\n# Moving boxes by hand\n\n${boxes.replace("Close to the body", "Hugged tight")}\n# Carrying loads upstairs\n\n${boxes}`,
		});
		expect(lost(before, after).map(({ id }) => nodes(before)[id].label)).toContain("Lifting");
	});

	it("when it moved to another lesson with a new title", () => {
		const page = `\n\n${boxes}`;
		const { before, apply } = session({
			"01.prax": `# Start\n\n${ladders}\n# Lifting${page}`,
			"02.prax": `# Fire\n\n${exits}\n# End\n`,
		});
		const after = apply({
			"01.prax": `# Start\n\n${ladders}`,
			"02.prax": `# Fire\n\n${exits}\n# Moving loads by hand${page}`,
		});
		expect(lost(before, after).map(({ id }) => nodes(before)[id].label)).toContain("Lifting");
	});

	it("when its page has no content", () => {
		const { before, apply } = session({ "01.prax": `# Start\n\n${ladders}\n# Lifting\n` });
		const after = apply({ "01.prax": `# Start\n\n${ladders}\n# Moving loads\n` });
		expect(lost(before, after).map(({ id }) => nodes(before)[id].kind)).toEqual(["page", "part"]);
	});
});
