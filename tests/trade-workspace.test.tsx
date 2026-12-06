import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { InvestigationWorkspace } from "@/components/InvestigationWorkspace";
import { useWalletSession } from "@/lib/wallet-session";
vi.mock("@/lib/wallet-session", () => ({ useWalletSession: vi.fn() }));
vi.mock("@/lib/fee-payment", () => ({ useFeeSchedule: vi.fn(() => ({ enabled: false })), payFee: vi.fn(), walletErrorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)) }));
import { payFee, useFeeSchedule } from "@/lib/fee-payment";
const session = { authenticated: true, walletReady: true, address: `0x${"1".repeat(40)}` as `0x${string}`, checking: false, pending: false, error: null, signIn: vi.fn(), signOut: vi.fn() };
function mount() { return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><InvestigationWorkspace /></QueryClientProvider>); }
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });
it("requires signed login and does not submit a quote before authentication", () => {
  vi.mocked(useWalletSession).mockReturnValue({ ...session, authenticated: false, address: undefined });
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch); mount();
  fireEvent.click(screen.getByRole("button", { name: "Sign in with wallet" }));
  expect(session.signIn).toHaveBeenCalledOnce(); expect(fetch).not.toHaveBeenCalled();
});
it("submits exact HBAR raw units, recovers saved status and hides the result after logout", async () => {
  vi.mocked(useWalletSession).mockReturnValue(session);
  const id = "a".repeat(64), fetch = vi.fn(async () => Response.json({ investigationId: id, status: "ERROR", error: "Test-only interrupted request" }));
  vi.stubGlobal("fetch", fetch); const view = mount();
  expect(screen.getAllByRole("option")).toHaveLength(2);
  expect(screen.queryByText(/1,000 HBAR/)).toBeNull();
  fireEvent.change(screen.getByLabelText("Amount (HBAR)"), { target: { value: "1.00000001" } });
  fireEvent.click(screen.getByRole("button", { name: "Analyze supported swap" }));
  await screen.findByText("Test-only interrupted request");
  const [url, options] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("/api/investigations");
  expect(JSON.parse(options.body as string)).toEqual({ network: "hedera-testnet", tokenOut: "0.0.1183558", tokenSymbol: "SAUCE", amountIn: "100000001", slippageBps: 100 });
  expect((options.headers as Record<string, string>)["Idempotency-Key"]).toMatch(/^[a-f0-9-]{36}$/);
  expect(screen.getByRole("link", { name: "Open saved investigation" }).getAttribute("href")).toBe(`/investigations/${id}`);
  vi.mocked(useWalletSession).mockReturnValue({ ...session, authenticated: false, address: undefined });
  view.rerender(<QueryClientProvider client={new QueryClient()}><InvestigationWorkspace /></QueryClientProvider>);
  expect(screen.queryByText("Test-only interrupted request")).toBeNull();
});
it("rejects excess decimals before network calls and preserves the retry key after a network failure", async () => {
  vi.mocked(useWalletSession).mockReturnValue(session);
  const fetch = vi.fn(async () => { throw new Error("Network unavailable"); }); vi.stubGlobal("fetch", fetch); mount();
  const button = screen.getByRole("button", { name: "Analyze supported swap" });
  fireEvent.change(screen.getByLabelText("Amount (HBAR)"), { target: { value: "1.000000001" } }); fireEvent.click(button);
  await screen.findByRole("alert"); expect(fetch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Amount (HBAR)"), { target: { value: "1" } }); fireEvent.click(button);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false)); fireEvent.click(button);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  const calls = fetch.mock.calls as unknown as [string, RequestInit][];
  expect(calls[0][1].headers).toEqual(calls[1][1].headers);
});

it("pays the Hedera analysis fee once from the wallet, sends it with the request and reuses it on retry", async () => {
  vi.mocked(useWalletSession).mockReturnValue(session);
  const schedule = { enabled: true as const, chainId: 296 as const, recipientAccountId: "0.0.11755482", recipientEvm: "0x0000000000000000000000000000000000b35fda", analysisFeeTinybars: "100000000", swapFeeBps: 30 };
  vi.mocked(useFeeSchedule).mockReturnValue(schedule);
  vi.mocked(payFee).mockResolvedValue(`0x${"ab".repeat(32)}`);
  const fetch = vi.fn(async () => Response.json({ error: "The fee payment was not found on Hedera Testnet yet." }, { status: 402 }));
  vi.stubGlobal("fetch", fetch); mount();
  expect(screen.getByText(/Analysis fee:/).textContent).toMatch(/1 HBAR.*paid from your wallet on Hedera Testnet.*0.3%/);
  const button = screen.getByRole("button", { name: "Analyze supported swap" });
  fireEvent.click(button);
  await screen.findByText(/not found on Hedera Testnet yet\. Retry to reuse the same payment/);
  expect(payFee).toHaveBeenCalledWith(schedule, 100_000_000n);
  const [, options] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect((options.headers as Record<string, string>)["X-Aura-Fee-Tx"]).toBe(`0x${"ab".repeat(32)}`);
  fireEvent.click(button);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(payFee).toHaveBeenCalledOnce();
  const [, retry] = fetch.mock.calls[1] as unknown as [string, RequestInit];
  expect((retry.headers as Record<string, string>)["X-Aura-Fee-Tx"]).toBe(`0x${"ab".repeat(32)}`);
});
