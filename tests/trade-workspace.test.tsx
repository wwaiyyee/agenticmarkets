import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { InvestigationWorkspace } from "@/components/InvestigationWorkspace";
import { useWalletSession } from "@/lib/wallet-session";
vi.mock("@/lib/wallet-session", () => ({ useWalletSession: vi.fn() }));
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
  fireEvent.click(screen.getByRole("combobox", { name: "Supported pair" }));
  expect(screen.getAllByRole("option")).toHaveLength(2);
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Escape" });
  expect(screen.queryByText(/1,000 HBAR/)).toBeNull();
  fireEvent.change(screen.getByLabelText("Amount (HBAR)"), { target: { value: "1.00000001" } });
  fireEvent.click(screen.getByRole("button", { name: "Check trade" }));
  await screen.findByText("Test-only interrupted request");
  const [url, options] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("/api/investigations");
  expect(JSON.parse(options.body as string)).toEqual({ network: "hedera-testnet", tokenOut: "0.0.1183558", tokenSymbol: "SAUCE", amountIn: "100000001", slippageBps: 100 });
  expect((options.headers as Record<string, string>)["Idempotency-Key"]).toMatch(/^[a-f0-9-]{36}$/);
  expect(screen.getByRole("link", { name: "Open report" }).getAttribute("href")).toBe(`/investigations/${id}`);
  vi.mocked(useWalletSession).mockReturnValue({ ...session, authenticated: false, address: undefined });
  view.rerender(<QueryClientProvider client={new QueryClient()}><InvestigationWorkspace /></QueryClientProvider>);
  expect(screen.queryByText("Test-only interrupted request")).toBeNull();
});
it("rejects excess decimals before network calls and preserves the retry key after a network failure", async () => {
  vi.mocked(useWalletSession).mockReturnValue(session);
  const fetch = vi.fn(async () => { throw new Error("Network unavailable"); }); vi.stubGlobal("fetch", fetch); mount();
  const button = screen.getByRole("button", { name: "Check trade" });
  fireEvent.change(screen.getByLabelText("Amount (HBAR)"), { target: { value: "1.000000001" } }); fireEvent.click(button);
  await screen.findByRole("alert"); expect(fetch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Amount (HBAR)"), { target: { value: "1" } }); fireEvent.click(button);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false)); fireEvent.click(button);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  const calls = fetch.mock.calls as unknown as [string, RequestInit][];
  expect(calls[0][1].headers).toEqual(calls[1][1].headers);
});

it("reveals an invalid advanced price limit and explains how to fix it", async () => {
  vi.mocked(useWalletSession).mockReturnValue(session);
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  mount();
  const details = screen.getByText("Advanced options").closest("details")!;
  details.open = true;
  fireEvent.change(screen.getByLabelText("Maximum price change (%)"), { target: { value: "55" } });
  details.open = false;
  fireEvent.click(screen.getByRole("button", { name: "Check trade" }));
  expect((await screen.findByRole("alert")).textContent).toContain("between 0.01% and 50%");
  expect(details.open).toBe(true);
  expect(fetch).not.toHaveBeenCalled();
});
