import "server-only";
import type { Collection, Document } from "mongodb";
import { z } from "zod";
import { createAuthHandlers } from "./auth";
import { loadServerConfig } from "./config";
import { COLLECTIONS, getCollection } from "./mongodb";
import { mongoRateLimiter } from "./rate-limit";
import { createServiceRegistry } from "./services";
import { TradeAnalysisRecordSchema } from "./trade-analysis-store";
import { EvmAddressSchema, Sha256HexSchema } from "@/shared/schemas";
import type { ExecutionReceipt } from "@/shared/types";
import type { Web3Service } from "@/shared/interfaces";

const BodySchema = z.object({ transactionHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) }).strict();

type Dependencies = {
  session?: (http: Request) => Promise<{ address: string } | null>;
  origin?: () => string | undefined;
  collection?: () => Promise<Collection<Document>>;
  limit?: (owner: string) => Promise<boolean>;
  web3?: () => Pick<Web3Service, "verifyTransaction">;
  now?: () => number;
};

/**
 * Owner-only verification of the MetaMask transaction for a PREPARED Sepolia intent. The Web3
 * lane checks the hash against the stored prepared calldata, router, sender, recipient, tokens
 * and minOut. Only a verified CONFIRMED receipt, or a REVERTED receipt of that exact prepared
 * transaction, changes the stored state; anything uncertain or unrelated leaves it untouched.
 */
export function createUserSwapVerificationHandler(deps: Dependencies = {}) {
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
      if (raw.length > 512) return json({ error: "Request too large" }, 413);
      let input: unknown;
      try { input = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400); }
      const parsed = BodySchema.safeParse(input);
      if (!parsed.success) return json({ error: "A Sepolia transaction hash is required" }, 400);
      const txHash = parsed.data.transactionHash.toLowerCase();
      const allowed = await (deps.limit ?? (async address => (await mongoRateLimiter.consume(`swap-verify:${address}`, 20, 60000, new Date())).allowed))(owner);
      if (!allowed) return json({ error: "Verification rate limit reached" }, 429);

      const collection = await (deps.collection ?? (() => getCollection(COLLECTIONS.investigations)))();
      const filter = { kind: "READ_ONLY_TRADE_ANALYSIS_V1", investigationId: id, userAddress: owner };
      const row = await collection.findOne(filter, { readConcern: { level: "majority" }, readPreference: "primary" });
      if (!row) return json({ error: "Investigation not found" }, 404);
      const continuation = TradeAnalysisRecordSchema.parse(row).continuation;
      const intent = continuation?.intent;
      if (!continuation || !intent || intent.network !== "ethereum-sepolia" || intent.executionMode !== "USER_SIGNED") {
        return json({ error: "No prepared user-signed Sepolia swap exists for this investigation" }, 409);
      }
      if (continuation.status === "CONFIRMED" || continuation.status === "FAILED") {
        if (continuation.receipt?.transactionRef === txHash) return json({ receipt: continuation.receipt, status: continuation.status });
        return json({ error: "This intent already has a final receipt for a different transaction" }, 409);
      }
      if (continuation.status !== "PREPARED" && continuation.status !== "UNKNOWN") {
        return json({ error: "This investigation is not waiting for a signed swap" }, 409);
      }

      const receipt: ExecutionReceipt = await (deps.web3 ?? (() => createServiceRegistry().web3))().verifyTransaction("ethereum-sepolia", txHash, intent.intentId);
      const final = receipt.status === "CONFIRMED" && receipt.verified ? "CONFIRMED" : receipt.status === "REVERTED" ? "FAILED" : null;
      if (!final || receipt.intentId !== intent.intentId || receipt.transactionRef !== txHash) {
        return json({ status: "PENDING", receipt: { status: receipt.status, verified: false, reason: receipt.failureReason ?? "Not verified yet" } }, 202);
      }
      const updatedAt = new Date((deps.now ?? Date.now)()).toISOString();
      const saved = await collection.updateOne(
        { ...filter, "continuation.intent.intentId": intent.intentId, "continuation.status": { $in: ["PREPARED", "UNKNOWN"] } },
        { $set: { "continuation.status": final, "continuation.receipt": receipt, "continuation.updatedAt": updatedAt, executionState: final,
          "progress.execution": { status: final === "CONFIRMED" ? "SUCCEEDED" : "FAILED", updatedAt, detail: `User-signed Sepolia swap ${receipt.status} and checked against the prepared transaction.` } } },
        { writeConcern: { w: "majority", j: true } },
      );
      if (saved.matchedCount !== 1) return json({ error: "The intent state changed; reload before verifying again" }, 409);
      return json({ receipt, status: final });
    } catch { return json({ error: "Verification unavailable. Nothing was changed." }, 503); }
  };
}
