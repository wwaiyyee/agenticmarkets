"use client";
import { useState } from "react";
import { z } from "zod";
import { useWalletSession } from "@/lib/wallet-session";
import { agentRoles } from "@/lib/agentRoles";
const InternalReportSchema = z.object({ status: z.enum(["AVAILABLE", "UNAVAILABLE"]), recommendation: z.enum(["APPROVE", "REJECT", "INVESTIGATE"]), riskScore: z.number().finite().optional(), reasoning: z.string(), evidence: z.array(z.object({ value: z.union([z.string(), z.number()]), source: z.string(), observedAt: z.string() })) });

const ResultSchema = z.object({
  providerFacts: z.unknown().optional(),
  completedStages: z.array(z.string()),
  marketReport: InternalReportSchema, securityReport: InternalReportSchema, liquidityReport: InternalReportSchema,
  redteamReport: InternalReportSchema, simulationReport: InternalReportSchema, decisionReport: InternalReportSchema,
  policy: z.object({ decision: z.string(), executionEligible: z.literal(false), executionBlockers: z.array(z.string()) }),
  stressResults: z.object({ total: z.number(), passed: z.number(), failed: z.number(), unavailable: z.number(), results: z.array(z.object({ id: z.string(), question: z.string(), status: z.string(), reason: z.string(), metrics: z.record(z.string(), z.string()).optional() })) }),
  errors: z.array(z.string()),
});
type Result = z.infer<typeof ResultSchema>;
export function LiveAgentRunner() {
  const session = useWalletSession();
  const [chain, setChain] = useState("296");
  const [symbol, setSymbol] = useState("");
  const [token, setToken] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(preview = false) {
    setPending(true); setError(null); setResult(null);
    try {
      const response = await fetch(preview ? "/api/analysis-preview" : "/api/investigate", preview ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ tokenSymbol: symbol, tokenAddress: token, chainId: Number(chain) }) });
      const body: unknown = await response.json();
      if (!response.ok) throw new Error(z.object({ error: z.string() }).parse(body).error);
      setResult(ResultSchema.parse(body));
    } catch (e) { setError(e instanceof Error ? e.message : "Analysis failed"); }
    finally { setPending(false); }
  }
  return <section className="panel demo-detail" aria-labelledby="live-run-title">
    <p className="eyebrow">READ-ONLY · UNSIGNED</p><h2 id="live-run-title">Run the six agents</h2>
    <p>ENS is not required to investigate. No swaps or signatures are submitted by this runner. Both networks use separate same-network trades; cross-network swaps are not supported.</p>
    <button type="button" className="button button-secondary" disabled={pending} onClick={() => void run(true)}>Inspect HBAR network and run graph</button>
    <p>The public inspection runs all stages without login. It has network facts, not a trade quote or price history; economic checks will explain their missing inputs.</p>
    <form onSubmit={event => { event.preventDefault(); void run(); }}>
      <div className="stress-controls"><label>Investigation network<select value={chain} onChange={e => { setChain(e.target.value); setResult(null); }}><option value="296">Hedera Testnet</option><option value="11155111">Ethereum Sepolia</option></select></label>
      <label>Token symbol<input value={symbol} required maxLength={32} onChange={e => setSymbol(e.target.value)} /></label>
      <label>Token ID or address<input value={token} required maxLength={80} placeholder={chain === "296" ? "HBAR or 0.0.x" : "0x…"} onChange={e => setToken(e.target.value)} /></label></div>
      {!session.authenticated && <button type="button" className="button button-secondary" disabled={!session.walletReady || session.pending} onClick={session.signIn}>Sign in to run agents</button>}
      <button type="submit" className="button button-primary" disabled={!session.authenticated || pending}>{pending ? "Running graph and provider checks…" : "Run read-only investigation"}</button>
    </form>
    {session.error && <p role="alert">{session.error}</p>}{error && <p role="alert">{error}</p>}
    {!session.walletReady && <p>Connect your wallet on Hedera Testnet in the header, then sign in. The investigation network is selected separately.</p>}
    {result && <div aria-live="polite"><h3>{result.completedStages.length} stages completed · policy {result.policy.decision}</h3><p>Execution ineligible: {result.policy.executionBlockers.join("; ")}</p>
      {result.providerFacts != null && <details open><summary>Actual network observations</summary><pre>{JSON.stringify(result.providerFacts, null, 2)}</pre></details>}
      {result.errors.map(item => <p key={item}>{item}</p>)}
      {agentRoles.map(role => { const report = result[`${role.id}Report` as "marketReport"]; return <details key={role.id} open><summary>{role.name}: {report.status} · {report.recommendation}{report.riskScore === undefined ? "" : ` · heuristic risk ${report.riskScore}/100`}</summary><p>{report.reasoning}</p><ul>{report.evidence.map((e, i) => <li key={i}>{String(e.value)} · {e.source} · {e.observedAt}</li>)}</ul></details>; })}
      <h3>Stress: {result.stressResults.passed} pass / {result.stressResults.failed} fail / {result.stressResults.unavailable} unavailable</h3>
      {result.stressResults.results.map(item => <details key={item.id}><summary>{item.id}: {item.status} — {item.question}</summary><p>{item.reason}</p>{item.metrics && <pre>{JSON.stringify(item.metrics, null, 2)}</pre>}</details>)}
    </div>}
  </section>;
}
