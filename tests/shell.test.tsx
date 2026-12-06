import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AppShell } from "@/components/AppShell";
import { Providers } from "@/components/Providers";

vi.mock("next/navigation", () => ({ usePathname: () => "/history" }));
afterEach(cleanup);

it("keeps one wallet control in the shared header and marks the active page", async () => {
  render(<Providers><AppShell><p>Page content</p></AppShell></Providers>);
  const header = screen.getByRole("banner");
  expect(await within(header).findByRole("button", { name: "Connect Wallet" })).toBeTruthy();
  expect(screen.getAllByRole("button", { name: "Connect Wallet" })).toHaveLength(1);
  expect(screen.getByRole("link", { name: "History" }).getAttribute("aria-current")).toBe("page");
  expect(screen.getByRole("link", { name: "Investigation" }).getAttribute("href")).toBe("/");
  expect(screen.getByRole("link", { name: "Agents" }).getAttribute("href")).toBe("/agents");
  expect(screen.getByText("Page content")).toBeTruthy();
  expect(header.querySelector(".network-badge")).toBeNull();
  expect(within(header).getByRole("navigation").querySelector("svg")).toBeNull();
  expect(header.querySelector("img")?.getAttribute("src")).toBe("/Logo.svg");
});

it("renders the wallet entry in initial server HTML before wallet initialization", async () => {
  const { renderToString } = await import("react-dom/server");
  const html = renderToString(<Providers><AppShell><p>Initial content</p></AppShell></Providers>);
  expect(html).toContain("Connect Wallet</button>");
  expect(html).not.toContain('aria-hidden="true" style="opacity:0');
});
