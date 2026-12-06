import type { Metadata } from "next";
import { Icon } from "@/components/Icon";
import { agentRoles } from "@/lib/agentRoles";
import { readEnsRoster } from "@/modules/ens/readRoster";
import styles from "./agents.module.css";

export const metadata: Metadata = { title: "Agents | AURA" };

export const dynamic = "force-dynamic";

const descriptions: Record<string, string> = {
  market: "Checks price trends and forecasts market moves.",
  security: "Looks for token risks and unusual permissions.",
  liquidity: "Checks swap prices and how much a trade could move them.",
  redteam: "Challenges assumptions and looks for missing evidence.",
  simulation: "Tests what could happen if market conditions change.",
  decision: "Weighs the findings and recommends a next step.",
};

export default async function AgentsPage() {
  const identities = await readEnsRoster();
  const identityByRole = new Map<string, (typeof identities)[number]>(identities.map(identity => [identity.role, identity]));
  return (
    <>
      <section className="page-intro">
        <div><h1>Agents</h1><p>Meet the specialists who check your trade.</p></div>
        <span className="subtle-badge">{identities.length} / {agentRoles.length} live ENS identities</span>
      </section>
      {identities.length === 0 && (
        <div className="availability-notice">
          <Icon name="shield" size={16} />
          <p><strong>Agent identities could not be loaded.</strong> Reload the page to try again.</p>
        </div>
      )}
      <ul className={styles.roster} role="list" aria-label="Trade specialists">
        {agentRoles.map(role => {
          const identity = identityByRole.get(role.id);
          return (
            <li key={role.id} className={`panel ${styles.agent}`}>
              <div className={styles.heading}>
                <span className="roster-icon" aria-hidden="true"><Icon name={role.icon} size={19} /></span>
                <h2>{role.name}</h2>
              </div>
              <p className={styles.purpose}>{descriptions[role.id] ?? role.focus}</p>
              {identity ? (
                <>
                  <p className={styles.identity}>{identity.ensName}</p>
                  <details className={styles.verification}>
                    <summary>Verification details<span className="sr-only"> for {role.name}</span></summary>
                    <dl>
                      <div><dt>Signing address</dt><dd><code>{identity.signingAddress}</code></dd></div>
                      <div><dt>Capabilities</dt><dd>{identity.capabilities.join(", ") || "None listed"}</dd></div>
                      <div><dt>Version</dt><dd>{identity.version}</dd></div>
                      <div><dt>Sepolia block</dt><dd>{identity.resolvedAtBlock}</dd></div>
                    </dl>
                  </details>
                </>
              ) : <p className="unavailable-value">Identity unavailable</p>}
            </li>
          );
        })}
      </ul>
    </>
  );
}
