import { ProgressBar } from "./ProgressBar";
import type { AnalysisResult } from "@/lib/analysis-result-schema";
export function StressSummary({ stress }: { stress: AnalysisResult["stressResults"] }) {
  if (!stress) return <section aria-label="Stress validation summary"><h3>Stress validation</h3><p>Simulation was not run. Unresolved evidence requires review.</p></section>;
  const validation = stress.validation ?? { passed: stress.passed, failed: stress.failed + stress.unavailable, missingEvidence: stress.unavailable, scenarioBreaches: stress.failed, decisionReady: stress.unavailable === 0 && stress.failed === 0 };
  const processed = Math.min(stress.total, stress.results.length);
  const findings = new Map<string, { reason: string; count: number; missing: boolean }>();
  for (const item of stress.results) {
    if (item.validationStatus === "PASS" || (!item.validationStatus && item.status === "PASS")) continue;
    const missing = item.failureKind === "MISSING_EVIDENCE" || item.status === "UNAVAILABLE";
    const key = `${missing}:${item.reason}`, previous = findings.get(key);
    findings.set(key, { reason: item.reason, count: (previous?.count ?? 0) + 1, missing });
  }
  const ordered = [...findings.values()].sort((a, b) => Number(a.missing) - Number(b.missing) || b.count - a.count);
  return <section className="analysis-stress" aria-label="Stress validation summary"><h3>Stress validation</h3>
    <p>{processed}/{stress.total} checks processed</p><ProgressBar label="Stress checks processed" max={Math.max(1, stress.total)} value={processed} />
    <p><strong>{validation.passed} PASS · {validation.failed} FAIL</strong> — {validation.scenarioBreaches} measured breaches; {validation.missingEvidence} missing-evidence failures.</p>
    <p>{validation.decisionReady && validation.scenarioBreaches === 0 ? "Required checks passed. This is not a guarantee of profit or execution authorization." : "Decision readiness: FAIL. Failed checks or missing evidence prevent a favorable conclusion."} Missing evidence does not prove a financial loss.</p>
    <div className="analysis-coverage" role="img" aria-label={`${validation.passed} passes, ${validation.scenarioBreaches} measured breaches, ${validation.missingEvidence} missing evidence`}>
      <span style={{ width: `${validation.passed / Math.max(1, stress.total) * 100}%` }} /><span className="coverage-fail" style={{ width: `${validation.scenarioBreaches / Math.max(1, stress.total) * 100}%` }} /><span className="coverage-missing" style={{ width: `${validation.missingEvidence / Math.max(1, stress.total) * 100}%` }} />
    </div>
    {ordered.length > 0 && <><h4>Grouped findings</h4><ul>{ordered.map(item => <li key={`${item.missing}:${item.reason}`}><strong>{item.missing ? "Evidence gap" : "Scenario breach"} · {item.count} checks:</strong> {item.reason}</li>)}</ul></>}
    <h4>All recorded checks ({stress.results.length}/{stress.total})</h4>
    <ol className="stress-results">{stress.results.map(item => <li key={item.id}><h5>{item.id} · {item.question}</h5><p>{item.validationStatus ?? item.status}{item.category ? ` · ${item.category}` : ""}{item.failureKind ? ` · ${item.failureKind}` : ""}</p><p>{item.reason}</p>{item.metrics && <dl>{Object.entries(item.metrics).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}</li>)}</ol>
    {stress.results.length === 0 && <p>No individual stress results are recorded yet.</p>}
  </section>;
}
