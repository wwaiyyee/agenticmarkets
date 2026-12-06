import Link from "next/link";
import { InvestigationWorkspace } from "@/components/InvestigationWorkspace";
import { Icon } from "@/components/Icon";

export default function Home() {
  return (
    <>
      <div className="breadcrumb">Workspace <span>/</span> New investigation</div>
      <section className="page-intro investigate-intro"><div><p className="eyebrow">EVIDENCE BEFORE EXECUTION</p><h1>A clearer view <span>before every trade.</span></h1><p>Prepare a trade for six specialist reviews and an auditable decision.</p></div><span className="environment-label"><Icon name="shield" size={15} />Testnet workspace</span></section>
      <div className="workflow-overview" aria-label="Planned investigation flow"><div><span className="flow-symbol">ℏ</span><p><strong>Connect on Hedera</strong><span>Wallet connection &amp; audit trail</span></p></div><span className="flow-line" /><div><span className="flow-symbol"><Icon name="agents" size={19} /></span><p><strong>Investigate with six agents</strong><span>Evidence, challenge &amp; policy</span></p></div><span className="flow-line" /><div><span className="flow-symbol"><Icon name="swap" size={19} /></span><p><strong>Review before execution</strong><span>A separate, authorized swap step</span></p></div></div>
      <div className="availability-notice"><Icon name="clock" size={16} /><p><strong>Live read-only trade analysis.</strong> Sign in to collect a supported Testnet quote, specialist findings and verified Liquidity identity. Results are saved privately. Execution and economic eligibility remain separately gated.</p></div>
      <p><Link className="button button-secondary" href="/demo">Explore the six-agent walkthrough →</Link></p>
      <InvestigationWorkspace />
    </>
  );
}
