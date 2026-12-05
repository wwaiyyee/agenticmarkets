import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WagmiProvider } from "wagmi";
import { getAccount } from "wagmi/actions";
import { RainbowKitProvider } from "@rainbow-me/rainbowkit";
import { ConnectWallet } from "@/components/ConnectWallet";
import { createWalletConfig, walletConnectProjectId } from "@/lib/wagmi";
import { getWalletConnectOptions } from "./setup";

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
      <QueryClientProvider client={queryClient}><RainbowKitProvider initialChain={296}><ConnectWallet /></RainbowKitProvider></QueryClientProvider>
    </WagmiProvider>,
  );
  return config;
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("External RPC disabled in wallet tests"));
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, "ethereum");
  vi.restoreAllMocks();
});

async function openMetaMask() {
  fireEvent.click(await screen.findByRole("button", { name: "Connect Wallet" }));
  fireEvent.click(await screen.findByTestId("rk-wallet-option-metaMask"));
}

describe("RainbowKit wallet selection", () => {
  it("uses the supplied project ID and only Hedera Testnet", async () => {
    const config = createWalletConfig();
    expect(config.chains.map(chain => chain.id)).toEqual([296]);
    expect(walletConnectProjectId).toBe("10b9d36199b9dabd0d4a197c971f0603");
    await waitFor(() => expect(getWalletConnectOptions().length).toBeGreaterThan(0));
    expect(getWalletConnectOptions().every(options => options.projectId === walletConnectProjectId && options.optionalChains.join() === "296")).toBe(true);
  });

  it("opens a wallet list with MetaMask, Rainbow and WalletConnect", async () => {
    mountWallet();
    fireEvent.click(await screen.findByRole("button", { name: "Connect Wallet" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(await screen.findByTestId("rk-wallet-option-metaMask")).toBeTruthy();
    expect(screen.getByTestId("rk-wallet-option-walletConnect")).toBeTruthy();
    expect(screen.getByTestId("rk-wallet-option-rainbow")).toBeTruthy();
  });

  it("offers MetaMask's standard QR flow when the extension is missing", async () => {
    mountWallet();
    await openMetaMask();
    expect(await screen.findByText(/scan with metamask/i)).toBeTruthy();
  });

  it("connects from Sepolia on Hedera and disconnects through RainbowKit's account dialog", async () => {
    const provider = installWallet(11155111);
    const config = mountWallet();
    await openMetaMask();
    await waitFor(() => expect(getAccount(config).chainId).toBe(296));
    fireEvent.click(await screen.findByRole("button", { name: /^Account / }));
    fireEvent.click(await screen.findByRole("button", { name: /disconnect/i }));
    expect(await screen.findByRole("button", { name: "Connect Wallet" })).toBeTruthy();
    expect(getAccount(config).isConnected).toBe(false);
    expect(provider.request.mock.calls.some(([request]) => request.method === "wallet_switchEthereumChain" && (request.params?.[0] as { chainId: string }).chainId === "0x128")).toBe(true);
  });

  for (const method of ["eth_requestAccounts", "wallet_switchEthereumChain"]) {
    it(`keeps ${method} rejections disconnected with a RainbowKit retry action`, async () => {
      const provider = installWallet(method === "wallet_switchEthereumChain" ? 11155111 : 296);
      const original = provider.request.getMockImplementation()!;
      let rejectRequest: () => void = () => { throw new Error("No wallet request is pending"); };
      const pending = new Promise<void>(resolve => { rejectRequest = resolve; });
      provider.request.mockImplementation(async request => {
        if (request.method === method) {
          await pending;
          throw Object.assign(new Error("User rejected the request."), { code: 4001 });
        }
        return original(request);
      });
      const config = mountWallet();
      await openMetaMask();
      await screen.findByText("Confirm connection in the extension");
      act(() => rejectRequest());
      expect(await screen.findByRole("button", { name: /retry/i })).toBeTruthy();
      expect(getAccount(config).isConnected).toBe(false);
    });
  }

  it("only offers Hedera after an external chain change and follows account changes", async () => {
    const provider = installWallet();
    const config = mountWallet();
    await openMetaMask();
    await waitFor(() => expect(getAccount(config).isConnected).toBe(true));
    act(() => provider.emit("chainChanged", "0xaa36a7"));
    fireEvent.click(await screen.findByRole("button", { name: "Wrong network" }));
    expect(await screen.findByTestId("rk-chain-option-296")).toBeTruthy();
    expect(screen.queryByTestId("rk-chain-option-11155111")).toBeNull();
    fireEvent.click(screen.getByTestId("rk-chain-option-296"));
    await waitFor(() => expect(getAccount(config).chainId).toBe(296));
    act(() => provider.emit("accountsChanged", [secondAccount]));
    await waitFor(() => expect(screen.getByRole("button", { name: /^Account / }).textContent).toContain("222"));
    act(() => provider.emit("accountsChanged", []));
    expect(await screen.findByRole("button", { name: "Connect Wallet" })).toBeTruthy();
  });
});
