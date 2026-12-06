import { cleanup, fireEvent, render, screen, act } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NavbarLink } from "@/components/NavbarLink";

afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("keeps the accessible route stable while hover letters swap, then settles", () => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  render(<NavbarLink href="/history" label="History" active />);
  const link = screen.getByRole("link", { name: "History" });
  fireEvent.mouseEnter(link);
  act(() => { vi.advanceTimersByTime(90); });
  expect(link.getAttribute("href")).toBe("/history");
  expect(link.getAttribute("aria-current")).toBe("page");
  expect(screen.getByRole("link", { name: "History" })).toBe(link);
  act(() => { vi.advanceTimersByTime(300); });
  expect(link.querySelector(".nav-label-animation")?.textContent).toBe("History");
  expect(vi.getTimerCount()).toBe(0);
  fireEvent.focus(link);
  fireEvent.blur(link);
  expect(vi.getTimerCount()).toBe(0);
});

it("does not animate when reduced motion is requested", () => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  render(<NavbarLink href="/agents" label="Agents" active={false} />);
  const interval = vi.spyOn(globalThis, "setInterval");
  fireEvent.mouseEnter(screen.getByRole("link", { name: "Agents" }));
  expect(interval).not.toHaveBeenCalled();
  expect(screen.getByText("Agents", { selector: ".nav-label-animation" })).toBeTruthy();
});
