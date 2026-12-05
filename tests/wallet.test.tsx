import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WagmiProvider } from "wagmi";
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

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "ethereum");
});

describe("MetaMask wallet", () => {
  it("only configures the MetaMask connector and allowed testnets", () => {
    const config = createWalletConfig();
    expect(config.chains.map(chain => chain.id)).toEqual([296, 11155111]);
    expect(config.connectors.map(connector => connector.id)).toEqual(["metaMask"]);
  });

  it("shows an install action when the extension is unavailable", async () => {
    mountWallet();
    fireEvent.click(screen.getByRole("button", { name: "Connect MetaMask" }));
    expect((await screen.findByRole("alert")).textContent).toContain("MetaMask was not detected");
    expect(screen.getByRole("link", { name: /Get MetaMask/ }).getAttribute("href")).toBe("https://metamask.io/download/");
    expect(screen.queryByText("Wallet connected")).toBeNull();
  });

  it("requires Hedera Testnet when connecting from Sepolia, then disconnects", async () => {
    const provider = installWallet(11155111);
    mountWallet();
    fireEvent.click(screen.getByRole("button", { name: "Connect MetaMask" }));
    await screen.findByText("Wallet connected");
    fireEvent.click(screen.getByLabelText("Wallet account menu"));
    expect(screen.getByText(firstAccount).textContent).toBe(firstAccount);
    expect(screen.getByText(/Hedera Testnet/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sepolia" })).toBeNull();
    expect(provider.request.mock.calls.some(([request]) => request.method === "wallet_switchEthereumChain" && (request.params?.[0] as { chainId: string }).chainId === "0x128")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    await screen.findByText("Wallet disconnected");
    expect(screen.queryByText(firstAccount)).toBeNull();
  });

  it("keeps the wallet disconnected after a rejected request", async () => {
    const provider = installWallet(11155111, true);
    // Bypass MetaMask's permission optimization to exercise eth_requestAccounts rejection.
    provider.request.mockImplementation(async () => { throw Object.assign(new Error("User rejected the request."), { code: 4001 }); });
    mountWallet();
    fireEvent.click(screen.getByRole("button", { name: "Connect MetaMask" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/rejected/i);
    expect(screen.queryByText("Wallet connected")).toBeNull();
  });

  it("does not complete connection when the Hedera network request is rejected", async () => {
    installWallet(11155111, false, true);
    mountWallet();
    fireEvent.click(screen.getByRole("button", { name: "Connect MetaMask" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/rejected/i);
    expect(screen.queryByText("Wallet connected")).toBeNull();
  });

  it("requires Hedera again after an external chain change and follows account changes", async () => {
    const provider = installWallet();
    mountWallet();
    fireEvent.click(screen.getByRole("button", { name: "Connect MetaMask" }));
    await screen.findByText("Wallet connected");
    act(() => provider.emit("chainChanged", "0xaa36a7"));
    await screen.findByText("Wrong network");
    expect(screen.getByRole("alert").textContent).toContain("Switch to Hedera Testnet");
    act(() => provider.emit("accountsChanged", [secondAccount]));
    await screen.findByText(secondAccount);
    fireEvent.click(screen.getByRole("button", { name: "Switch to Hedera Testnet" }));
    await waitFor(() => expect(screen.getByText("Wallet connected")).toBeTruthy());
    act(() => provider.emit("accountsChanged", []));
    await screen.findByText("Wallet disconnected");
  });
});
