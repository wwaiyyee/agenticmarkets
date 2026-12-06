import { StrictMode } from "react";
import { WalletDialog } from "@/components/WalletDialog";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WagmiProvider } from "wagmi";
import { getAccount } from "wagmi/actions";
import { ConnectWallet } from "@/components/ConnectWallet";
import { createWalletConfig } from "@/lib/wagmi";

// Test-only EIP-1193 provider: exercise actual wagmi connector state and events.
const firstAccount = "0x1111111111111111111111111111111111111111";
const secondAccount = "0x2222222222222222222222222222222222222222";

function installWallet(initialChain = 296, reject = false, rejectSwitch = false) {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  let chainId = initialChain;
  const provider = {
    isMetaMask: true,
    getChainId() { return `0x${chainId.toString(16)}`; },
    on(event: string, listener: (...args: unknown[]) => void) {
      const registered = listeners.get(event) ?? new Set();
      registered.add(listener);
      listeners.set(event, registered);
    },
    removeListener(event: string, listener: (...args: unknown[]) => void) {
      listeners.get(event)?.delete(listener);
    },
    emit(event: string, ...args: unknown[]) {
      listeners.get(event)?.forEach(listener => listener(...args));
    },
    request: vi.fn(async ({ method, params }: { method: string; params?: readonly unknown[] }) => {
      if (method === "eth_requestAccounts") {
        if (reject) throw Object.assign(new Error("User rejected the request."), { code: 4001 });
        return [firstAccount];
      }
      if (method === "eth_accounts") return [firstAccount];
      if (method === "eth_chainId") return `0x${chainId.toString(16)}`;
      if (method === "wallet_requestPermissions" || method === "wallet_getPermissions") {
        if (reject && method === "wallet_requestPermissions") throw Object.assign(new Error("User rejected the request."), { code: 4001 });
        return [{ parentCapability: "eth_accounts", caveats: [{ type: "restrictReturnedAccounts", value: [firstAccount] }] }];
      }
      if (method === "wallet_switchEthereumChain") {
        if (rejectSwitch) throw Object.assign(new Error("User rejected the network change."), { code: 4001 });
        chainId = Number((params?.[0] as { chainId: string }).chainId);
        provider.emit("chainChanged", `0x${chainId.toString(16)}`);
        return null;
      }
      if (method === "wallet_revokePermissions") return null;
      throw new Error(`Unexpected test RPC: ${method}`);
    }),
  };
  Object.defineProperty(window, "ethereum", { configurable: true, value: provider });
  return provider;
}

function mountWallet() {
  const config = createWalletConfig();
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <WagmiProvider config={config} reconnectOnMount={false}>
      <QueryClientProvider client={queryClient}><ConnectWallet /></QueryClientProvider>
    </WagmiProvider>,
  );
  return config;
}

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, writable: true, value: function(this: HTMLDialogElement) { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, writable: true, value: function(this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); } });
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("External RPC disabled in wallet tests"));
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "ethereum");
  vi.restoreAllMocks();
});

async function connect() {
  fireEvent.click(await screen.findByRole("button", { name: "Connect Wallet" }));
}

describe("MetaMask injected wallet", () => {
  it("configures only MetaMask and both permitted testnets", () => {
    const config = createWalletConfig();
    expect(config.chains.map(chain => chain.id)).toEqual([296, 11155111]);
    expect(config.connectors.map(connector => connector.id)).toEqual(["metaMask"]);
  });
  it("shows an honest extension error without QR/relay fallback", async () => {
    mountWallet();
    await connect();
    expect((await screen.findByRole("alert")).textContent).toContain("Install the browser extension");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("connects, switches both networks and disconnects", async () => {
    const provider = installWallet(11155111);
    const config = mountWallet();
    await connect();
    await waitFor(() => expect(getAccount(config).chainId).toBe(296));
    fireEvent.click(screen.getByLabelText("Wallet network"));
    fireEvent.click(screen.getByRole("button", { name: "Sepolia" }));
    await waitFor(() => expect(getAccount(config).chainId).toBe(11155111));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByLabelText("Wallet network"));
    fireEvent.click(screen.getByRole("button", { name: "Hedera Testnet" }));
    await waitFor(() => expect(getAccount(config).chainId).toBe(296));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByLabelText("Connected account"));
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(await screen.findByRole("button", { name: "Connect Wallet" })).toBeTruthy();
    expect(getAccount(config).isConnected).toBe(false);
    expect(provider.request.mock.calls.some(([request]) => request.method === "wallet_switchEthereumChain")).toBe(true);
  });
  it("keeps rejected connection disconnected and supports retry", async () => {
    const provider = installWallet(296, true);
    const config = mountWallet();
    await connect();
    await screen.findByRole("alert");
    expect(getAccount(config).isConnected).toBe(false);
    const original = provider.request.getMockImplementation()!;
    provider.request.mockImplementation(async request => {
      if (request.method === "eth_requestAccounts") return [firstAccount];
      if (request.method === "wallet_requestPermissions") return [{ parentCapability: "eth_accounts", caveats: [{ type: "restrictReturnedAccounts", value: [firstAccount] }] }];
      return original(request);
    });
    await connect();
    await waitFor(() => expect(getAccount(config).isConnected).toBe(true));
  });
  it("preserves the current network when a switch is rejected", async () => {
    installWallet(296, false, true);
    const config = mountWallet();
    await connect();
    await screen.findByLabelText("Connected account");
    fireEvent.click(screen.getByLabelText("Wallet network"));
    fireEvent.click(screen.getByRole("button", { name: "Sepolia" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Network switch failed");
    expect(getAccount(config).chainId).toBe(296);
  });
  it("handles unsupported chains and follows account removal", async () => {
    const provider = installWallet();
    const config = mountWallet();
    await connect();
    await waitFor(() => expect(getAccount(config).isConnected).toBe(true));
    act(() => provider.emit("chainChanged", "0x1"));
    await waitFor(() => expect(screen.getByLabelText("Wallet network").textContent).toContain("Unsupported network"));
    act(() => provider.emit("accountsChanged", [secondAccount]));
    await waitFor(() => expect(screen.getByLabelText("Connected account").textContent).toContain("222"));
    act(() => provider.emit("accountsChanged", []));
    expect(await screen.findByRole("button", { name: "Connect Wallet" })).toBeTruthy();
  });
});

it("copies the actual account address and closes the account dialog", async () => {
  installWallet();
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  mountWallet();
  await connect();
  fireEvent.click(await screen.findByLabelText("Connected account"));
  const dialog = screen.getByRole("dialog", { name: "Wallet account" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Copy Address" }));
  expect(await screen.findByRole("status")).toBeTruthy();
  expect(writeText).toHaveBeenCalledWith(firstAccount);
  fireEvent.click(within(dialog).getByRole("button", { name: "Close dialog" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("shows clipboard failure without claiming a copy succeeded", async () => {
  installWallet();
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error("Denied")) } });
  mountWallet();
  await connect();
  fireEvent.click(await screen.findByLabelText("Connected account"));
  fireEvent.click(screen.getByRole("button", { name: "Copy Address" }));
  expect((await screen.findByRole("alert")).textContent).toContain("Could not copy");
  expect(screen.queryByRole("status")).toBeNull();
});

it("marks only the actual network connected and exposes only allowed testnets", async () => {
  installWallet();
  mountWallet();
  await connect();
  fireEvent.click(await screen.findByLabelText("Wallet network"));
  const dialog = screen.getByRole("dialog", { name: "Switch Networks" });
  expect(within(dialog).getByRole("button", { name: "Hedera Testnet Connected" }).getAttribute("aria-pressed")).toBe("true");
  expect(within(dialog).getByRole("button", { name: "Sepolia" }).getAttribute("aria-pressed")).toBe("false");
  expect(within(dialog).getAllByRole("button")).toHaveLength(3);
});

it("keeps a dialog open through Strict Mode effect replay", () => {
  const onClose = vi.fn();
  render(<StrictMode><WalletDialog title="Wallet account" onClose={onClose}><p>Account actions</p></WalletDialog></StrictMode>);
  expect(screen.getByRole("dialog", { name: "Wallet account" }).hasAttribute("open")).toBe(true);
  expect(onClose).not.toHaveBeenCalled();
});
