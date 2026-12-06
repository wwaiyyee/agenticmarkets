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
    <label htmlFor="stress-progress">{processed}/{stress.total} checks processed</label><progress id="stress-progress" aria-label="Stress checks processed" max={Math.max(1, stress.total)} value={processed} />
    <p><strong>{validation.passed} PASS · {validation.failed} FAIL</strong> — {validation.scenarioBreaches} measured breaches; {validation.missingEvidence} missing-evidence failures.</p>
    <p>{validation.decisionReady && validation.scenarioBreaches === 0 ? "Required checks passed. This is not a guarantee of profit or execution authorization." : "Decision readiness: FAIL. Failed checks or missing evidence prevent a favorable conclusion."} Missing evidence does not prove a financial loss.</p>
    <div className="analysis-coverage" role="img" aria-label={`${validation.passed} passes, ${validation.scenarioBreaches} measured breaches, ${validation.missingEvidence} missing evidence`}>
      <span style={{ width: `${validation.passed / Math.max(1, stress.total) * 100}%` }} /><span className="coverage-fail" style={{ width: `${validation.scenarioBreaches / Math.max(1, stress.total) * 100}%` }} /><span className="coverage-missing" style={{ width: `${validation.missingEvidence / Math.max(1, stress.total) * 100}%` }} />
    </div>
    {ordered.length > 0 && <><h4>Main findings</h4><ul>{ordered.slice(0, 4).map(item => <li key={`${item.missing}:${item.reason}`}><strong>{item.missing ? "Evidence gap" : "Scenario breach"} · {item.count} checks:</strong> {item.reason}</li>)}</ul>{ordered.length > 4 && <details><summary>{ordered.length - 4} additional grouped findings</summary><ul>{ordered.slice(4).map(item => <li key={`${item.missing}:${item.reason}`}>{item.missing ? "Evidence gap" : "Scenario breach"} · {item.count} checks: {item.reason}</li>)}</ul></details>}</>}
    <p>All {stress.total} fixed checks remain in the backend record. The summary groups repeated findings instead of listing every question.</p>
  </section>;
}
