import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { InvestigationWorkspace } from "@/components/InvestigationWorkspace";
import { Providers } from "@/components/Providers";

afterEach(cleanup);

it("keeps investigation disabled while allowing an honest local trade draft", () => {
  render(<Providers><InvestigationWorkspace /></Providers>);
  const amount = screen.getByLabelText("Amount") as HTMLInputElement;
  fireEvent.change(amount, { target: { value: "1.25" } });
  expect(amount.value).toBe("1.25");
  expect(screen.getByRole("button", { name: "Investigate trade" }).hasAttribute("disabled")).toBe(true);
  expect(screen.getByText("Connect MetaMask on Hedera Testnet to begin.")).toBeTruthy();
  expect(screen.getByText("Not eligible")).toBeTruthy();
  expect(screen.getByText("Not committed")).toBeTruthy();
});

it("clears token and amount drafts when changing the execution network", () => {
  render(<Providers><InvestigationWorkspace /></Providers>);
  fireEvent.change(screen.getByLabelText("To token"), { target: { value: "0x1111111111111111111111111111111111111111" } });
  fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "4" } });
  fireEvent.click(screen.getByRole("button", { name: "Project agent" }));
  expect((screen.getByLabelText("To token") as HTMLInputElement).value).toBe("");
  expect((screen.getByLabelText("Amount") as HTMLInputElement).value).toBe("");
  expect((screen.getByLabelText("From token") as HTMLInputElement).value).toBe("HBAR");
  expect(screen.getByText("Hedera Testnet")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Investigate trade" }).hasAttribute("disabled")).toBe(true);
});

it("switches results views without inventing findings or audit evidence", () => {
  render(<Providers><InvestigationWorkspace /></Providers>);
  expect(screen.getAllByText("Not started")).toHaveLength(6);
  fireEvent.click(screen.getByRole("button", { name: "Evidence" }));
  expect(screen.getByText("No evidence collected")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Audit trail" }));
  expect(screen.getByText("No audit records yet")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Agent review" }));
  expect(screen.getAllByText("Not started")).toHaveLength(6);
});
