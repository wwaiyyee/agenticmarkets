import "server-only";
import { NextResponse } from "next/server";
import { createAuthHandlers } from "./auth";
import { loadServerConfig } from "./config";
import { createServiceRegistry } from "./services";
import type { LiquidityIdentityDependencies } from "@/modules/ai/liquidity-identity";
import { mongoRateLimiter } from "./rate-limit";
import { AnalysisRequestSchema } from "@/modules/ai/evidence";
import { runInvestigation } from "@/modules/ai/agents/investigation-graph";
import { inspectHederaToken, loadLiveObservations } from "@/modules/ai/live-observations";

type Dependencies = {
  origin?: () => string | undefined;
  session?: (request: Request) => Promise<{ address: string } | null>;
  limit?: (address: string) => Promise<boolean>;
  run?: typeof runInvestigation;
  liquidityIdentity?: () => LiquidityIdentityDependencies;
};
export function createInvestigationHandler(deps: Dependencies = {}) {
  return async (request: Request) => {
    const reply = (body: unknown, status: number) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
    try {
      const origin = (deps.origin ?? (() => loadServerConfig().APP_ORIGIN))();
      if (!origin) return reply({ error: "Application origin is not configured." }, 503);
      if (request.headers.get("origin") !== origin) return reply({ error: "Origin mismatch." }, 403);
      const session = await (deps.session ?? (req => createAuthHandlers().getSessionFromRequest(req)))(request);
      if (!session) return reply({ error: "Sign in with your wallet before running agents." }, 401);
      if (Number(request.headers.get("content-length") ?? 0) > 2048) return reply({ error: "Request too large." }, 413);
      const body = await request.text();
      if (body.length > 2048) return reply({ error: "Request too large." }, 413);
      let parsed;
      try { parsed = AnalysisRequestSchema.safeParse(JSON.parse(body)); } catch { return reply({ error: "Invalid JSON." }, 400); }
      if (!parsed.success) return reply({ error: "Enter a valid testnet token and network." }, 400);
      const allowed = await (deps.limit ?? (async address => (await mongoRateLimiter.consume(`analysis:${address.toLowerCase()}`, 5, 60000, new Date())).allowed))(session.address);
      if (!allowed) return reply({ error: "Analysis rate limit reached. Try again in a minute." }, 429);
      // A native-HBAR request uses explicit wrapped-market context. Never bind
      // WHBAR observations to native HBAR or treat the wrapper as an execution allowlist.
      const wrapped = parsed.data.chainId === 296 && parsed.data.tokenAddress === "HBAR";
      const instrument = wrapped ? { ...parsed.data, tokenSymbol: "WHBAR", tokenAddress: "0.0.15058" } : parsed.data;
      const providerFacts = parsed.data.chainId === 296 ? await inspectHederaToken(parsed.data).catch(() => ({ status: "UNAVAILABLE", reason: "Testnet Mirror Node unavailable." })) : null;
      const liquidityIdentity = (deps.liquidityIdentity ?? (() => ({ service: createServiceRegistry().ens, parentName: loadServerConfig().ENS_PARENT_NAME })))();
      const result = await (deps.run ?? runInvestigation)(instrument.tokenSymbol, instrument.tokenAddress, instrument.chainId, { loadObservations: loadLiveObservations, liquidityIdentity });
      // Public source code need not be duplicated into the browser response.
      const { observations: _observations, ...analysis } = result;
      void _observations;
      return reply({ ...analysis, instrument: { name: instrument.tokenSymbol, tokenId: instrument.tokenAddress, network: instrument.chainId === 296 ? "Hedera Testnet" : "Ethereum Sepolia", note: wrapped ? "Requested native HBAR; analysis explicitly uses wrapped HBAR 0.0.15058. This is not a native HBAR swap quote." : "Token-level analysis; not an execution quote." }, chartHistory: result.priceHistory ?? [], providerFacts, mode: result.liquidityIdentity?.status === "VERIFIED" ? "READ_ONLY_LIQUIDITY_SIGNED" : "READ_ONLY_UNSIGNED", providerCoverage: { security: Boolean(result.observations?.security), market: Boolean(result.observations?.market), liquidity: Boolean(result.observations?.liquidity), stressEconomics: Boolean(result.observations?.stress) } }, 200);
    } catch { return reply({ error: "Analysis service unavailable. Check authentication, database and provider connectivity." }, 503); }
  };
}
