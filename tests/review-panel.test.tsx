import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { z } from "zod";
import { ReviewPanel, continuationInProgress } from "@/components/ReviewPanel";
import type { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";

vi.mock("wagmi", () => ({ useAccount: () => ({}), useSwitchChain: () => ({}), useSendTransaction: () => ({}) }));
vi.mock("@/lib/fee-payment", () => ({ useFeeSchedule: () => ({ enabled: false }), payFee: vi.fn(), swapFee: () => 1n, walletErrorMessage: String }));

type State = z.infer<typeof TradeAnalysisStatusSchema>;
const id = "a".repeat(64), digest = "b".repeat(64);
// Test-only projection: the panel reads status, digest, review and continuation; the result body is opaque here.
const completed = { investigationId: id, status: "COMPLETED", resultDigest: digest, result: {} } as unknown as State;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("sends the saved digest and explicit consents to the review route, then refreshes", async () => {
  const fetch = vi.fn(async () => Response.json({ queued: true }, { status: 202 }));
  vi.stubGlobal("fetch", fetch);
  const onChanged = vi.fn();
  render(<ReviewPanel state={completed} onChanged={onChanged} />);
  fireEvent.click(screen.getByLabelText(/Record the final decision on Hedera Consensus Service/));
  fireEvent.click(screen.getByLabelText(/Allow the guarded swap/));
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  await screen.findByText("Review saved. The approval workflow is running.");
  const [url, options] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe(`/api/investigations/${id}/review`);
  expect(options.method).toBe("POST");
  expect(JSON.parse(options.body as string)).toEqual({ resultDigest: digest, decision: "APPROVE", authorizeAudit: true, authorizeExecution: true });
  expect(onChanged).toHaveBeenCalledOnce();
});

it("never sends execution consent with a decline", async () => {
  const fetch = vi.fn(async () => Response.json({ queued: true }, { status: 202 }));
  vi.stubGlobal("fetch", fetch);
  render(<ReviewPanel state={completed} />);
  fireEvent.click(screen.getByLabelText(/Allow the guarded swap/));
  expect(screen.getByRole("note").textContent).toMatch(/stays blocked unless you also allow the HCS audit/);
  fireEvent.click(screen.getByRole("button", { name: "Decline" }));
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  const [, options] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(JSON.parse(options.body as string)).toMatchObject({ decision: "DECLINE", authorizeExecution: false });
});

it("explains a conflicting or changed result without refreshing as if it succeeded", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Result changed" }, { status: 409 })));
  const onChanged = vi.fn();
  render(<ReviewPanel state={completed} onChanged={onChanged} />);
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/changed or already has a review/);
  expect(onChanged).not.toHaveBeenCalled();
});

it("shows the stored review, workflow status, HCS receipt and blocking reasons instead of the form", () => {
  const reviewed = { ...completed,
    review: { resultDigest: digest, decision: "APPROVE", authorizeAudit: true, authorizeExecution: true, reviewedAt: "2026-12-06T10:00:00.000Z" },
    continuation: { status: "INELIGIBLE", updatedAt: "2026-12-06T10:00:05.000Z", reasons: ["Deterministic policy did not approve execution."],
      auditReceipt: { eventId: `decision-finalized:${id}`, eventType: "DECISION_FINALIZED", topicId: "0.0.11750180", sequenceNumber: "42",
        consensusTimestamp: "1796531323.143863136", transactionId: "0.0.11749638@1796531318.000000001", messageHash: "c".repeat(64), state: "VERIFIED", provenance: "LIVE" } },
  } as unknown as State;
  render(<ReviewPanel state={reviewed} />);
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  expect(screen.getByText("Approval workflow: INELIGIBLE")).toBeTruthy();
  expect(screen.getByRole("link", { name: "0.0.11750180" }).getAttribute("href")).toBe("https://hashscan.io/testnet/topic/0.0.11750180");
  expect(screen.getByText("Deterministic policy did not approve execution.")).toBeTruthy();
  expect(continuationInProgress(reviewed)).toBe(false);
  expect(continuationInProgress({ continuation: { status: "QUEUED", updatedAt: "2026-12-06T10:00:00.000Z", reasons: [] } })).toBe(true);
});

it("renders nothing until the analysis is completed with a digest", () => {
  const { container } = render(<ReviewPanel state={{ investigationId: id, status: "RUNNING" } as State} />);
  expect(container.innerHTML).toBe("");
});
