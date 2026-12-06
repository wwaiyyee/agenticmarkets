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
import { runInvestigation } from "@/modules/ai/agents/investigation-graph";
import { loadLiveObservations, inspectHederaToken } from "@/modules/ai/live-observations";
import type { LiquidityIdentityDependencies } from "@/modules/ai/liquidity-identity";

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
    
    // Update state to INVESTIGATING
    await store.updateProgress(params.investigationId, params.userAddress, {
      state: "INVESTIGATING",
    });
    
    // Prepare instrument (handle HBAR wrapper)
    const wrapped = record.chainId === 296 && record.tokenAddress === "HBAR";
    const instrument = wrapped 
      ? { tokenSymbol: "WHBAR", tokenAddress: "0.0.15058", chainId: record.chainId }
      : { tokenSymbol: record.tokenSymbol, tokenAddress: record.tokenAddress, chainId: record.chainId };
    
    // Get provider facts for Hedera tokens (unused but available for future)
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
    const services = createServiceRegistry();
    const liquidityIdentity: LiquidityIdentityDependencies | undefined = services.ens
      ? { service: services.ens, parentName: config.ENS_PARENT_NAME }
      : undefined;
    
    // Run investigation through LangGraph
    const result = await runInvestigation(
      instrument.tokenSymbol,
      instrument.tokenAddress,
      instrument.chainId,
      {
        investigationId: params.investigationId,
        loadObservations: loadLiveObservations,
        liquidityIdentity,
        timeoutMs: 30_000, // 30 second timeout per agent
        now: Date.now,
      }
    );
    
    // Store completed investigation
    await store.complete(params.investigationId, params.userAddress, result);
    
  } catch (error) {
    // Store error state
    const errorMsg = error instanceof Error ? error.message : String(error);
    await store.fail(params.investigationId, params.userAddress, errorMsg);
    throw error;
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
  
  // Start execution (async, don't await)
  executeInvestigation({ investigationId, userAddress: params.userAddress }).catch(error => {
    console.error(`Investigation ${investigationId} failed:`, error);
  });
  
  return investigationId;
}
