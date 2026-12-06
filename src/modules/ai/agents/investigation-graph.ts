import "server-only";
import { randomUUID } from "node:crypto";
import { signAndVerifyLiquidity, type LiquidityIdentityDependencies } from "../liquidity-identity";
import { LearnedPredictionSchema, type MarketPredictor } from "../models/pretrained-market";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import type { AgentReport, InvestigationState } from "./types";
import { marketAgentNode } from "./market-agent";
import { securityAgentNode } from "./security-agent";
import { liquidityAgentNode } from "./liquidity-agent";
import { redteamAgentNode } from "./redteam-agent";
import { simulationAgentNode } from "./simulation-agent";
import { decisionAgentNode } from "./decision-agent";
import { AnalysisRequestSchema, validateObservations, type AnalysisRequest } from "../evidence";
import { InternalReportSchema, unavailable } from "./report";
import { evaluatePolicy, type PolicyDecision } from "../policy";
import type { ProgressReporter } from "@/lib/investigation-progress";
import { signAgentReport, type ReportIdentityDependencies } from "../report-identity";
import { loadAIConfig } from "../config";
import { createInitialUsageMetrics, OpenAIModelProvider, type AIModelProvider, type UsageMetrics } from "../providers/model";
import { createAgentMessage, type AgentMessage } from "../communication/messages";
import { createInvestigationEvent, type InvestigationEvent, type InvestigationEventListener } from "../communication/events";
import type { EvidenceRecord } from "../evidence-registry";
import type { RedTeamChallenge, StructuredAgentReport } from "../reports/agent-report";
import { buildEvidenceRecordsFromObservations, buildRedTeamChallenges, runCollaborationRound, toStructuredReport } from "../graph/collaboration";
import { GraphTopologySchema, type GraphTopology } from "@/lib/investigation-topology";
import type { AgentIdentity } from "@/shared/types";

type Role = AgentReport["role"];
type Node = (state: InvestigationState, signal: AbortSignal) => Promise<Partial<InvestigationState>>;
export interface InvestigationDependencies {
  /** Trusted server adapter only, never a browser-supplied evidence payload. */
  loadObservations?: (request: AnalysisRequest, signal: AbortSignal) => Promise<unknown>;
  nodes?: Partial<Record<Role, Node>>;
  marketPredictor?: MarketPredictor;
  /** Authenticated server workflow only; public previews remain explicitly unsigned. */
  liquidityIdentity?: LiquidityIdentityDependencies;
  timeoutMs?: number;
  now?: () => number;
  /** Opaque server-owned ID binds report signatures to the persisted trade request. */
  investigationId?: string;
  onProgress?: ProgressReporter;
  onEvent?: InvestigationEventListener;
  /** Persist public report snapshots only; never forecast preimages or salts. */
  onTopology?: (topology: GraphTopology) => Promise<void>;
  onDecision?: (policy: PolicyDecision) => Promise<void>;
  onReports?: (reports: Partial<InvestigationState>) => Promise<void>;
  reportIdentity?: ReportIdentityDependencies;
  /** Forecast signing/commitment joins all three specialists before adversarial review. It may report its own progress outcome. */
  afterSpecialists?: (state: InvestigationState) => Promise<void | { status: "SUCCEEDED" | "WAITING"; detail: string }>;
  modelProvider?: AIModelProvider;
  maxReinvestigationRounds?: number;
  enableReinvestigation?: boolean;
  agentIdentities?: AgentIdentity[];
}
export interface InvestigationResult extends InvestigationState { policy: PolicyDecision; completedStages: string[] }

export async function bounded<T>(operation: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation(controller.signal), new Promise<never>((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new Error("Analysis operation timed out")); }, timeoutMs);
    })]);
  } finally { if (timer) clearTimeout(timer); controller.abort(); }
}

/** Each specialist owns distinct output keys. Parallel writes cannot silently overwrite. */
export function mergeUpdates(left: Partial<InvestigationState>, right: Partial<InvestigationState>): Partial<InvestigationState> {
  for (const key of Object.keys(right)) if (key in left && key !== "reportIdentities") throw new Error(`Duplicate specialist output: ${key}`);
  const identities = { ...left.reportIdentities };
  for (const [role, identity] of Object.entries(right.reportIdentities ?? {})) {
    if (role in identities) throw new Error(`Duplicate report identity: ${role}`);
    identities[role as Role] = identity;
  }
  return { ...left, ...right, ...(Object.keys(identities).length ? { reportIdentities: identities } : {}) };
}
const GraphState = Annotation.Root({
  input: Annotation<InvestigationState>(),
  updates: Annotation<Partial<InvestigationState>>({ reducer: mergeUpdates, default: () => ({}) }),
  revisedReports: Annotation<Partial<InvestigationState>>({ reducer: (a, b) => ({ ...a, ...b, reportIdentities: { ...a.reportIdentities, ...b.reportIdentities } }), default: () => ({}) }),
  errors: Annotation<string[]>({ reducer: (a, b) => [...new Set([...a, ...b])], default: () => [] }),
  completedStages: Annotation<string[]>({ reducer: (a, b) => [...a, ...b], default: () => [] }),
  evidenceRegistry: Annotation<EvidenceRecord[]>({ reducer: (a, b) => (b.length ? b : a), default: () => [] }),
  agentMessages: Annotation<AgentMessage[]>({ reducer: (a, b) => [...a, ...b], default: () => [] }),
  reportVersions: Annotation<StructuredAgentReport[]>({ reducer: (a, b) => [...a, ...b], default: () => [] }),
  redTeamChallenges: Annotation<RedTeamChallenge[]>({ reducer: (a, b) => (b.length ? b : a), default: () => [] }),
  collaborationRound: Annotation<number>({ reducer: (_a, b) => b, default: () => 0 }),
  reinvestigationRound: Annotation<number>({ reducer: (_a, b) => b, default: () => 0 }),
  events: Annotation<InvestigationEvent[]>({ reducer: (a, b) => [...a, ...b], default: () => [] }),
  usageMetrics: Annotation<UsageMetrics>({ reducer: (_a, b) => b, default: () => createInitialUsageMetrics() }),
  policy: Annotation<PolicyDecision>(),
});
const defaults: Record<Role, Node> = { market: marketAgentNode, security: securityAgentNode, liquidity: liquidityAgentNode,
  redteam: redteamAgentNode, simulation: simulationAgentNode, decision: decisionAgentNode };
const ownedOutputs: Record<Role, string[]> = {
  market: ["marketReport", "currentPrice", "priceHistory", "technicalSignal", "learnedPrediction"],
  security: ["securityReport", "contractVerified", "securityWarnings"],
  liquidity: ["liquidityReport", "poolLiquidity", "volume24h"],
  redteam: ["redteamReport"], simulation: ["simulationReport", "stressResults"], decision: ["decisionReport"],
};

export function createInvestigationGraph(deps: InvestigationDependencies = {}) {
  const aiConfig = loadAIConfig();
  const investigationId = deps.investigationId ?? randomUUID();
  const timeout = deps.timeoutMs ?? 10_000;
  const maxReinvestigationRounds = deps.maxReinvestigationRounds ?? aiConfig.maxReinvestigationRounds;
  if (!Number.isInteger(maxReinvestigationRounds) || maxReinvestigationRounds < 0 || maxReinvestigationRounds > 2) throw new Error("Invalid reinvestigation limit");
  const modelProvider = deps.modelProvider ?? new OpenAIModelProvider(aiConfig);
  const nowIso = () => new Date((deps.now ?? Date.now)()).toISOString();
  const emitEvent = async (
    params: Omit<Parameters<typeof createInvestigationEvent>[0], "investigationId" | "timestamp">,
  ): Promise<InvestigationEvent> => {
    const event = createInvestigationEvent({ ...params, investigationId, timestamp: nowIso() });
    await deps.onEvent?.(event);
    return event;
  };
  const assembleState = (graph: typeof GraphState.State): InvestigationState => ({
    ...graph.input,
    ...graph.updates,
    ...graph.revisedReports,
    reportIdentities: { ...graph.updates.reportIdentities, ...graph.revisedReports.reportIdentities },
    investigationId,
    evidenceRegistry: graph.evidenceRegistry,
    agentMessages: graph.agentMessages,
    reportVersions: graph.reportVersions,
    redTeamChallenges: graph.redTeamChallenges,
    collaborationRound: graph.collaborationRound,
    reinvestigationRound: graph.reinvestigationRound,
    usageMetrics: graph.usageMetrics,
    events: graph.events,
    errors: graph.errors,
  });
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 30_000) throw new Error("Invalid analysis timeout");
  const node = (role: Role, deferSigning = false) => async (graph: typeof GraphState.State) => {
    const state = assembleState(graph);
    const key = `${role}Report` as const;
    try {
      const output = await bounded(async signal => {
        const update = await (deps.nodes?.[role] ?? defaults[role])(state, signal);
        if (role === "market" && deps.marketPredictor && state.observations?.market && update.marketReport?.status === "AVAILABLE") {
          try {
            const prediction = LearnedPredictionSchema.parse(await deps.marketPredictor.predict(state.observations.market, signal));
            const observation = state.observations.market;
            if (prediction.sourcePayloadDigest !== observation.payloadDigest || prediction.source !== observation.source || prediction.baselinePriceUsd !== observation.priceUsd) throw new Error("Prediction source mismatch");
            update.learnedPrediction = prediction;
            update.marketReport = { ...update.marketReport, reasoning: update.marketReport.reasoning + ` Forecast range probability: ${prediction.probabilityBps}/10000, model ${prediction.modelId}@${prediction.modelVersion}. Signing and HCS commitment are reported by the forecast commitment stage; a forecast is never execution evidence.` };
          } catch { update.errors = [...(update.errors ?? []), "Pretrained inference unavailable; technical baseline retained"]; }
        }
        return update;
      }, timeout);
      const report = InternalReportSchema.parse(output[key]);
      if (report.role !== role) throw new Error("Specialist role mismatch");
      for (const field of Object.keys(output)) if (field !== "errors" && !ownedOutputs[role].includes(field)) throw new Error("Specialist wrote unowned state");
      const { errors = [], ...updates } = output;
      if (deps.reportIdentity && !deferSigning) {
        try {
          const signedReport = await bounded(() => signAgentReport(state, report, investigationId, deps.reportIdentity!), timeout);
          updates.reportIdentities = { [role]: { status: "VERIFIED", signedReport } };
          if (role === "liquidity") updates.liquidityIdentity = { status: "VERIFIED", signedReport };
        } catch {
          updates.reportIdentities = { [role]: { status: "FAILED", reason: "Matching ENS signer or verifiable source-backed report is unavailable." } };
          errors.push(`${role}: identity verification unavailable; findings retained for review only`);
        }
      }
      if (role === "liquidity" && deps.liquidityIdentity && !deps.reportIdentity && !deferSigning) {
        try {
          const signedReport = await bounded(() => signAndVerifyLiquidity(state, report, investigationId, deps.liquidityIdentity!), timeout);
          updates.liquidityIdentity = { status: "VERIFIED", signedReport };
        } catch {
          // Do not accept unsigned/unverified findings into downstream synthesis.
          return { updates: { liquidityReport: unavailable("liquidity", "Liquidity report withheld: ENS identity/signature verification failed or source findings were unavailable.", state),
            liquidityIdentity: { status: "FAILED" as const, reason: "Liquidity attribution failed. Check live ENS records, matching server signer and provider connectivity." } },
          errors: [...errors, "liquidity: ENS report not accepted"], completedStages: [role] };
        }
      }
      const structured = toStructuredReport(report, {
        investigationId,
        version: graph.reportVersions.filter(report => report.agentRole === role).length + 1,
        evidenceRecords: buildEvidenceRecordsFromObservations(state, (deps.now ?? Date.now)()),
        identities: deps.agentIdentities ?? state.agentIdentities,
      });
      return { updates, reportVersions: [structured], errors, completedStages: [role] };
    } catch {
      return { updates: { [key]: unavailable(role, `${role} analysis failed, timed out or returned invalid output.`, state) },
        errors: [`${role}: analysis unavailable`], completedStages: [role] };
    }
  };
  const tracked = (role: Role) => async (graph: typeof GraphState.State) => {
    const startEvent = await emitEvent({ type: "AGENT_STARTED", nodeId: role, agentRole: role, summary: `${role} agent started analysis.` });
    await deps.onProgress?.(role, { status: "RUNNING", updatedAt: nowIso(), detail: `${role} agent is processing source evidence.` });
    const result = await node(role, ["market", "security", "liquidity"].includes(role))(graph);
    await deps.onReports?.(result.updates);
    const updates: Partial<InvestigationState> = result.updates;
    const report = InternalReportSchema.parse(updates[`${role}Report`]);
    const reportEvent = await emitEvent({
      type: "REPORT_GENERATED",
      nodeId: role,
      agentRole: role,
      summary: `${role} agent produced ${report.status.toLowerCase()} report (${report.recommendation}).`,
      metadata: { status: report.status, recommendation: report.recommendation, riskScore: report.riskScore },
    });
    await deps.onProgress?.(role, { status: report.status === "AVAILABLE" ? "SUCCEEDED" : report.status === "PARTIAL" ? "PARTIAL" : "FAILED", updatedAt: nowIso(),
      detail: report.status === "AVAILABLE" ? `${role} report saved for downstream review.` : `${role} agent completed with ${report.status.toLowerCase()} evidence; its limitations remain in the report.` });
    return { ...result, events: [startEvent, reportEvent] };
  };
  return new StateGraph(GraphState)
    .addNode("market", tracked("market")).addNode("security", tracked("security")).addNode("liquidity", tracked("liquidity"))
    .addNode("merge_commit", async graph => {
      const state = assembleState(graph);
      const evidenceRegistry = buildEvidenceRecordsFromObservations(state, (deps.now ?? Date.now)());
      await deps.onProgress?.("merge", { status: "SUCCEEDED", updatedAt: nowIso(), detail: "Joined the three specialist reports; evidence gaps remain explicit." });
      const ev = await emitEvent({
        type: "EVIDENCE_COLLECTED",
        nodeId: "merge_commit",
        summary: `Registered ${evidenceRegistry.length} validated evidence records.`,
      });
      return { evidenceRegistry, events: [ev] };
    })
    .addNode("sign_reports", async graph => {
      const state = assembleState(graph);
      const revisedReports: Partial<InvestigationState> = {};
      await deps.onProgress?.("sign", { status: "RUNNING", updatedAt: nowIso(), detail: "Signing merged specialist reports against their ENS identity snapshots." });
      for (const role of ["market", "security", "liquidity"] as const) {
        const report = state[`${role}Report`];
        if (!report) continue;
        try {
          const signedReport = deps.reportIdentity
            ? await bounded(() => signAgentReport(state, report, investigationId, deps.reportIdentity!), timeout)
            : role === "liquidity" && deps.liquidityIdentity
              ? await bounded(() => signAndVerifyLiquidity(state, report, investigationId, deps.liquidityIdentity!), timeout)
              : undefined;
          if (!signedReport) throw new Error("Signer unavailable");
          revisedReports.reportIdentities = { ...revisedReports.reportIdentities, [role]: { status: "VERIFIED", signedReport } };
          if (role === "liquidity") revisedReports.liquidityIdentity = { status: "VERIFIED", signedReport };
        } catch {
          revisedReports.reportIdentities = { ...revisedReports.reportIdentities, [role]: { status: "FAILED", reason: "Matching source-backed ENS report signature is unavailable." } };
          if (role === "liquidity" && deps.liquidityIdentity && !deps.reportIdentity) {
            revisedReports.liquidityIdentity = { status: "FAILED", reason: "Liquidity attribution failed." };
            revisedReports.poolLiquidity = undefined;
            revisedReports.volume24h = undefined;
            revisedReports.liquidityReport = unavailable("liquidity", "Liquidity report withheld: ENS identity/signature verification failed or source findings were unavailable.", state);
          }
        }
      }
      await deps.onReports?.(revisedReports);
      const verified = Object.values(revisedReports.reportIdentities ?? {}).filter(identity => identity.status === "VERIFIED").length;
      await deps.onProgress?.("sign", { status: verified === 3 ? "SUCCEEDED" : "PARTIAL", updatedAt: nowIso(), detail: `${verified}/3 specialist report signatures verified. Missing signatures withhold execution attribution.` });
      const event = await emitEvent({ type: "REPORT_VERIFIED", nodeId: "sign_reports", summary: `${verified}/3 specialist report signatures verified.` });
      return { revisedReports, events: [event] };
    })
    .addNode("commit_prediction", async graph => {
      await deps.onProgress?.("commitment", { status: "RUNNING", updatedAt: nowIso(), detail: "Checking the server-owned immutable forecast commitment boundary." });
      const outcome = deps.afterSpecialists ? await deps.afterSpecialists(assembleState(graph)) : undefined;
      const detail = outcome?.detail ?? (deps.afterSpecialists
        ? "Forecast boundary returned. Verified HCS proof must be checked separately before execution."
        : "Forecast signing, verified HCS commitment and independent evaluation scheduling are not wired. Analysis continues for review only.");
      await deps.onProgress?.("commitment", { status: outcome?.status ?? "WAITING", updatedAt: nowIso(), detail });
      const event = await emitEvent({ type: "EVIDENCE_COLLECTED", nodeId: "commit_prediction", summary: detail });
      return { events: [event] };
    })
    .addNode("collaborate_agents", async graph => {
      const state = assembleState(graph);
      const usageMetrics = { ...graph.usageMetrics };
      const { messages } = await runCollaborationRound(state, {
        investigationId,
        nowIso: nowIso(),
        modelProvider,
        usageMetrics,
      });
      const events: InvestigationEvent[] = [];
      for (const msg of messages) {
        events.push(await emitEvent({
          type: "AGENT_MESSAGE",
          nodeId: "collaborate_agents",
          agentRole: msg.fromAgent,
          summary: `${msg.fromAgent} -> ${msg.toAgent} [${msg.messageType}]: ${msg.content.slice(0, 120)}`,
          metadata: { messageId: msg.messageId, toAgent: msg.toAgent, messageType: msg.messageType },
        }));
      }
      return {
        agentMessages: messages,
        collaborationRound: graph.collaborationRound + 1,
        usageMetrics,
        events,
      };
    })
    .addNode("redteam", async graph => {
      const isRevision = graph.reinvestigationRound > 0;
      const result = await tracked("redteam")(graph);
      const state = {
        ...assembleState(graph),
        ...result.updates,
      };
      const { challenges, messages } = buildRedTeamChallenges(state, {
        investigationId,
        existingChallenges: graph.redTeamChallenges,
        nowIso: nowIso(),
      });
      const events: InvestigationEvent[] = [...("events" in result && Array.isArray(result.events) ? result.events : [])];
      if (!isRevision) {
        for (const ch of challenges) {
          events.push(await emitEvent({
            type: "CHALLENGE_CREATED",
            nodeId: "redteam",
            agentRole: "redteam",
            summary: `Challenge ${ch.challengeId} (${ch.severity}) -> ${ch.targetAgent}: ${ch.description.slice(0, 120)}`,
            metadata: { challengeId: ch.challengeId, targetAgent: ch.targetAgent, severity: ch.severity },
          }));
        }
      }
      // On revision passes, write to revisedReports so mergeUpdates never throws on duplicate redteamReport,
      // and do not duplicate completedStages["redteam"].
      if (isRevision) {
        return {
          updates: {},
          revisedReports: result.updates,
          errors: result.errors,
          reportVersions: "reportVersions" in result && result.reportVersions ? result.reportVersions : [],
          completedStages: [],
          redTeamChallenges: challenges,
          agentMessages: messages,
          events,
        };
      }
      return {
        ...result,
        redTeamChallenges: challenges,
        agentMessages: messages,
        events,
      };
    })
    .addNode("targeted_reinvestigation", async graph => {
      const nextRound = graph.reinvestigationRound + 1;
      let state = assembleState(graph);
      let refreshedObservations: InvestigationState["observations"];
      if (deps.loadObservations) {
        try {
          const raw = await bounded(signal => deps.loadObservations!(AnalysisRequestSchema.parse(state), signal), timeout);
          refreshedObservations = validateObservations(raw, state, (deps.now ?? Date.now)());
          state = { ...state, observations: refreshedObservations, analysisAt: nowIso() };
        } catch { /* Existing evidence stays available for review; missing evidence remains unresolved. */ }
      }
      const retryGraph = { ...graph, revisedReports: { ...graph.revisedReports, observations: state.observations, analysisAt: state.analysisAt } };
      const openChallenges = graph.redTeamChallenges.filter(c => c.resolutionStatus === "REINVESTIGATION_REQUESTED");
      const targets = [...new Set(openChallenges.map(c => c.targetAgent))];
      const events: InvestigationEvent[] = [];
      const newMessages: AgentMessage[] = [];
      const newVersions: StructuredAgentReport[] = [];
      const revisedReports: Partial<InvestigationState> = { observations: state.observations, analysisAt: state.analysisAt };

      events.push(await emitEvent({
        type: "REINVESTIGATION_STARTED",
        nodeId: "targeted_reinvestigation",
        summary: `Reinvestigation round ${nextRound}/${maxReinvestigationRounds} targeting: ${targets.join(", ")}`,
        metadata: { round: nextRound, targets },
      }));

      for (const target of targets) {
        if (target === "simulation") continue;
        const targetChallenges = openChallenges.filter(c => c.targetAgent === target);
        const rerun = await node(target)(retryGraph);
        const update: Partial<InvestigationState> = rerun.updates;
        const key = `${target}Report` as const;
        const existingReport = state[key];
        const nextReport = update?.[key] ?? existingReport;
        if (nextReport) {
          const revised = InternalReportSchema.parse(nextReport);
          if (update.reportIdentities) revisedReports.reportIdentities = { ...revisedReports.reportIdentities, ...update.reportIdentities };
          if (update.liquidityIdentity) revisedReports.liquidityIdentity = update.liquidityIdentity;
          revisedReports[key] = revised;
          const prevVersions = graph.reportVersions.filter(v => v.agentRole === target).length;
          newVersions.push(toStructuredReport(revised, {
            investigationId,
            version: prevVersions + 1,
            evidenceRecords: graph.evidenceRegistry,
            identities: deps.agentIdentities ?? state.agentIdentities,
            respondingToChallenges: targetChallenges.map(c => c.challengeId),
          }));
          const msg = createAgentMessage({
            investigationId,
            fromAgent: target,
            toAgent: "redteam",
            messageType: "REVISION",
            content: `Revised ${target} report (v${prevVersions + 1}) addressing ${targetChallenges.length} challenge(s). Status remains ${revised.status}.`,
            referencedReportIds: [`${investigationId}:${target}:v${prevVersions + 1}`],
            priority: "MEDIUM",
            createdAt: nowIso(),
          });
          newMessages.push(msg);
          events.push(await emitEvent({
            type: "REPORT_REVISED",
            nodeId: target,
            agentRole: target,
            summary: `${target} revised report to v${prevVersions + 1} (${revised.status}).`,
          }));
        }
      }

      const remaining = new Set(buildRedTeamChallenges({ ...state, ...revisedReports }, {
        investigationId, nowIso: nowIso(),
      }).challenges.map(c => c.challengeId));
      const updatedChallenges = graph.redTeamChallenges.map(c => {
        if (c.resolutionStatus !== "REINVESTIGATION_REQUESTED") return c;
        const targetReport = revisedReports[`${c.targetAgent}Report` as keyof InvestigationState] as AgentReport | undefined;
        const resolved = refreshedObservations !== undefined && !remaining.has(c.challengeId) && targetReport?.status === "AVAILABLE";
        return {
          ...c,
          resolutionStatus: (resolved ? "ADDRESSED" : "UNRESOLVED") as RedTeamChallenge["resolutionStatus"],
          resolutionNote: resolved
            ? `Addressed in reinvestigation round ${nextRound}.`
            : `Reinvestigated in round ${nextRound}; underlying evidence remains incomplete or risky.`,
        };
      });

      await deps.onReports?.(revisedReports);
      return {
        revisedReports,
        evidenceRegistry: buildEvidenceRecordsFromObservations(state, (deps.now ?? Date.now)()),
        reportVersions: newVersions,
        agentMessages: newMessages,
        redTeamChallenges: updatedChallenges,
        reinvestigationRound: nextRound,
        events,
      };
    })
    .addNode("human_review", async () => {
      // Simulation and decision still run so the owner sees all six reports and the stress test.
      // The open challenge keeps policy at REVIEW and stops the decision agent approving.
      const detail = "Unresolved red-team challenge flagged for human review. Simulation and decision still run; policy cannot be LOW_RISK while it is open.";
      await deps.onProgress?.("human_review", { status: "PARTIAL", updatedAt: nowIso(), detail });
      const event = await emitEvent({ type: "HUMAN_REVIEW_REQUIRED", nodeId: "human_review", summary: detail });
      return { errors: [detail], completedStages: ["human_review"], events: [event] };
    })
    .addNode("simulation", tracked("simulation")).addNode("decision", tracked("decision"))
    .addNode("evaluate_policy", async graph => {
      const policy = evaluatePolicy(assembleState(graph), (deps.now ?? Date.now)());
      const policyEvent = await emitEvent({
        type: "POLICY_EVALUATED",
        nodeId: "evaluate_policy",
        summary: `Policy evaluated: ${policy.analysisRecommendation} (decision=${policy.decision}).`,
        metadata: { score: policy.score, analysisRecommendation: policy.analysisRecommendation },
      });
      await deps.onProgress?.("policy", { status: "SUCCEEDED", updatedAt: policy.timestamp, detail: `Policy evaluated: ${policy.analysisRecommendation}.` });
      return { policy, completedStages: ["policy"], events: [policyEvent] };
    })
    .addNode("record_final_decision", async graph => {
      await deps.onDecision?.(graph.policy);
      const event = await emitEvent({ type: "POLICY_EVALUATED", nodeId: "record_final_decision", summary: `Final decision: ${graph.policy.decision}. HCS proof remains a separate execution requirement.` });
      return { events: [event] };
    })
    .addNode("return_report", async () => {
      const event = await emitEvent({ type: "INVESTIGATION_COMPLETED", nodeId: "return_report", summary: "Analysis assembled for persistence and user review. Execution authorization is separate." });
      return { events: [event] };
    })
    .addEdge(START, "market").addEdge(START, "security").addEdge(START, "liquidity")
    .addEdge(["market", "security", "liquidity"], "merge_commit")
    .addEdge("merge_commit", "sign_reports")
    .addEdge("sign_reports", "commit_prediction")
    .addEdge("commit_prediction", "collaborate_agents")
    .addEdge("collaborate_agents", "redteam")
    .addConditionalEdges("redteam", (graph: typeof GraphState.State) => {
      const hasOpen = graph.redTeamChallenges.some(c => c.resolutionStatus === "REINVESTIGATION_REQUESTED");
      if (hasOpen && deps.enableReinvestigation !== false && graph.reinvestigationRound < maxReinvestigationRounds) {
        return "targeted_reinvestigation";
      }
      if (graph.redTeamChallenges.some(c => c.resolutionStatus !== "ADDRESSED")) return "human_review";
      return "simulation";
    }, {
      human_review: "human_review",
      targeted_reinvestigation: "targeted_reinvestigation",
      simulation: "simulation",
    })
    .addEdge("targeted_reinvestigation", "redteam")
    .addEdge("human_review", "simulation")
    .addEdge("simulation", "decision").addEdge("decision", "evaluate_policy").addEdge("evaluate_policy", "record_final_decision").addEdge("record_final_decision", "return_report").addEdge("return_report", END)
    .compile();
}

export async function runInvestigation(tokenSymbol: string, tokenAddress: string, chainId = 296,
  deps: InvestigationDependencies = {}): Promise<InvestigationResult> {
  const request = AnalysisRequestSchema.parse({ tokenSymbol, tokenAddress, chainId });
  let now = (deps.now ?? Date.now)();
  let observations = {};
  const errors: string[] = [];
  try {
    const raw = deps.loadObservations ? await bounded(signal => deps.loadObservations!(request, signal), deps.timeoutMs ?? 10_000) : {};
    now = (deps.now ?? Date.now)();
    observations = validateObservations(raw, request, now);
  } catch { errors.push("Observation adapter unavailable or returned invalid evidence"); }
  const input: InvestigationState = { ...request, investigationId: deps.investigationId, observations, analysisAt: new Date(now).toISOString(), errors: [] };
  const graph = createInvestigationGraph(deps);
  const drawable = await graph.getGraphAsync({});
  await deps.onTopology?.(GraphTopologySchema.parse({ nodes: Object.keys(drawable.nodes),
    edges: drawable.edges.map(edge => ({ source: edge.source, target: edge.target, conditional: Boolean(edge.conditional) })),
    mermaid: drawable.drawMermaid(),
  }));
  const result = await graph.invoke({ input, errors }, { recursionLimit: 40 });
  return {
    ...input,
    ...result.updates,
    ...result.revisedReports,
    reportIdentities: { ...result.updates.reportIdentities, ...result.revisedReports.reportIdentities },
    evidenceRegistry: result.evidenceRegistry,
    agentMessages: result.agentMessages,
    reportVersions: result.reportVersions,
    redTeamChallenges: result.redTeamChallenges,
    collaborationRound: result.collaborationRound,
    reinvestigationRound: result.reinvestigationRound,
    usageMetrics: result.usageMetrics,
    events: result.events,
    errors: result.errors,
    policy: result.policy,
    completedStages: result.completedStages,
  };
}
