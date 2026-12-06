import "server-only";
import type { Collection, Document } from "mongodb";
import { createAuthHandlers } from "./auth";
import { loadServerConfig } from "./config";
import { COLLECTIONS, getCollection } from "./mongodb";
import { mongoRateLimiter } from "./rate-limit";
import { ReviewInputSchema } from "./investigation-review-schema";
import { TradeAnalysisRecordSchema } from "./trade-analysis-store";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { EvmAddressSchema, Sha256HexSchema } from "@/shared/schemas";

type Dependencies = {
  session?: (http: Request) => Promise<{ address: string } | null>;
  origin?: () => string | undefined;
  collection?: () => Promise<Collection<Document>>;
  limit?: (owner: string) => Promise<boolean>;
  dispatch: (id: string) => Promise<void>;
  now?: () => number;
};
export function createReviewHandler(deps: Dependencies) {
  return async (http: Request, id: string): Promise<Response> => {
    const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
    try {
      const origin = (deps.origin ?? (() => loadServerConfig().APP_ORIGIN))();
      if (!origin) return json({ error: "Application origin unavailable" }, 503);
      if (http.headers.get("origin") !== origin) return json({ error: "Origin mismatch" }, 403);
      const session = await (deps.session ?? (request => createAuthHandlers().getSessionFromRequest(request)))(http);
      if (!session) return json({ error: "Signed login required" }, 401);
      if (!Sha256HexSchema.safeParse(id).success) return json({ error: "Invalid investigation reference" }, 400);
      const owner = EvmAddressSchema.parse(session.address).toLowerCase();
      const raw = await http.text();
      if (raw.length > 1024) return json({ error: "Review too large" }, 413);
      let input: unknown;
      try { input = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400); }
      const parsed = ReviewInputSchema.safeParse(input);
      if (!parsed.success) return json({ error: "Review requires the saved result digest, approve/decline and explicit audit/execution consent" }, 400);
      const allowed = await (deps.limit ?? (async address => (await mongoRateLimiter.consume(`investigation-review:${address}`, 10, 60000, new Date())).allowed))(owner);
      if (!allowed) return json({ error: "Review rate limit reached" }, 429);
      const collection = await (deps.collection ?? (() => getCollection(COLLECTIONS.investigations)))();
      const filter = { kind: "READ_ONLY_TRADE_ANALYSIS_V1", investigationId: id, userAddress: owner };
      const row = await collection.findOne(filter);
      if (!row) return json({ error: "Investigation not found" }, 404);
      const record = TradeAnalysisRecordSchema.parse(row);
      if (record.investigationState !== "COMPLETED" || !record.result) return json({ error: "Read the completed agent reports before reviewing" }, 409);
      if (sha256Hex(canonicalizeJson(record.result)) !== parsed.data.resultDigest) return json({ error: "Result changed; reload and review its current digest" }, 409);
      const now = new Date((deps.now ?? Date.now)()).toISOString();
      const review = { ...parsed.data, reviewedAt: now };
      await collection.updateOne({ ...filter, review: { $exists: false }, investigationState: "COMPLETED" }, { $set: {
        review, continuation: { status: "QUEUED", updatedAt: now, reasons: [] },
        "progress.review": { status: "SUCCEEDED", updatedAt: now, detail: `${review.decision === "APPROVE" ? "Approved" : "Declined"} by the owner after reviewing this exact result.` },
      } }, { writeConcern: { w: "majority", j: true } });
      const stored = TradeAnalysisRecordSchema.parse(await collection.findOne(filter));
      if (!stored.review || canonicalizeJson({ ...stored.review, reviewedAt: now }) !== canonicalizeJson(review)) return json({ error: "This result already has a different immutable review" }, 409);
      try { await deps.dispatch(id); }
      catch { return json({ review: stored.review, queued: false, error: "Review saved. Continue to retry durable dispatch with the same review." }, 202); }
      return json({ review: stored.review, queued: true }, 202);
    } catch { return json({ error: "Review could not be saved. No execution was authorized by this response." }, 503); }
  };
}
