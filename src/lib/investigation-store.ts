/**
 * Investigation Store - Persists investigation requests and agent progress
 * 
 * Flow:
 * 1. User submits trade → Create investigation record
 * 2. Run LangGraph agents → Update progress after each stage
 * 3. User reviews → Load persisted investigation
 * 4. User approves → Update with approval, trigger execution
 */

import "server-only";
import { randomUUID } from "node:crypto";
import type { Collection } from "mongodb";
import { z } from "zod";
import type { InvestigationResult } from "@/modules/ai/agents/investigation-graph";
import type { PolicyDecision } from "@/modules/ai/policy";
import type { AgentReport } from "@/shared/types";

export const InvestigationStateSchema = z.enum([
  "CREATED",
  "DISCOVERING",
  "INVESTIGATING", 
  "COMMITTING",
  "REVIEWING",
  "SIMULATING",
  "DECIDING",
  "COMPLETED",
  "ERROR",
]);

export type InvestigationState = z.infer<typeof InvestigationStateSchema>;

export interface InvestigationRecord {
  investigationId: string;
  kind: "INVESTIGATION_V1";
  userAddress: string;
  
  // Request
  tokenSymbol: string;
  tokenAddress: string;
  chainId: number;
  
  // State
  state: InvestigationState;
  createdAt: string;
  updatedAt: string;
  
  // Agent results (populated as they complete)
  marketReport?: AgentReport;
  securityReport?: AgentReport;
  liquidityReport?: AgentReport;
  redteamReport?: AgentReport;
  simulationReport?: AgentReport;
  decisionReport?: AgentReport;
  
  // Policy decision
  policy?: PolicyDecision;
  
  // Completed stages
  completedStages: string[];
  errors: string[];
  
  // Approval tracking
  userApprovedAt?: string;
  userRejectedAt?: string;
  approvalNotes?: string;
}

export interface CreateInvestigationParams {
  userAddress: string;
  tokenSymbol: string;
  tokenAddress: string;
  chainId: number;
}

export interface UpdateProgressParams {
  marketReport?: AgentReport;
  securityReport?: AgentReport;
  liquidityReport?: AgentReport;
  redteamReport?: AgentReport;
  simulationReport?: AgentReport;
  decisionReport?: AgentReport;
  policy?: PolicyDecision;
  completedStages?: string[];
  errors?: string[];
  state?: InvestigationState;
}

export function createInvestigationStore(collection: Collection) {
  return {
    /**
     * Create new investigation record
     */
    async create(params: CreateInvestigationParams): Promise<string> {
      const investigationId = randomUUID();
      const now = new Date().toISOString();
      
      const record: InvestigationRecord = {
        investigationId,
        kind: "INVESTIGATION_V1",
        userAddress: params.userAddress.toLowerCase(),
        tokenSymbol: params.tokenSymbol,
        tokenAddress: params.tokenAddress,
        chainId: params.chainId,
        state: "CREATED",
        createdAt: now,
        updatedAt: now,
        completedStages: [],
        errors: [],
      };
      
      await collection.insertOne(record);
      return investigationId;
    },

    /**
     * Update investigation progress as agents complete
     */
    async updateProgress(
      investigationId: string,
      userAddress: string,
      updates: UpdateProgressParams
    ): Promise<void> {
      const now = new Date().toISOString();
      
      const setFields: Partial<InvestigationRecord> = {
        updatedAt: now,
        ...updates,
      };
      
      await collection.updateOne(
        { investigationId, userAddress: userAddress.toLowerCase() },
        { $set: setFields }
      );
    },

    /**
     * Mark investigation as completed
     */
    async complete(
      investigationId: string,
      userAddress: string,
      result: InvestigationResult
    ): Promise<void> {
      const now = new Date().toISOString();
      
      await collection.updateOne(
        { investigationId, userAddress: userAddress.toLowerCase() },
        {
          $set: {
            state: "COMPLETED",
            updatedAt: now,
            marketReport: result.marketReport,
            securityReport: result.securityReport,
            liquidityReport: result.liquidityReport,
            redteamReport: result.redteamReport,
            simulationReport: result.simulationReport,
            decisionReport: result.decisionReport,
            policy: result.policy,
            completedStages: result.completedStages,
            errors: result.errors,
          },
        }
      );
    },

    /**
     * Mark investigation as failed
     */
    async fail(
      investigationId: string,
      userAddress: string,
      error?: string
    ): Promise<void> {
      const now = new Date().toISOString();
      
      await collection.updateOne(
        { investigationId, userAddress: userAddress.toLowerCase() },
        {
          $set: {
            state: "ERROR",
            updatedAt: now,
          },
          $push: { errors: error ?? "Investigation failed" } as never,
        }
      );
    },

    /**
     * Load investigation by ID (owner only)
     */
    async load(
      investigationId: string,
      userAddress: string
    ): Promise<InvestigationRecord | null> {
      const record = await collection.findOne({
        investigationId,
        userAddress: userAddress.toLowerCase(),
      });
      
      return record as InvestigationRecord | null;
    },

    /**
     * User approves the investigation and decision
     */
    async approve(
      investigationId: string,
      userAddress: string,
      notes?: string
    ): Promise<void> {
      const now = new Date().toISOString();
      
      const result = await collection.updateOne(
        {
          investigationId,
          userAddress: userAddress.toLowerCase(),
          state: "COMPLETED", // Can only approve completed investigations
          userApprovedAt: { $exists: false },
          userRejectedAt: { $exists: false },
        },
        {
          $set: {
            userApprovedAt: now,
            approvalNotes: notes,
            updatedAt: now,
          },
        }
      );
      
      if (result.matchedCount === 0) {
        throw new Error("Investigation not found, already approved/rejected, or not completed");
      }
    },

    /**
     * User rejects the investigation
     */
    async reject(
      investigationId: string,
      userAddress: string,
      notes?: string
    ): Promise<void> {
      const now = new Date().toISOString();
      
      const result = await collection.updateOne(
        {
          investigationId,
          userAddress: userAddress.toLowerCase(),
          state: "COMPLETED",
          userApprovedAt: { $exists: false },
          userRejectedAt: { $exists: false },
        },
        {
          $set: {
            userRejectedAt: now,
            approvalNotes: notes,
            updatedAt: now,
          },
        }
      );
      
      if (result.matchedCount === 0) {
        throw new Error("Investigation not found, already approved/rejected, or not completed");
      }
    },
  };
}
