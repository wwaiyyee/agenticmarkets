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
import type { AgentReport, InvestigationState as GraphState } from "@/modules/ai/agents/types";
import { InternalReportSchema } from "@/modules/ai/agents/report";
import { GraphTopologySchema, type GraphTopology } from "@/lib/investigation-topology";
import { LiquidityIdentitySchema } from "./analysis-result-schema";
import type { AgentMessage } from "@/modules/ai/communication/messages";
import type { InvestigationEvent } from "@/modules/ai/communication/events";
import type { RedTeamChallenge, StructuredAgentReport } from "@/modules/ai/reports/agent-report";
import type { UsageMetrics } from "@/modules/ai/providers/model";
import type { FinalInvestigationReport } from "@/modules/ai/reports/final-report";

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

export interface ProgressUpdate {
  status: "RUNNING" | "SUCCEEDED" | "PARTIAL" | "FAILED" | "WAITING" | "NOT_REQUESTED";
  updatedAt: string;
  detail: string;
  percentage?: number;
}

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
  progress: number; // 0-100
  createdAt: string;
  updatedAt: string;

  // Detailed progress tracking per stage
  progressUpdates?: {
    discover_ens?: ProgressUpdate;
    snapshot?: ProgressUpdate;
    market?: ProgressUpdate;
    security?: ProgressUpdate;
    liquidity?: ProgressUpdate;
    merge?: ProgressUpdate;
    sign?: ProgressUpdate;
    commit?: ProgressUpdate;
    redteam?: ProgressUpdate;
    simulation?: ProgressUpdate;
    decision?: ProgressUpdate;
    policy?: ProgressUpdate;
  };

  // Agent identities (discovered from ENS)
  agentIdentities?: Array<{
    name: string;
    role: string;
    signingAddress: string;
    capabilities?: string[];
    version?: string;
  }>;

  // Observations collected
  observations?: {
    market?: unknown;
    security?: unknown;
    liquidity?: unknown;
    quote?: unknown;
    hts?: unknown;
  };

  // Agent results (populated as they complete)
  marketReport?: AgentReport;
  securityReport?: AgentReport;
  liquidityReport?: AgentReport;
  redteamReport?: AgentReport;
  simulationReport?: AgentReport;
  decisionReport?: AgentReport;

  // Report identities (ENS signatures)
  reportIdentities?: {
    market?: { status: "VERIFIED" | "FAILED"; signedReport?: unknown; reason?: string };
    security?: { status: "VERIFIED" | "FAILED"; signedReport?: unknown; reason?: string };
    liquidity?: { status: "VERIFIED" | "FAILED"; signedReport?: unknown; reason?: string };
  };

  // Policy decision
  policy?: PolicyDecision;

  // HCS receipts
  predictionCommitment?: {
    topicId: string;
    sequenceNumber: string;
    consensusTimestamp: string;
    state: string;
  };
  auditReceipt?: {
    topicId: string;
    sequenceNumber: string;
    consensusTimestamp: string;
    state: string;
  };

  // Collaborative multi-agent telemetry & final report
  agentMessages?: AgentMessage[];
  redTeamChallenges?: RedTeamChallenge[];
  reportVersions?: StructuredAgentReport[];
  events?: InvestigationEvent[];
  reinvestigationRound?: number;
  usageMetrics?: UsageMetrics;
  finalReport?: FinalInvestigationReport;
  graphTopology?: GraphTopology;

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

export interface InvestigationStore {
  create(params: CreateInvestigationParams): Promise<string>;
  updateStageProgress(investigationId: string, userAddress: string, stage: string, update: ProgressUpdate, overallProgress?: number): Promise<void>;
  storeAgentIdentities(investigationId: string, userAddress: string, identities: Array<{ name: string; role: string; signingAddress: string; capabilities?: string[]; version?: string }>): Promise<void>;
  storeObservations(investigationId: string, userAddress: string, observations: { market?: unknown; security?: unknown; liquidity?: unknown; quote?: unknown; hts?: unknown }): Promise<void>;
  storePredictionCommitment(investigationId: string, userAddress: string, receipt: { topicId: string; sequenceNumber: string; consensusTimestamp: string; state: string }): Promise<void>;
  storeAuditReceipt(investigationId: string, userAddress: string, receipt: { topicId: string; sequenceNumber: string; consensusTimestamp: string; state: string }): Promise<void>;
  saveTopology(investigationId: string, userAddress: string, topology: GraphTopology): Promise<void>;
  saveReports(investigationId: string, userAddress: string, reports: Partial<GraphState>): Promise<void>;
  updateProgress(investigationId: string, userAddress: string, updates: UpdateProgressParams): Promise<void>;
  appendEvent(investigationId: string, userAddress: string, event: InvestigationEvent): Promise<void>;
  complete(investigationId: string, userAddress: string, result: InvestigationResult, finalReport?: FinalInvestigationReport): Promise<void>;
  fail(investigationId: string, userAddress: string, error?: string): Promise<void>;
  load(investigationId: string, userAddress: string): Promise<InvestigationRecord | null>;
  approve(investigationId: string, userAddress: string, notes?: string): Promise<void>;
  reject(investigationId: string, userAddress: string, notes?: string): Promise<void>;
}

export function createInvestigationStore(collection: Collection): InvestigationStore {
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
        progress: 0,
        createdAt: now,
        updatedAt: now,
        progressUpdates: {},
        completedStages: [],
        errors: [],
      };

      await collection.insertOne(record);
      return investigationId;
    },

    /**
     * Update detailed progress for a specific stage
     */
    async updateStageProgress(
      investigationId: string,
      userAddress: string,
      stage: string,
      update: ProgressUpdate,
      overallProgress?: number
    ): Promise<void> {
      const now = new Date().toISOString();

      const setFields: Record<string, unknown> = {
        updatedAt: now,
        [`progressUpdates.${stage}`]: update,
      };

      if (overallProgress !== undefined) {
        setFields.progress = overallProgress;
      }

      await collection.updateOne(
        { investigationId, userAddress: userAddress.toLowerCase() },
        { $set: setFields }
      );
    },

    /**
     * Store agent identities discovered from ENS
     */
    async storeAgentIdentities(
      investigationId: string,
      userAddress: string,
      identities: Array<{
        name: string;
        role: string;
        signingAddress: string;
        capabilities?: string[];
        version?: string;
      }>
    ): Promise<void> {
      const now = new Date().toISOString();

      await collection.updateOne(
        { investigationId, userAddress: userAddress.toLowerCase() },
        {
          $set: {
            updatedAt: now,
            agentIdentities: identities,
            state: "DISCOVERING",
            progress: 5,
          },
        }
      );
    },

    /**
     * Store observations collected from providers
     */
    async storeObservations(
      investigationId: string,
      userAddress: string,
      observations: {
        market?: unknown;
        security?: unknown;
        liquidity?: unknown;
        quote?: unknown;
        hts?: unknown;
      }
    ): Promise<void> {
      const now = new Date().toISOString();

      await collection.updateOne(
        { investigationId, userAddress: userAddress.toLowerCase() },
        {
          $set: {
            updatedAt: now,
            observations,
            state: "INVESTIGATING",
            progress: 15,
          },
        }
      );
    },

    /**
     * Store HCS prediction commitment receipt
     */
    async storePredictionCommitment(
      investigationId: string,
      userAddress: string,
      receipt: {
        topicId: string;
        sequenceNumber: string;
        consensusTimestamp: string;
        state: string;
      }
    ): Promise<void> {
      const now = new Date().toISOString();

      await collection.updateOne(
        { investigationId, userAddress: userAddress.toLowerCase() },
        {
          $set: {
            updatedAt: now,
            predictionCommitment: receipt,
            state: "COMMITTING",
            progress: 45,
          },
        }
      );
    },

    /**
     * Store HCS audit decision receipt
     */
    async storeAuditReceipt(
      investigationId: string,
      userAddress: string,
      receipt: {
        topicId: string;
        sequenceNumber: string;
        consensusTimestamp: string;
        state: string;
      }
    ): Promise<void> {
      const now = new Date().toISOString();

      await collection.updateOne(
        { investigationId, userAddress: userAddress.toLowerCase() },
        {
          $set: {
            updatedAt: now,
            auditReceipt: receipt,
            progress: 90,
          },
        }
      );
    },

    async saveTopology(investigationId, userAddress, value) {
      const topology = GraphTopologySchema.parse(value);
      const saved = await collection.updateOne({ kind: "INVESTIGATION_V1", investigationId, userAddress: userAddress.toLowerCase() },
        { $set: { graphTopology: topology } }, { writeConcern: { w: "majority", j: true } });
      if (!saved.acknowledged || saved.matchedCount !== 1) throw new Error("Graph topology was not stored");
    },

    async saveReports(investigationId, userAddress, reports) {
      const fields: Record<string, unknown> = { updatedAt: new Date().toISOString() };
      for (const role of ["market", "security", "liquidity", "redteam", "simulation", "decision"] as const) {
        const value = reports[`${role}Report`];
        if (value) {
          const report = InternalReportSchema.parse(value);
          if (report.role !== role) throw new Error("Persisted report role mismatch");
          fields[`${role}Report`] = report;
        }
        const identity = reports.reportIdentities?.[role];
        if (identity) fields[`reportIdentities.${role}`] = LiquidityIdentitySchema.parse(identity);
      }
      const saved = await collection.updateOne(
        { kind: "INVESTIGATION_V1", investigationId, userAddress: userAddress.toLowerCase(), state: { $nin: ["COMPLETED", "ERROR"] } },
        { $set: fields }, { writeConcern: { w: "majority", j: true } }
      );
      if (!saved.acknowledged || saved.matchedCount !== 1) throw new Error("Report checkpoint was not stored");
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

    async appendEvent(
      investigationId: string,
      userAddress: string,
      event: InvestigationEvent
    ): Promise<void> {
      const now = new Date().toISOString();
      await collection.updateOne(
        { investigationId, userAddress: userAddress.toLowerCase() },
        {
          $set: { updatedAt: now },
          $push: { events: { $each: [event] } } as never,
        }
      );
    },

    /**
     * Mark investigation as completed
     */
    async complete(
      investigationId: string,
      userAddress: string,
      result: InvestigationResult,
      finalReport?: FinalInvestigationReport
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
            reportIdentities: result.reportIdentities,
            completedStages: result.completedStages,
            errors: result.errors,
            ...(result.agentMessages ? { agentMessages: result.agentMessages } : {}),
            ...(result.redTeamChallenges ? { redTeamChallenges: result.redTeamChallenges } : {}),
            ...(result.reportVersions ? { reportVersions: result.reportVersions } : {}),
            ...(result.events ? { events: result.events } : {}),
            ...(result.reinvestigationRound !== undefined ? { reinvestigationRound: result.reinvestigationRound } : {}),
            ...(result.usageMetrics ? { usageMetrics: result.usageMetrics } : {}),
            ...(finalReport ? { finalReport } : {}),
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

      if (record && !["COMPLETED", "ERROR"].includes(record.state) && Date.now() - Date.parse(record.createdAt) > 10 * 60_000) {
        await collection.updateOne({ investigationId, userAddress: userAddress.toLowerCase(), state: record.state },
          { $set: { state: "ERROR", updatedAt: new Date().toISOString(), errors: [...(record.errors ?? []), "Worker lease expired. Inspect stored evidence before retrying."] } });
        return await collection.findOne({ investigationId, userAddress: userAddress.toLowerCase() }) as InvestigationRecord | null;
      }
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
