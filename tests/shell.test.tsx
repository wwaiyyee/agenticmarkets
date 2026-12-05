import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AppShell } from "@/components/AppShell";
import { Providers } from "@/components/Providers";

vi.mock("next/navigation", () => ({ usePathname: () => "/history" }));
afterEach(cleanup);

it("keeps one wallet control in the shared header and marks the active page", async () => {
  render(<Providers><AppShell><p>Page content</p></AppShell></Providers>);
  const header = screen.getByRole("banner");
  expect(await within(header).findByRole("button", { name: "Connect MetaMask" })).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "Connect MetaMask" })).toHaveLength(1);
  expect(screen.getByRole("link", { name: "History" }).getAttribute("aria-current")).toBe("page");
  expect(screen.getByRole("link", { name: "Investigate" }).getAttribute("href")).toBe("/");
  expect(screen.getByRole("link", { name: "Agents" }).getAttribute("href")).toBe("/agents");
  expect(screen.getByText("Page content")).toBeTruthy();
});
