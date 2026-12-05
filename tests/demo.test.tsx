import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import DemoPage from "@/app/demo/page";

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
