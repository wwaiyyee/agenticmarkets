import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import DemoPage from "@/app/demo/page";

vi.mock("@/lib/wallet-session", () => ({ useWalletSession: () => ({ authenticated: false, walletReady: false, pending: false, error: null, signIn: vi.fn() }) }));

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("explains all six prototype stages without inventing live reports", () => {
  render(<DemoPage />);
  expect(screen.getAllByRole("button", { pressed: false })).toHaveLength(5);
  fireEvent.click(screen.getByRole("button", { name: /Simulation/ }));
  expect(screen.getByRole("heading", { name: "Simulation agent" })).toBeTruthy();
  expect(screen.getByText(/Scenario assumptions are analysis/)).toBeTruthy();
  expect(screen.queryByText("Ethereum Mainnet")).toBeNull();
});

it("reports a backend gate rather than a successful investigation", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 503 }));
  render(<DemoPage />);
  fireEvent.click(screen.getByRole("button", { name: "Check availability" }));
  expect((await screen.findByRole("status")).textContent).toContain("HTTP 503");
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("exposes the exact benefit question and filters the fixed catalog", () => {
  render(<DemoPage />);
  expect(screen.getByText("can the user get the benefit more that they paid")).toBeTruthy();
  expect(screen.getByText("100 of 100 questions")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Category"), { target: { value: "gas" } });
  expect(screen.getByText("10 of 100 questions")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Find a question"), { target: { value: "unmatched filter" } });
  expect(screen.getByText("No questions match this filter.")).toBeTruthy();
});
