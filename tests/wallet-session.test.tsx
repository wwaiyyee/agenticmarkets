import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HistoryWorkspace } from "@/components/HistoryWorkspace";
import { buildLoginMessage } from "@/lib/auth";

const mocks = vi.hoisted(() => ({
  account: { address: "0x1111111111111111111111111111111111111111", chainId: 296, isConnected: true },
  signMessageAsync: vi.fn(),
  disconnect: (() => undefined) as () => void,
}));
vi.mock("wagmi", () => ({
  useAccount: () => mocks.account, useConfig: () => ({}),
  useSignMessage: () => ({ signMessageAsync: mocks.signMessageAsync }),
  useAccountEffect: ({ onDisconnect }: { onDisconnect: () => void }) => { mocks.disconnect = onDisconnect; },
}));
vi.mock("wagmi/actions", () => ({ getAccount: () => mocks.account }));

let signedIn = false;
let challengeDomain: string;
let historyMode: "unavailable" | "empty" | "page" | "page-error";
const clients: QueryClient[] = [];
const session = () => ({ authenticated: true, address: mocks.account.address, chainId: mocks.account.chainId, expiresAt: new Date(Date.now() + 86_400_000).toISOString() });

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  clients.push(client);
  return render(<QueryClientProvider client={client}><HistoryWorkspace /></QueryClientProvider>);
}

beforeEach(() => {
  // Vitest 4 preserves an existing mock's call history when spyOn wraps it.
  vi.mocked(fetch).mockClear();
  signedIn = false;
  challengeDomain = window.location.host;
  historyMode = "unavailable";
  mocks.account = { address: "0x1111111111111111111111111111111111111111", chainId: 296, isConnected: true };
  mocks.signMessageAsync.mockReset().mockResolvedValue("0x1234");
  vi.spyOn(globalThis, "fetch").mockImplementation(async input => {
    const path = String(input);
    if (path.endsWith("/session")) return Response.json(signedIn ? session() : { authenticated: false });
    if (path.endsWith("/nonce")) {
      const issuedAt = new Date();
      const expiresAt = new Date(issuedAt.getTime() + 300_000);
      const nonce = "a".repeat(32);
      return Response.json({ nonce, expiresAt: expiresAt.toISOString(), message: buildLoginMessage({
        domain: challengeDomain, address: mocks.account.address, uri: window.location.origin,
        chainId: mocks.account.chainId, nonce, issuedAt, expiresAt,
      }) });
    }
    if (path.endsWith("/verify")) { signedIn = true; return Response.json(session()); }
    if (path.endsWith("/logout")) { signedIn = false; return Response.json({ authenticated: false }); }
    if (path.startsWith("/api/investigations")) {
      if (historyMode === "unavailable") return Response.json({}, { status: 503 });
      if (historyMode === "empty") return Response.json({ items: [], nextCursor: null });
      const next = new URL(path, window.location.origin).searchParams.has("cursor");
      if (next && historyMode === "page-error") return Response.json({}, { status: 503 });
      return Response.json({ items: [{
        investigationId: next ? "older-investigation" : "latest-investigation", network: "hedera-testnet", createdAt: next ? "2026-12-04T10:00:00Z" : "2026-12-05T10:00:00Z",
        investigationState: "COMPLETED", executionState: "BLOCKED", predictionState: "COMMITTED",
      }], nextCursor: next ? null : "next-cursor" });
    }
    throw new Error(`Unexpected request ${path}`);
  });
});
afterEach(() => { cleanup(); clients.splice(0).forEach(client => client.clear()); vi.restoreAllMocks(); });

describe("signed wallet session UI", () => {
  it("signs the site's challenge, checks the server session, and signs out", async () => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Sign in with wallet" }));
    expect(await screen.findByRole("heading", { name: "History service unavailable" })).toBeTruthy();
    expect(mocks.signMessageAsync).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/no investigations/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("button", { name: "Sign in with wallet" })).toBeTruthy();
    expect(signedIn).toBe(false);
  });

  it("signs in on Sepolia and rejects a chain change while signing", async () => {
    mocks.account.chainId = 11155111;
    const view = mount();
    fireEvent.click(await screen.findByRole("button", { name: "Sign in with wallet" }));
    await screen.findByRole("button", { name: "Sign out" });
    expect(mocks.signMessageAsync.mock.calls[0][0].message).toContain("Chain ID: 11155111");
    view.unmount();
    signedIn = false;
    let complete: (signature: string) => void = () => undefined;
    mocks.signMessageAsync.mockImplementation(() => new Promise<string>(resolve => { complete = resolve; }));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Sign in with wallet" }));
    await waitFor(() => expect(mocks.signMessageAsync).toHaveBeenCalledTimes(2));
    mocks.account.chainId = 296;
    vi.mocked(fetch).mockClear();
    await act(async () => complete("0x1234"));
    expect((await screen.findByRole("alert")).textContent).toContain("Wallet or network changed");
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith("/verify"))).toBe(false);
  });

  it("shows unavailable auth and rejected signatures without an authenticated state", async () => {
    const view = mount();
    mocks.signMessageAsync.mockRejectedValueOnce(new Error("User rejected the signature."));
    fireEvent.click(await screen.findByRole("button", { name: "Sign in with wallet" }));
    expect((await screen.findByRole("alert")).textContent).toContain("rejected");
    expect(signedIn).toBe(false);
    view.unmount();
    vi.mocked(fetch).mockResolvedValue(Response.json({ error: "unavailable" }, { status: 503 }));
    mount();
    expect((await screen.findByRole("alert")).textContent).toContain("unavailable");
  });

  it("refuses a challenge for a different domain before requesting a signature", async () => {
    challengeDomain = "evil.example";
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Sign in with wallet" }));
    expect((await screen.findByRole("alert")).textContent).toContain("does not match");
    expect(mocks.signMessageAsync).not.toHaveBeenCalled();
  });

  it("blocks verification when the account changes while the signature is pending", async () => {
    let complete: (signature: string) => void = () => undefined;
    mocks.signMessageAsync.mockImplementation(() => new Promise<string>(resolve => { complete = resolve; }));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "Sign in with wallet" }));
    await waitFor(() => expect(mocks.signMessageAsync).toHaveBeenCalledTimes(1));
    mocks.account = { ...mocks.account, address: "0x2222222222222222222222222222222222222222" };
    await act(async () => complete("0x1234"));
    expect((await screen.findByRole("alert")).textContent).toContain("Wallet or network changed");
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith("/verify"))).toBe(false);
  });

  it("does not authenticate a different wallet's or expired server session", async () => {
    vi.mocked(fetch).mockResolvedValue(Response.json({ ...session(), address: "0x2222222222222222222222222222222222222222" }));
    const view = mount();
    expect(await screen.findByRole("button", { name: "Sign in with wallet" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    view.unmount();
    vi.mocked(fetch).mockResolvedValue(Response.json({ ...session(), expiresAt: new Date(Date.now() - 1000).toISOString() }));
    mount();
    expect(await screen.findByRole("button", { name: "Sign in with wallet" })).toBeTruthy();
  });

  it("loads a real empty response only after authentication", async () => {
    signedIn = true;
    historyMode = "empty";
    mount();
    expect(await screen.findByRole("heading", { name: "No investigations yet" })).toBeTruthy();
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).startsWith("/api/investigations"))).toBe(true);
  });

  it("loads paginated status summaries without showing private prediction content", async () => {
    signedIn = true;
    historyMode = "page";
    mount();
    expect(await screen.findByRole("list", { name: "Your investigations" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open report from " + new Date("2026-12-05T10:00:00Z").toLocaleString() + " on Hedera Testnet" }).getAttribute("href")).toBe("/investigations/latest-investigation");
    expect(screen.getByText("Blocked")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByRole("link", { name: "Open report from " + new Date("2026-12-04T10:00:00Z").toLocaleString() + " on Hedera Testnet" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
  });

  it("keeps loaded reports visible when the next page fails and can retry", async () => {
    signedIn = true;
    historyMode = "page-error";
    mount();
    await screen.findByRole("link", { name: "Open report from " + new Date("2026-12-05T10:00:00Z").toLocaleString() + " on Hedera Testnet" });
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect((await screen.findByRole("alert")).textContent).toContain("More reports could not be loaded");
    expect(screen.getByRole("link", { name: "Open report from " + new Date("2026-12-05T10:00:00Z").toLocaleString() + " on Hedera Testnet" })).toBeTruthy();
    historyMode = "page";
    fireEvent.click(screen.getByRole("button", { name: "Retry loading more" }));
    expect(await screen.findByRole("link", { name: "Open report from " + new Date("2026-12-04T10:00:00Z").toLocaleString() + " on Hedera Testnet" })).toBeTruthy();
  });

  it("disables login on unsupported chains and revokes the session on disconnect", async () => {
    mocks.account.chainId = 1;
    const view = mount();
    expect(screen.getByRole("button", { name: "Sign in with wallet" }).hasAttribute("disabled")).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    view.unmount();
    mocks.account.chainId = 296;
    signedIn = true;
    mount();
    await screen.findByRole("button", { name: "Sign out" });
    act(() => mocks.disconnect());
    await waitFor(() => expect(signedIn).toBe(false));
  });
});
