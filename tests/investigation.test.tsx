import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { InvestigationWorkspace } from "@/components/InvestigationWorkspace";
import { useWalletSession } from "@/lib/wallet-session";
vi.mock("@/lib/wallet-session", () => ({ useWalletSession: vi.fn() }));
const session = { authenticated: false, walletReady: false, address: undefined, checking: false, pending: false, error: null, signIn: vi.fn(), signOut: vi.fn() };
afterEach(() => { cleanup(); vi.clearAllMocks(); });
function mount() { render(<QueryClientProvider client={new QueryClient()}><InvestigationWorkspace /></QueryClientProvider>); }
it("keeps private investigations inaccessible before wallet connection and signed login", () => {
  vi.mocked(useWalletSession).mockReturnValue(session); mount();
  expect(screen.getByRole("button", { name: "Sign in with wallet" }).hasAttribute("disabled")).toBe(true);
  expect(screen.queryByRole("button", { name: "Check trade" })).toBeNull();
});
it("limits the form to adapter-supported pairs and labels native input for the selected network", () => {
  vi.mocked(useWalletSession).mockReturnValue({ ...session, authenticated: true, walletReady: true, address: "0x1111111111111111111111111111111111111111" }); mount();
  expect(screen.getByLabelText("Amount (HBAR)")).toBeTruthy();
  fireEvent.click(screen.getByRole("combobox", { name: "Supported pair" }));
  fireEvent.click(screen.getByRole("option", { name: "Ethereum Sepolia · ETH → USDC" }));
  expect((screen.getByLabelText("Amount (ETH)") as HTMLInputElement).value).toBe("");
  fireEvent.click(screen.getByRole("combobox", { name: "Supported pair" }));
  expect(screen.getAllByRole("option")).toHaveLength(2);
  const advanced = screen.getByText("Advanced options").closest("details");
  expect(advanced?.open).toBe(false);
  expect(advanced?.textContent).toContain("keeps your wallet on its current network");
});
it("does not display agent findings, charts or audit success before a stored result exists", () => {
  vi.mocked(useWalletSession).mockReturnValue({ ...session, authenticated: true, walletReady: true, address: "0x1111111111111111111111111111111111111111" }); mount();
  expect(screen.queryByRole("region", { name: "Analysis results" })).toBeNull();
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.queryByText(/Economic decision:/)).toBeNull();
  expect(screen.getByText(/does not place a trade or charge your wallet/)).toBeTruthy();
});
