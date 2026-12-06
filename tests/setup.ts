import { vi } from "vitest";

// Install before application imports: SDK initialization can happen before beforeEach.
// Individual tests may replace fetch with explicit test-only API responses.
vi.stubGlobal("fetch", vi.fn(async () => {
  throw new Error("External HTTP requests are disabled in unit tests");
}));

vi.mock("server-only", () => ({}));

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }),
});
