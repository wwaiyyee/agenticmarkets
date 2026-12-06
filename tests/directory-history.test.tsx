import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AgentsPage from "@/app/agents/page";
import { HistoryWorkspace } from "@/components/HistoryWorkspace";
import { Providers } from "@/components/Providers";

import { readEnsRoster } from "@/modules/ens/readRoster";

vi.mock("@/modules/ens/readRoster", () => ({ readEnsRoster: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.mocked(readEnsRoster).mockReset();
});

it("shows planned roles with unavailable identities and scores", async () => {
  vi.mocked(readEnsRoster).mockResolvedValue([]);
  render(await AgentsPage());
  const table = screen.getByRole("table");
  expect(within(table).getAllByRole("row")).toHaveLength(7);
  expect(within(table).getAllByText("Unavailable")).toHaveLength(12);
  expect(screen.getByText("Live ENS roster unavailable.")).toBeTruthy();
  expect(within(table).queryByText(/verified/i)).toBeNull();
});

it("shows a resolved identity and leaves other roles and scores unavailable", async () => {
  vi.mocked(readEnsRoster).mockResolvedValue([{
    ensName: "liquidity.aura-demo.eth",
    role: "liquidity",
    signingAddress: "0x1111111111111111111111111111111111111111",
    resolverAddress: "0x2222222222222222222222222222222222222222",
    capabilities: ["uniswap-quote-review"],
    version: "1.0.0",
    chainId: 11155111,
    resolvedAtBlock: "42",
    blockHash: `0x${"a".repeat(64)}`,
    provenance: "LIVE",
  }]);
  render(await AgentsPage());
  const table = screen.getByRole("table");
  expect(screen.getByText("1 / 6 live identities")).toBeTruthy();
  expect(within(table).getByText("liquidity.aura-demo.eth")).toBeTruthy();
  expect(within(table).getByText("0x1111111111111111111111111111111111111111")).toBeTruthy();
  expect(within(table).getByText("Sepolia block 42")).toBeTruthy();
  expect(within(table).getAllByText("Unavailable")).toHaveLength(11);
});

it("gates private history on signed login rather than fabricating an empty result", () => {
  render(<Providers><HistoryWorkspace /></Providers>);
  expect(screen.getByRole("heading", { name: "Sign in to view your history" })).toBeTruthy();
  expect(screen.getByText(/Private history requires signed login/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Sign in with wallet" }).hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("textbox", { name: "Search history" }).hasAttribute("disabled")).toBe(true);
});
