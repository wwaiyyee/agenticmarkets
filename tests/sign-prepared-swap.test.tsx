import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { z } from "zod";
import { useAccount } from "wagmi";
import { SignPreparedSwap } from "@/components/SignPreparedSwap";
import type { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";
import { fixtureLiveApprovedIntent, fixtureUnsignedTransaction } from "./fixtures/contracts";

const wallet = vi.hoisted(() => ({ switchChainAsync: vi.fn(), sendTransactionAsync: vi.fn() }));
vi.mock("wagmi", () => ({
  useAccount: vi.fn(),
  useSwitchChain: () => ({ switchChainAsync: wallet.switchChainAsync }),
  useSendTransaction: () => ({ sendTransactionAsync: wallet.sendTransactionAsync }),
}));

type State = z.infer<typeof TradeAnalysisStatusSchema>;
const owner = `0x${"1".repeat(40)}` as const, hash = `0x${"ab".repeat(32)}`, id = "a".repeat(64);
const future = String(Math.floor(Date.now() / 1000) + 600);
function prepared(overrides: Record<string, unknown> = {}): State {
  return { investigationId: id, status: "COMPLETED", continuation: { status: "PREPARED", updatedAt: "2026-12-06T10:00:00.000Z", reasons: [],
    intent: { ...fixtureLiveApprovedIntent, actor: owner, recipient: owner },
    transactions: [{ ...fixtureUnsignedTransaction, from: owner, value: "1000", deadline: future }], ...overrides } } as unknown as State;
}

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(useAccount).mockReturnValue({ address: owner, chainId: 296 } as unknown as ReturnType<typeof useAccount>);
  wallet.sendTransactionAsync.mockResolvedValue(hash);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

it("switches to Sepolia, sends exactly the stored prepared transaction, remembers the hash and verifies it", async () => {
  const fetch = vi.fn(async () => Response.json({ status: "CONFIRMED", receipt: {} }));
  vi.stubGlobal("fetch", fetch);
  const onChanged = vi.fn();
  render(<SignPreparedSwap state={prepared()} onChanged={onChanged} />);
  fireEvent.click(screen.getByRole("button", { name: "Sign swap in MetaMask" }));
  await screen.findByText("Swap confirmed and verified by the server.");
  expect(wallet.switchChainAsync).toHaveBeenCalledWith({ chainId: 11155111 });
  expect(wallet.sendTransactionAsync).toHaveBeenCalledWith({ chainId: 11155111, account: owner, to: fixtureUnsignedTransaction.target, data: fixtureUnsignedTransaction.calldata, value: 1000n });
  const [url, options] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe(`/api/investigations/${id}/execution`);
  expect(JSON.parse(options.body as string)).toEqual({ transactionHash: hash });
  expect(window.localStorage.getItem(`aura:signed-swap:${fixtureLiveApprovedIntent.intentId}`)).toBe(hash);
  expect(onChanged).toHaveBeenCalledOnce();
});

it("offers verification, not a second swap, when the intent was already signed", async () => {
  window.localStorage.setItem(`aura:signed-swap:${fixtureLiveApprovedIntent.intentId}`, hash);
  const fetch = vi.fn(async () => Response.json({ status: "PENDING", receipt: { status: "UNKNOWN", reason: "Awaiting confirmations." } }, { status: 202 }));
  vi.stubGlobal("fetch", fetch);
  render(<SignPreparedSwap state={prepared()} />);
  expect(screen.queryByRole("button", { name: "Sign swap in MetaMask" })).toBeNull();
  expect(screen.getByRole("link", { name: hash }).getAttribute("href")).toBe(`https://sepolia.etherscan.io/tx/${hash}`);
  fireEvent.click(screen.getByRole("button", { name: "Check verification" }));
  await screen.findByText(/Not verified yet: Awaiting confirmations\./);
  expect(wallet.sendTransactionAsync).not.toHaveBeenCalled();
});

it("refuses to sign from another wallet, after the deadline, or for unsupported multi-step sequences", () => {
  vi.mocked(useAccount).mockReturnValue({ address: `0x${"2".repeat(40)}`, chainId: 11155111 } as unknown as ReturnType<typeof useAccount>);
  const view = render(<SignPreparedSwap state={prepared()} />);
  expect(screen.getByRole("alert").textContent).toMatch(/Connect the wallet that owns this investigation/);
  vi.mocked(useAccount).mockReturnValue({ address: owner, chainId: 11155111 } as unknown as ReturnType<typeof useAccount>);
  view.rerender(<SignPreparedSwap state={prepared({ transactions: [{ ...fixtureUnsignedTransaction, from: owner, deadline: "1" }] })} />);
  expect(screen.getByRole("alert").textContent).toMatch(/deadline has passed/);
  view.rerender(<SignPreparedSwap state={prepared({ transactions: [{ ...fixtureUnsignedTransaction, from: owner, actionType: "APPROVAL", deadline: future }, { ...fixtureUnsignedTransaction, from: owner, deadline: future }] })} />);
  expect(screen.getByRole("alert").textContent).toMatch(/approval or permit steps/);
  expect(screen.queryByRole("button")).toBeNull();
});

it("shows a MetaMask rejection without verifying or remembering anything", async () => {
  wallet.sendTransactionAsync.mockRejectedValueOnce(new Error("User rejected the request.\nDetails: ..."));
  const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
  render(<SignPreparedSwap state={prepared()} />);
  fireEvent.click(screen.getByRole("button", { name: "Sign swap in MetaMask" }));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("User rejected the request."));
  expect(fetch).not.toHaveBeenCalled();
  expect(window.localStorage.length).toBe(0);
});

it("renders nothing for Hedera intents or finished continuations", () => {
  const hedera = prepared({ intent: { ...fixtureLiveApprovedIntent, network: "hedera-testnet", chainId: 296, executionMode: "AGENT_AUTONOMOUS" } });
  expect(render(<SignPreparedSwap state={hedera} />).container.innerHTML).toBe("");
  expect(render(<SignPreparedSwap state={prepared({ status: "CONFIRMED" })} />).container.innerHTML).toBe("");
});
