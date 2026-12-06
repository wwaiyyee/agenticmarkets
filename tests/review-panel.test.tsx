import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { z } from "zod";
import { ReviewPanel, continuationInProgress } from "@/components/ReviewPanel";
import type { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";

vi.mock("wagmi", () => ({ useAccount: () => ({}), useSwitchChain: () => ({}), useSendTransaction: () => ({}) }));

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
  const details = screen.getByText("Technical details").closest("details");
  expect(details?.open).toBe(false);
  expect(details?.textContent).toContain(digest);
  fireEvent.click(screen.getByLabelText(/Allow a decision record on Hedera Testnet/));
  fireEvent.click(screen.getByLabelText(/Allow this test swap/));
  fireEvent.click(screen.getByRole("button", { name: "Approve review" }));
  await screen.findByText("Review saved. Checks are underway.");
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
  fireEvent.click(screen.getByLabelText(/Allow this test swap/));
  expect(screen.getByRole("note").textContent).toMatch(/also allow the Hedera decision record/);
  fireEvent.click(screen.getByRole("button", { name: "Decline trade" }));
  await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  const [, options] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(JSON.parse(options.body as string)).toMatchObject({ decision: "DECLINE", authorizeExecution: false });
});

it("explains a conflicting or changed result without refreshing as if it succeeded", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Result changed" }, { status: 409 })));
  const onChanged = vi.fn();
  render(<ReviewPanel state={completed} onChanged={onChanged} />);
  fireEvent.click(screen.getByRole("button", { name: "Approve review" }));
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
  expect(screen.queryByRole("button", { name: "Approve review" })).toBeNull();
  expect(screen.getByText("Trade cannot proceed")).toBeTruthy();
  expect(screen.getByRole("link", { name: "View decision on HashScan" }).getAttribute("href")).toBe("https://hashscan.io/testnet/topic/0.0.11750180");
  const audit = reviewed.continuation!.auditReceipt!;
  cleanup();
  render(<ReviewPanel state={{ ...reviewed, continuation: { ...reviewed.continuation!, auditReceipt: { ...audit, state: "SUBMITTED" } } }} />);
  expect(screen.queryByRole("link", { name: "View decision on HashScan" })).toBeNull();
  expect(screen.getByText(/state SUBMITTED/)).toBeTruthy();
  expect(screen.getByText("Deterministic policy did not approve execution.")).toBeTruthy();
  expect(continuationInProgress(reviewed)).toBe(false);
  expect(continuationInProgress({ continuation: { status: "QUEUED", updatedAt: "2026-12-06T10:00:00.000Z", reasons: [] } })).toBe(true);
});

it("renders nothing until the analysis is completed with a digest", () => {
  const { container } = render(<ReviewPanel state={{ investigationId: id, status: "RUNNING" } as State} />);
  expect(container.innerHTML).toBe("");
});

it("retries a queued review only after a click, with its saved digest and consents", async () => {
  const fetch = vi.fn(async () => Response.json({ queued: false }, { status: 202 }));
  vi.stubGlobal("fetch", fetch);
  const onChanged = vi.fn();
  const reviewedAt = "2026-12-06T10:00:00.000Z";
  const review = { resultDigest: digest, decision: "APPROVE", authorizeAudit: true, authorizeExecution: true } as const;
  const state: State = {
    ...completed,
    review: { ...review, reviewedAt },
    continuation: { status: "QUEUED", updatedAt: reviewedAt, reasons: [] },
  };
  const view = render(<ReviewPanel state={state} onChanged={onChanged} />);
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry checks" }));
  await screen.findByText("Review saved. Checks have not started.");
  const [url, options] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe(`/api/investigations/${id}/review`);
  expect(JSON.parse(options.body as string)).toEqual(review);
  expect(onChanged).toHaveBeenCalledOnce();
  view.rerender(<ReviewPanel state={{ ...state, continuation: { ...state.continuation!, status: "RUNNING" } }} />);
  expect(screen.queryByRole("button", { name: "Retry checks" })).toBeNull();
});
