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
  reportIdentity?: ReportIdentityDependencies;
  /** Forecast signing/commitment joins all three specialists before adversarial review. */
  afterSpecialists?: (state: InvestigationState) => Promise<void>;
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
  errors: Annotation<string[]>({ reducer: (a, b) => [...new Set([...a, ...b])], default: () => [] }),
  completedStages: Annotation<string[]>({ reducer: (a, b) => [...a, ...b], default: () => [] }),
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
  const investigationId = deps.investigationId ?? randomUUID();
  const timeout = deps.timeoutMs ?? 10_000;
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 30_000) throw new Error("Invalid analysis timeout");
  const node = (role: Role) => async (graph: typeof GraphState.State) => {
    const state = { ...graph.input, ...graph.updates, errors: graph.errors };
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
            update.marketReport = { ...update.marketReport, reasoning: update.marketReport.reasoning + ` Learned range probability: ${prediction.probabilityBps}/10000, model ${prediction.modelId}@${prediction.modelVersion}. Unsigned and uncommitted; not execution evidence.` };
          } catch { update.errors = [...(update.errors ?? []), "Pretrained inference unavailable; technical baseline retained"]; }
        }
        return update;
      }, timeout);
      const report = InternalReportSchema.parse(output[key]);
      if (report.role !== role) throw new Error("Specialist role mismatch");
      for (const field of Object.keys(output)) if (field !== "errors" && !ownedOutputs[role].includes(field)) throw new Error("Specialist wrote unowned state");
      const { errors = [], ...updates } = output;
      if (deps.reportIdentity) {
        try {
          const signedReport = await bounded(() => signAgentReport(state, report, investigationId, deps.reportIdentity!), timeout);
          updates.reportIdentities = { [role]: { status: "VERIFIED", signedReport } };
          if (role === "liquidity") updates.liquidityIdentity = { status: "VERIFIED", signedReport };
        } catch {
          updates.reportIdentities = { [role]: { status: "FAILED", reason: "Matching ENS signer or verifiable source-backed report is unavailable." } };
          errors.push(`${role}: identity verification unavailable; findings retained for review only`);
        }
      }
      if (role === "liquidity" && deps.liquidityIdentity && !deps.reportIdentity) {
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
      return { updates, errors, completedStages: [role] };
    } catch {
      return { updates: { [key]: unavailable(role, `${role} analysis failed, timed out or returned invalid output.`, state) },
        errors: [`${role}: analysis unavailable`], completedStages: [role] };
    }
  };
  const tracked = (role: Role) => async (graph: typeof GraphState.State) => {
    const updatedAt = () => new Date((deps.now ?? Date.now)()).toISOString();
    await deps.onProgress?.(role, { status: "RUNNING", updatedAt: updatedAt(), detail: `${role} agent is processing source evidence.` });
    const result = await node(role)(graph);
    const updates: Partial<InvestigationState> = result.updates;
    const report = InternalReportSchema.parse(updates[`${role}Report`]);
    await deps.onProgress?.(role, { status: report.status === "AVAILABLE" ? "SUCCEEDED" : report.status === "PARTIAL" ? "PARTIAL" : "FAILED", updatedAt: updatedAt(),
      detail: report.status === "AVAILABLE" ? `${role} report saved for downstream review.` : `${role} agent completed with ${report.status.toLowerCase()} evidence; its limitations remain in the report.` });
    return result;
  };
  return new StateGraph(GraphState)
    .addNode("market", tracked("market")).addNode("security", tracked("security")).addNode("liquidity", tracked("liquidity"))
    .addNode("redteam", tracked("redteam")).addNode("simulation", tracked("simulation")).addNode("decision", tracked("decision"))
    .addNode("merge_commit", async graph => {
      await deps.afterSpecialists?.({ ...graph.input, ...graph.updates, errors: graph.errors });
      return {};
    })
    .addNode("evaluate_policy", async graph => {
      const policy = evaluatePolicy({ ...graph.input, ...graph.updates, errors: graph.errors }, (deps.now ?? Date.now)());
      await deps.onProgress?.("policy", { status: "SUCCEEDED", updatedAt: policy.timestamp, detail: `Policy evaluated: ${policy.analysisRecommendation}.` });
      return { policy, completedStages: ["policy"] };
    })
    .addEdge(START, "market").addEdge(START, "security").addEdge(START, "liquidity")
    .addEdge(["market", "security", "liquidity"], "merge_commit").addEdge("merge_commit", "redteam")
    .addEdge("redteam", "simulation").addEdge("simulation", "decision").addEdge("decision", "evaluate_policy").addEdge("evaluate_policy", END)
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
  const input: InvestigationState = { ...request, observations, analysisAt: new Date(now).toISOString(), errors: [] };
  const result = await createInvestigationGraph(deps).invoke({ input, errors }, { recursionLimit: 12 });
  return { ...input, ...result.updates, errors: result.errors, policy: result.policy, completedStages: result.completedStages };
}
