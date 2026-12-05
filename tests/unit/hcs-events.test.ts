import { describe, expect, it } from "vitest";
import { decodeHcsEvent, encodeHcsEvent, HCS_EVENT_MAX_BYTES } from "@/modules/web3/hedera/events";

const digest = "a".repeat(64);
const base = { eventType: "PREDICTION_COMMITTED" as const, eventId: "prediction-committed:pred-1", predictionId: "pred-1", investigationId: "inv-1", digest };

describe("HCS event v1 encoding", () => {
  it("produces stable canonical JSON independent of key order", () => {
    const a = encodeHcsEvent(base);
    const b = encodeHcsEvent({ digest, predictionId: "pred-1", investigationId: "inv-1", eventId: base.eventId, eventType: base.eventType });
    expect(a.message).toBe(b.message);
    expect(a.messageHash).toBe(b.messageHash);
    expect(a.message.startsWith('{"digest":')).toBe(true);
    expect(decodeHcsEvent(a.message)).toEqual(a.event);
  });

  it.each([
    { digest: "A".repeat(64) },
    { digest: "a".repeat(63) },
    { eventType: "SWAP_ANYTHING" },
    { eventId: "" },
    { eventId: "has space" },
    { eventId: "x".repeat(129) },
    { agent: "Market.Aura.eth" },
    { refs: ["a", "b", "c", "d", "e"] },
  ])("rejects invalid field %j", patch => {
    expect(() => encodeHcsEvent({ ...base, ...patch } as typeof base)).toThrow("Invalid HCS event");
  });

  it("rejects private or unknown fields", () => {
    expect(() => encodeHcsEvent({ ...base, salt: "b".repeat(64) } as typeof base)).toThrow("Invalid HCS event");
    expect(() => encodeHcsEvent({ ...base, signedPrediction: {} } as typeof base)).toThrow("Invalid HCS event");
  });

  it("refuses events that would need more than one chunk", () => {
    const oversized = {
      ...base, eventId: "e".repeat(128), investigationId: "i".repeat(128), predictionId: "p".repeat(128),
      agent: "a".repeat(255), refs: ["r".repeat(128), "s".repeat(128), "t".repeat(128), "u".repeat(128)],
    };
    expect(() => encodeHcsEvent(oversized)).toThrow("exceeds one chunk");
    const typical = encodeHcsEvent({ ...base, agent: "market.aura-agents.eth", refs: ["decision-finalized:inv-1"] });
    expect(Buffer.byteLength(typical.message)).toBeLessThan(HCS_EVENT_MAX_BYTES);
  });

  it("rejects non-canonical or altered observed messages", () => {
    const { message } = encodeHcsEvent(base);
    expect(() => decodeHcsEvent(` ${message}`)).toThrow();
    expect(() => decodeHcsEvent(message.replace('"version":1', '"version":2'))).toThrow();
    expect(() => decodeHcsEvent(JSON.stringify(JSON.parse(message), null, 1))).toThrow();
    expect(() => decodeHcsEvent("not json")).toThrow("not JSON");
  });
});
