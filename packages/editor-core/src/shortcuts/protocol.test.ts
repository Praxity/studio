import { expect, it, vi } from "vitest";
import { EDITOR_ACTIONS, EDITOR_SHORTCUT_REGISTRY, invokeEditorShortcut } from "./registry";
import { frameShortcutCommand } from "./session-commands";

it("K1: every documented entry invokes exactly its registered handler", () => {
	const handlers = Object.fromEntries(EDITOR_ACTIONS.map((action) => [action, vi.fn()])) as Record<
		(typeof EDITOR_ACTIONS)[number],
		ReturnType<typeof vi.fn>
	>;
	for (const entry of EDITOR_SHORTCUT_REGISTRY) {
		for (const handler of Object.values(handlers)) handler.mockClear();
		invokeEditorShortcut(entry, handlers);
		expect(handlers[entry.action]).toHaveBeenCalledOnce();
		expect(
			Object.entries(handlers)
				.filter(([, handler]) => handler.mock.calls.length)
				.map(([name]) => name),
		).toEqual([entry.action]);
	}
});
it("shared operation routing delegates literal commands to U2", () => {
	expect(frameShortcutCommand("moveDown")).toEqual({
		type: "selectionOperation",
		operation: "moveBlocks",
		args: { direction: "down" },
	});
	expect(frameShortcutCommand("delete")).toEqual({
		type: "selectionOperation",
		operation: "deleteBlocks",
		args: {},
	});
});
