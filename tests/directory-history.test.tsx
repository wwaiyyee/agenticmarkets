import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import AgentsPage from "@/app/agents/page";
import { HistoryWorkspace } from "@/components/HistoryWorkspace";
import { Providers } from "@/components/Providers";

afterEach(cleanup);

it("shows planned roles with unavailable identities and scores", () => {
  render(<AgentsPage />);
  const table = screen.getByRole("table");
  expect(within(table).getAllByRole("row")).toHaveLength(7);
  expect(within(table).getAllByText("Unavailable")).toHaveLength(12);
  expect(screen.getByText("Live ENS roster unavailable.")).toBeTruthy();
  expect(within(table).queryByText(/verified/i)).toBeNull();
});

it("gates private history on signed login rather than fabricating an empty result", () => {
  render(<Providers><HistoryWorkspace /></Providers>);
  expect(screen.getByRole("heading", { name: "Sign in to view your history" })).toBeTruthy();
  expect(screen.getByText(/Private history requires signed login/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Sign in with wallet" }).hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("textbox", { name: "Search history" }).hasAttribute("disabled")).toBe(true);
});
