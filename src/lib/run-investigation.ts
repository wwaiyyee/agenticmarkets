/**
 * Run Investigation - Execute LangGraph agents and persist progress
 *
 * This orchestrates the complete investigation flow:
 * 1. Load investigation request from MongoDB
 * 2. Run all 6 agents through LangGraph
 * 3. Update progress after each stage
 * 4. Store final results
 */

import "server-only";
import { COLLECTIONS, getCollection } from "./mongodb";
import { loadServerConfig } from "./config";
import { createServiceRegistry } from "./services";
import { createInvestigationStore } from "./investigation-store";
import { createProgressReporter, createProgressUpdate, PROGRESS_MESSAGES } from "./investigation-progress-reporter";
import { runInvestigation } from "@/modules/ai/agents/investigation-graph";
import { loadLiveObservations, inspectHederaToken } from "@/modules/ai/live-observations";
import type { LiquidityIdentityDependencies } from "@/modules/ai/liquidity-identity";
import { buildFinalInvestigationReport } from "@/modules/ai/reports/final-report";
import { evaluateEconomicBenefit } from "@/modules/ai/economics/profitability";

export interface RunInvestigationParams {
  investigationId: string;
  userAddress: string;
}

/**
 * Execute investigation workflow
 * Runs all agents, persists progress, handles errors
 */
export async function executeInvestigation(params: RunInvestigationParams): Promise<void> {
  const config = loadServerConfig();
  const collection = await getCollection(COLLECTIONS.investigations);
  const store = createInvestigationStore(collection);
  const progress = createProgressReporter(params.investigationId, params.userAddress, store);

  try {
    // Load investigation request
    const record = await store.load(params.investigationId, params.userAddress);
    if (!record) {
      throw new Error("Investigation not found");
    }

    if (record.state !== "CREATED") {
      // Already running or completed
      return;
    }

    // Step 1: Update state to DISCOVERING
    await store.updateProgress(params.investigationId, params.userAddress, {
      state: "DISCOVERING",
    });
    await progress("discover_ens", createProgressUpdate("RUNNING", PROGRESS_MESSAGES.discover_ens.running));

    // Step 2: Discover ENS agents
    const services = createServiceRegistry();
    const rawAgentIdentities = await services.ens.discoverAgents().catch(() => []);

    // Map to store format
    const agentIdentities = rawAgentIdentities.map(agent => ({
      name: agent.ensName,
      role: agent.role,
      signingAddress: agent.signingAddress,
      capabilities: agent.capabilities,
      version: agent.version,
    }));

    if (agentIdentities.length === 6) {
      await store.storeAgentIdentities(params.investigationId, params.userAddress, agentIdentities);
      await progress("discover_ens", createProgressUpdate("SUCCEEDED", PROGRESS_MESSAGES.discover_ens.succeeded));
    } else {
      await progress("discover_ens", createProgressUpdate("PARTIAL", `${agentIdentities.length}/6 identities resolved; unmatched identities remain unavailable.`));
    }

    // Step 3: Collect market snapshot
    await progress("snapshot", createProgressUpdate("RUNNING", PROGRESS_MESSAGES.snapshot.running));

    // Prepare instrument (handle HBAR wrapper)
    const wrapped = record.chainId === 296 && record.tokenAddress === "HBAR";
    const instrument = wrapped
      ? { tokenSymbol: "WHBAR", tokenAddress: "0.0.15058", chainId: record.chainId }
      : { tokenSymbol: record.tokenSymbol, tokenAddress: record.tokenAddress, chainId: record.chainId };

    // Get provider facts for Hedera tokens
    if (record.chainId === 296) {
      try {
        await inspectHederaToken({
          tokenSymbol: record.tokenSymbol,
          tokenAddress: record.tokenAddress,
          chainId: record.chainId,
        });
      } catch {
        // Provider facts are optional
      }
    }



    // Prepare liquidity identity (ENS signing)
    const liquidityIdentity: LiquidityIdentityDependencies | undefined = services.ens
      ? { service: services.ens, parentName: config.ENS_PARENT_NAME }
      : undefined;

    // Step 4-15: Run investigation through LangGraph with progress tracking
    const result = await runInvestigation(
      instrument.tokenSymbol,
      instrument.tokenAddress,
      instrument.chainId,
      {
        investigationId: params.investigationId,
        loadObservations: async (request, signal) => {
          const observations = await loadLiveObservations(request, signal);
          await progress("snapshot", createProgressUpdate(Object.keys(observations).length ? "PARTIAL" : "FAILED", `${Object.keys(observations).length} provider observation groups returned; each is validated before use.`));
          return observations;
        },
        liquidityIdentity,
        reportIdentity: { service: services.ens, parentName: config.ENS_PARENT_NAME },
        onTopology: topology => store.saveTopology(params.investigationId, params.userAddress, topology),
        onDecision: policy => store.updateProgress(params.investigationId, params.userAddress, { policy }),
        onReports: reports => store.saveReports(params.investigationId, params.userAddress, reports),
        agentIdentities: rawAgentIdentities, // Pass raw format to LangGraph
        onProgress: progress, // Pass progress reporter to agents
        onEvent: async event => {
          await store.appendEvent(params.investigationId, params.userAddress, event);
        },
        timeoutMs: 30_000, // 30 second timeout per agent
        now: Date.now,
      }
    );

    await progress("audit", { status: "WAITING", updatedAt: new Date().toISOString(), detail: "Final policy is available locally. Verified HCS decision anchoring is not integrated; execution stays blocked." });

    // Calculate economic benefit
    const economicAnalysis = evaluateEconomicBenefit({
      valuationCurrency: "USD_MICROS",
      usageMetrics: result.usageMetrics,
    });

    // Build final report
    const finalReport = buildFinalInvestigationReport({
      investigationId: params.investigationId,
      result,
      agentRoster: rawAgentIdentities,
      economicAnalysis,
    });

    // Store completed investigation
    await store.complete(params.investigationId, params.userAddress, result, finalReport);
    await progress("complete", createProgressUpdate("SUCCEEDED", "Investigation report stored. Review outstanding evidence, signature and HCS gates before any Web3 operation."));

  } catch {
    // Store error state
    await store.fail(params.investigationId, params.userAddress, "Investigation worker failed. Stored evidence remains available for review.");
    throw new Error("Investigation worker unavailable");
  }
}

/**
 * Create investigation and start execution
 */
export async function createAndRunInvestigation(params: {
  userAddress: string;
  tokenSymbol: string;
  tokenAddress: string;
  chainId: number;
}): Promise<string> {
  const collection = await getCollection(COLLECTIONS.investigations);
  const store = createInvestigationStore(collection);

  // Create investigation record
  const investigationId = await store.create({
    userAddress: params.userAddress,
    tokenSymbol: params.tokenSymbol,
    tokenAddress: params.tokenAddress,
    chainId: params.chainId,
  });

  // Await durable admission; never abandon a promise when the request ends.
  const { dispatchInvestigation } = await import("./investigation-dispatch");
  await dispatchInvestigation(investigationId);

  return investigationId;
}
