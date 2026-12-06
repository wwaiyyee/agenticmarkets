/** Opt-in real MongoDB + quote + graph + ENS check. No wallet login, HCS submission or swap. */
import { loadEnvConfig } from "@next/env";
import { randomUUID } from "node:crypto";
import { canonicalizeJson, sha256Hex } from "../../src/shared/canonical";
import { EvmAddressSchema, TradeRequestSchema } from "../../src/shared/schemas";
import { COLLECTIONS, getCollection, getMongoClient } from "../../src/lib/mongodb";
import { createTradeAnalysisStore } from "../../src/lib/trade-analysis-store";
import { TradeAnalysisInputSchema } from "../../src/lib/trade-analysis-schema";
import { analyzeStoredTrade } from "../../src/lib/trade-analysis";
import { createServiceRegistry } from "../../src/lib/services";
import type { MongoClient } from "mongodb";
import { ZodError } from "zod";

async function main() {
  loadEnvConfig(process.cwd());
  if (process.env.AURA_LIVE_BACKEND_ANALYSIS !== "1") throw new Error("NOT RUN: set AURA_LIVE_BACKEND_ANALYSIS=1 to opt into a real stored read-only analysis.");
  const ownerArg = process.argv.indexOf("--owner");
  const owner = EvmAddressSchema.safeParse(ownerArg < 0 ? undefined : process.argv[ownerArg + 1]);
  if (!owner.success) throw new Error("NOT RUN: provide --owner followed by your public wallet address, never a private key.");
  const userAddress = owner.data.toLowerCase();
  const sepolia = process.argv.includes("--sepolia");
  const input = TradeAnalysisInputSchema.parse({ network: sepolia ? "ethereum-sepolia" : "hedera-testnet", tokenSymbol: sepolia ? "USDC" : "SAUCE",
    tokenOut: sepolia ? "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238" : "0.0.1183558", amountIn: sepolia ? "1000000000000000" : "100000000", slippageBps: 100 });
  const investigationId = sha256Hex(canonicalizeJson({ domain: "backend-smoke/v1", owner: userAddress, key: randomUUID() }));
  const createdAt = new Date().toISOString();
  const request = TradeRequestSchema.parse({ investigationId, userAddress, network: input.network, executionMode: sepolia ? "USER_SIGNED" : "AGENT_AUTONOMOUS",
    tokenIn: sepolia ? "0x0000000000000000000000000000000000000000" : "HBAR", tokenOut: input.tokenOut, amountIn: input.amountIn, slippageBps: input.slippageBps, createdAt, schemaVersion: "1.0.0" });
  let stage = "database connection", client: MongoClient | undefined;
  try {
    client = await getMongoClient();
    stage = "collection/index initialization";
    const store = createTradeAnalysisStore(await getCollection(COLLECTIONS.investigations));
    stage = "request persistence";
    const { record } = await store.claim({ kind: "READ_ONLY_TRADE_ANALYSIS_V1", investigationId, userAddress, network: input.network, createdAt,
      input, request, inputHash: sha256Hex(canonicalizeJson(input)), investigationState: "INVESTIGATING", executionState: "NOT_REQUESTED", predictionState: "PRIVATE_PENDING",
      leaseExpiresAt: new Date(Date.now() + 180000).toISOString() });
    stage = "Web3 quote, agent and ENS analysis";
    const durable = process.argv.includes("--durable");
    let result;
    if (durable) {
      stage = "durable workflow dispatch/resume";
      process.env.WORKFLOW_LOCAL_DATA_DIR ??= ".workflow-data";
      process.env.WORKFLOW_LOCAL_BASE_URL ??= "http://localhost:3000";
      const { start } = await import("workflow/api");
      const run = await start({ workflowId: "workflow//./src/workflows/trade-analysis//tradeAnalysisWorkflow" }, [investigationId], { hook: { token: `read-only-analysis:${investigationId}`, minRetention: "30 days" } });
      console.log(JSON.stringify({ stage, runId: run.runId, investigationId }));
      await run.returnValue;
      result = (await store.get(investigationId, userAddress))?.result;
      if (!result) throw new Error("FAIL: durable workflow did not persist an analysis result.");
    } else result = await analyzeStoredTrade(record);
    stage = "result persistence";
    if (!durable) await store.complete(investigationId, userAddress, result);
    stage = "owner-scoped result read";
    const persisted = await store.get(investigationId, userAddress);
    const quote = result.trade.quoteResult;
    const proof = result.analysis.liquidityIdentity;
    if (quote.status !== "AVAILABLE" || proof?.status !== "VERIFIED" || !persisted?.result) {
      console.log(JSON.stringify({ status: "FAIL", investigationId, quoteStatus: quote.status, attribution: proof?.status ?? "UNAVAILABLE", completedStages: result.analysis.completedStages }));
      throw new Error("FAIL: the actual stored analysis has missing quote or attribution evidence.");
    }
    stage = "final signature/tamper checks";
    const { ens } = createServiceRegistry();
    const identity = proof.signedReport.report.identitySnapshot;
    const verified = await ens.verifySignature(proof.signedReport, identity);
    const changed = structuredClone(proof.signedReport); changed.report.summary += " changed";
    const tamperedVerified = await ens.verifySignature(changed, identity);
    if (!verified || tamperedVerified || proof.signedReport.report.investigationId !== investigationId || persisted.investigationState !== "COMPLETED") throw new Error("FAIL: signature, tamper or persistence binding check failed.");
    console.log(JSON.stringify({ status: "PASS", scope: durable ? "Real durable workflow plus stored backend; wallet HTTP authentication tested separately" : "Real stored backend worker; HTTP wallet authentication is tested separately", investigationId,
      ownerScopedResultUrl: `/api/investigations/${investigationId}`, network: input.network, tokenOut: input.tokenOut, amountInRaw: input.amountIn,
      quote: { quoteId: quote.quote.quoteId, expectedOutRaw: quote.quote.expectedOut, minOutRaw: quote.quote.minOut, priceImpactBps: quote.quote.priceImpactBps, expiresAt: quote.quote.expiresAt },
      resolvedIdentities: result.trade.roster.length, completedStages: result.analysis.completedStages,
      reports: ["market", "security", "liquidity", "redteam", "simulation", "decision"].map(role => ({ role, status: result.analysis[`${role}Report` as "marketReport"].status })),
      liquidityReportHash: proof.signedReport.reportHash, verified, tamperedVerified, persisted: true,
      stress: result.analysis.stressResults?.validation, economicDecision: result.trade.economicDecision, executionAuthorized: false }, null, 2));
  } catch (error) {
    const name = error instanceof Error && /^[A-Za-z0-9_]+$/.test(error.name) ? error.name : "unavailable";
    const code = typeof error === "object" && error !== null && "code" in error && typeof error.code === "number" ? error.code : null;
    console.log(JSON.stringify({ stage, errorClass: name, ...(code === null ? {} : { errorCode: code }) }));
    if (error instanceof ZodError) console.log(JSON.stringify({ validation: error.issues.map(issue => ({ path: issue.path.join("."), code: issue.code })) }));
    throw error;
  } finally { await client?.close(); }
}
main().catch(error => {
  console.error(error instanceof Error && /^(NOT RUN:|FAIL:)/.test(error.message) ? error.message : "FAIL: backend provider/configuration/storage check unavailable; private details withheld.");
  process.exitCode = 1;
});
