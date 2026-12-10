/* @vitest-environment jsdom */

import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DesignSystemPanel } from "../components/design-system-panel";
import enMessages from "../messages/en.json";

beforeAll(() => {
	Object.defineProperty(window, "matchMedia", {
		writable: true,
		value: vi.fn().mockImplementation((query: string) => ({
			matches: false,
			media: query,
			onchange: null,
			addListener: vi.fn(),
			removeListener: vi.fn(),
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
			dispatchEvent: vi.fn(),
		})),
	});
	class ResizeObserverMock {
		observe() {}
		unobserve() {}
		disconnect() {}
	}
	Object.defineProperty(globalThis, "ResizeObserver", {
		writable: true,
		value: ResizeObserverMock,
	});
});

afterEach(cleanup);

function renderPanel(moduleDeck: boolean, onModuleDeckChange = vi.fn()) {
	render(
		<IntlProvider locale="en" messages={enMessages}>
			<MantineProvider>
				<DesignSystemPanel moduleDeck={moduleDeck} onModuleDeckChange={onModuleDeckChange} />
			</MantineProvider>
		</IntlProvider>,
	);
	return onModuleDeckChange;
}

describe("Design panel presentation format", () => {
	it("shows a Pages lesson without an archetype as the unmodified default", () => {
		renderPanel(false);
		expect((screen.getByRole("radio", { name: /^Pages/u }) as HTMLInputElement).checked).toBe(true);
		expect(screen.queryByText(/Modified/u)).toBeNull();
	});

	it("writes one page per step when the author selects Pages", () => {
		const onModuleDeckChange = renderPanel(true);
		fireEvent.click(screen.getByRole("radio", { name: /^Pages/u }));
		expect(onModuleDeckChange).toHaveBeenCalledTimes(1);
		expect(onModuleDeckChange).toHaveBeenCalledWith(
			false,
			expect.objectContaining({ navArchetype: "steps" }),
		);
	});
});
