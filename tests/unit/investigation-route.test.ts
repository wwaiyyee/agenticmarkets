import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/investigate/route";

describe("investigation availability gate", () => {
  it("fails closed without returning prototype findings", async () => {
    const response = await POST();
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({
      code: "INVESTIGATION_UNAVAILABLE",
      error: expect.stringContaining("network-verified evidence"),
    });
  });
});
