import type { Metadata } from "next";
import { HistoryWorkspace } from "@/components/HistoryWorkspace";

export const metadata: Metadata = { title: "Reports | AURA" };

export default function HistoryPage() {
  return (
    <>
      <section className="page-intro">
        <div><h1>Your reports</h1><p>See how each trade check is progressing and open its results.</p></div>
      </section>
      <HistoryWorkspace />
    </>
  );
}
