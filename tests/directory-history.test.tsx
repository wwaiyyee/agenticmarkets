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

it("shows six specialist cards with unavailable identities", async () => {
  vi.mocked(readEnsRoster).mockResolvedValue([]);
  render(await AgentsPage());
  const roster = screen.getByRole("list", { name: "Trade specialists" });
  expect(within(roster).getAllByRole("listitem")).toHaveLength(6);
  expect(within(roster).getAllByText("Identity unavailable")).toHaveLength(6);
  expect(screen.getByText("Agent identities could not be loaded.")).toBeTruthy();
  expect(within(roster).queryByText(/verification details/i)).toBeNull();
});

it("shows resolved names with signing metadata collapsed and leaves unresolved roles unavailable", async () => {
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
  expect(screen.getByText("1 / 6 live ENS identities")).toBeTruthy();
  const roster = screen.getByRole("list", { name: "Trade specialists" });
  expect(within(roster).getAllByText("Identity unavailable")).toHaveLength(5);
  const card = within(roster).getByRole("heading", { name: "Liquidity" }).closest("li")!;
  expect(within(card).getByText("liquidity.aura-demo.eth")).toBeTruthy();
  const details = within(card).getByText("Verification details").closest("details");
  expect(details?.open).toBe(false);
  expect(within(details!).getByText("0x1111111111111111111111111111111111111111")).toBeTruthy();
  expect(within(details!).getByText("uniswap-quote-review")).toBeTruthy();
  expect(within(details!).getByText("1.0.0")).toBeTruthy();
  expect(within(details!).getByText("42")).toBeTruthy();
});

it("gates private history on signed login rather than fabricating an empty result", () => {
  render(<Providers><HistoryWorkspace /></Providers>);
  expect(screen.getByRole("heading", { name: "Sign in to see your reports" })).toBeTruthy();
  expect(screen.getByText(/Connect MetaMask on Hedera Testnet or Sepolia/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Sign in with wallet" }).hasAttribute("disabled")).toBe(true);
  expect(screen.queryByRole("textbox", { name: "Search history" })).toBeNull();
});
