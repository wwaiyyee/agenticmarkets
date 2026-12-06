import { StoredInvestigation } from "@/components/StoredInvestigation";
export default async function InvestigationPage({ params }: { params: Promise<{ id: string }> }) {
  return <StoredInvestigation id={(await params).id} />;
}
