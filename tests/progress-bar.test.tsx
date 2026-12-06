import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ProgressBar } from "@/components/ProgressBar";
afterEach(cleanup);
it("does not invent completion for unknown work", () => {
  render(<ProgressBar label="Starting analysis" />);
  expect(screen.getByRole("progressbar").hasAttribute("aria-valuenow")).toBe(false);
  expect(screen.queryByText(/%/)).toBeNull();
});
it("reports recorded work and clamps the visual and accessible value consistently", () => {
  const { rerender } = render(<ProgressBar label="Recorded stages" value={4} max={8} />);
  expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("4");
  expect(screen.getByText("50%")).toBeTruthy();
  rerender(<ProgressBar label="Recorded stages" value={10} max={8} />);
  expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("8");
  expect(screen.getByText("100%")).toBeTruthy();
});
