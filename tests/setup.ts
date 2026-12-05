import { vi } from "vitest";

// Install before application imports: SDK initialization can happen before beforeEach.
// Individual tests may replace fetch with explicit test-only API responses.
vi.stubGlobal("fetch", vi.fn(async () => {
  throw new Error("External HTTP requests are disabled in unit tests");
}));

vi.mock("server-only", () => ({}));

const walletSdkFixtures = vi.hoisted(() => ({
  walletConnectOptions: [] as { projectId: string; optionalChains: number[] }[],
}));

export function getWalletConnectOptions() { return walletSdkFixtures.walletConnectOptions; }

// Keep the real RainbowKit UI and wagmi connectors. Stub SDK transport edges
// so unit tests cannot connect to WalletConnect relays or extension services.
vi.mock("@metamask/sdk", () => ({
  default: class {
    getProvider() {
      return (window as unknown as { ethereum?: import("viem").EIP1193Provider }).ethereum;
    }
    isExtensionActive() {
      return Boolean(this.getProvider());
    }
    async init() { return { activeProvider: this.getProvider() }; }
    async connect() {
      const provider = this.getProvider();
      if (!provider) throw new Error("MetaMask is not installed");
      return provider.request({ method: "eth_requestAccounts" });
    }
    async terminate() { return undefined; }
  },
}));

vi.mock("@walletconnect/ethereum-provider", async () => {
  const { EventEmitter } = await import("node:events");
  class Provider extends EventEmitter {
    events = this;
    chainId = 296;
    accounts: string[] = [];
    session = undefined;
    static async init(options: { projectId: string; optionalChains: number[] }) {
      walletSdkFixtures.walletConnectOptions.push(options);
      return new Provider();
    }
    async connect() {
      queueMicrotask(() => this.emit("display_uri", `wc:test-session@2?relay-protocol=irn&symKey=${"0".repeat(64)}`));
      return new Promise<void>(() => undefined);
    }
    async disconnect() { this.emit("disconnect"); }
  }
  return { EthereumProvider: Provider };
});

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }),
});
