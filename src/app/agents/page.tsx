import type { Metadata } from "next";
import { Icon } from "@/components/Icon";
import { agentRoles } from "@/lib/agentRoles";
import { readEnsRoster } from "@/modules/ens/readRoster";
import { loadAgentReputation, reputationLabel, type AgentReputation } from "@/lib/agent-reputation";

export const metadata: Metadata = { title: "Agents | AURA" };

export const dynamic = "force-dynamic";

export default async function AgentsPage() {
  const identities = await readEnsRoster();
  const identityByRole = new Map<string, (typeof identities)[number]>(identities.map(identity => [identity.role, identity]));
  const reputationByRole = new Map<string, AgentReputation>(await Promise.all(identities.map(async identity => [identity.role, await loadAgentReputation(identity)] as const)));
  return (
    <>
      <div className="breadcrumb">Workspace <span>/</span> Agents</div>
      <section className="page-intro"><div><p className="eyebrow">SPECIALIST AGENTS</p><h1>Six perspectives.<br /><span>One accountable review.</span></h1><p>Explore the roles behind an investigation. Live identities, signed<br className="desktop-break" /> reports and evaluated forecasts make each agent&apos;s work attributable.</p></div><span className="environment-label"><Icon name="agents" size={15} />Role directory</span></section>
      {identities.length === 0 && (
        <div className="availability-notice"><Icon name="shield" size={16} /><p><strong>Live ENS roster unavailable.</strong> The specialist roles are shown below. No ENS identities could be loaded.</p></div>
      )}
      <section className="panel roster-panel" aria-labelledby="roster-title">
        <div className="table-heading"><div><h2 id="roster-title">Agent roster</h2><p>Specialist responsibilities for the six-agent review.</p></div><span className="subtle-badge">{identities.length} / {agentRoles.length} live identities</span></div>
        <div className="table-scroll"><table className="data-table agent-table"><thead><tr><th scope="col">Role</th><th scope="col">Focus</th><th scope="col">ENS identity</th><th scope="col">Evaluations / score</th></tr></thead><tbody>
          {agentRoles.map(role => {
            const identity = identityByRole.get(role.id);
            return (
              <tr key={role.id}>
                <th scope="row"><span className="roster-role"><span className="roster-icon"><Icon name={role.icon} size={19} /></span>{role.name}</span></th>
                <td>{role.focus}</td>
                <td>{identity ? (
                  <div>
                    <strong>{identity.ensName}</strong>
                    <div>Signer <code>{identity.signingAddress}</code></div>
                    <div>{identity.capabilities.join(", ")} · v{identity.version}</div>
                    <div>Sepolia block {identity.resolvedAtBlock}</div>
                  </div>
                ) : <span className="unavailable-value">Unavailable</span>}</td>
                <td>{(() => { const reputation = reputationByRole.get(role.id); return reputation?.status === "AVAILABLE" ? reputationLabel(reputation) : <span className="unavailable-value">Unavailable</span>; })()}</td>
              </tr>
            );
          })}
        </tbody></table></div>
        <div className="review-note"><Icon name="lock" size={15} />An unresolved identity cannot verify a report or authorize a trade.</div>
      </section>
      <section className="accountability" aria-labelledby="identity-title"><div className="section-heading"><h2 id="identity-title">From a role to a verifiable track record</h2><span>Identity, evidence and outcomes are separate checks.</span></div><div className="accountability-grid">
        <div className="lifecycle-card"><span className="lifecycle-icon"><Icon name="agents" /></span><h3>ENS identity</h3><p>Resolve the agent&apos;s name, role and signing address on Sepolia before trusting its report.</p></div>
        <div className="lifecycle-card"><span className="lifecycle-icon"><Icon name="file" /></span><h3>Signed evidence</h3><p>Bind each report and forecast to its signer, source evidence and recorded identity.</p></div>
        <div className="lifecycle-card"><span className="lifecycle-icon"><Icon name="chart" /></span><h3>Evaluated outcomes</h3><p>Show Brier scores with sample size and coverage after committed forecasts can be evaluated.</p></div>
      </div></section>
    </>
  );
}
