import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAuthHandlers } from "./auth";
import { COLLECTIONS, getCollection } from "./mongodb";
import { HistoryPageSchema, InvestigationSummarySchema, type HistoryPage } from "./history-schema";
import { EvmAddressSchema, UtcIsoTimestampSchema } from "@/shared/schemas";

const QuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).max(512).regex(/^[A-Za-z0-9_-]+$/).optional(),
}).strict();
const CursorSchema = z.object({ createdAt: UtcIsoTimestampSchema, investigationId: z.string().min(1).max(128) }).strict();
export type HistoryQuery = z.infer<typeof QuerySchema>;

function decodeCursor(cursor: string) {
  return CursorSchema.parse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
}

export async function listInvestigationHistory(owner: string, query: HistoryQuery): Promise<HistoryPage> {
  const userAddress = EvmAddressSchema.parse(owner).toLowerCase();
  const { limit, cursor } = QuerySchema.parse(query);
  const before = cursor ? decodeCursor(cursor) : null;
  const collection = await getCollection(COLLECTIONS.investigations);
  const records = await collection.find({
    userAddress,
    ...(before ? { $or: [
      { createdAt: { $lt: before.createdAt } },
      { createdAt: before.createdAt, investigationId: { $lt: before.investigationId } },
    ] } : {}),
  }, { projection: {
    _id: 0, investigationId: 1, network: 1, createdAt: 1,
    investigationState: 1, executionState: 1, predictionState: 1,
  } }).sort({ createdAt: -1, investigationId: -1 }).limit(limit + 1).toArray();
  const items = records.slice(0, limit).map(record => InvestigationSummarySchema.parse(record));
  const last = items.at(-1);
  const nextCursor = records.length > limit && last ? Buffer.from(JSON.stringify({
    createdAt: last.createdAt, investigationId: last.investigationId,
  })).toString("base64url") : null;
  return HistoryPageSchema.parse({ items, nextCursor });
}

type HistoryDependencies = {
  getSession?: (request: Request) => Promise<{ address: string } | null>;
  list?: typeof listInvestigationHistory;
};

export function createHistoryHandler(deps: HistoryDependencies = {}) {
  const getSession = deps.getSession ?? (request => createAuthHandlers().getSessionFromRequest(request));
  const list = deps.list ?? listInvestigationHistory;
  return async function GET(request: Request) {
    const respond = (body: unknown, status: number) => NextResponse.json(body, {
      status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
    });
    try {
      const session = await getSession(request);
      if (!session) return respond({ error: "Signed login required." }, 401);
      const parsed = QuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
      if (!parsed.success) return respond({ error: "Invalid history query." }, 400);
      if (parsed.data.cursor) {
        try { decodeCursor(parsed.data.cursor); } catch { return respond({ error: "Invalid history cursor." }, 400); }
      }
      return respond(HistoryPageSchema.parse(await list(session.address, parsed.data)), 200);
    } catch {
      return respond({ error: "Investigation history is unavailable." }, 503);
    }
  };
}
