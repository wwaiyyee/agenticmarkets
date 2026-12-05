import type { Metadata } from "next";
import { HistoryWorkspace } from "@/components/HistoryWorkspace";
import { Icon } from "@/components/Icon";

export const metadata: Metadata = { title: "History | AURA" };

export default function HistoryPage() {
  return (
    <>
      <div className="breadcrumb">Workspace <span>/</span> History</div>
      <section className="page-intro"><div><p className="eyebrow">YOUR AUDIT TRAIL</p><h1>Every investigation.<br /><span>A record to return to.</span></h1><p>Review your decisions, follow execution outcomes and revisit<br className="desktop-break" /> the evidence behind each committed prediction.</p></div><span className="environment-label"><Icon name="history" size={15} />Wallet-owned history</span></section>
      <HistoryWorkspace />
    </>
  );
}
