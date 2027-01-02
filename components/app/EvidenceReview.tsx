import { ToolDisclosure } from "@/components/app/results/ToolDisclosure";
import { evidenceRowStatus } from "@/lib/setupSummary";
import type { Fact } from "@/lib/types";

/** One closed row owns the detailed proof surface so Diagnose stays short
 * without weakening the Fact Ledger: its status says how much is unverified. */
export function EvidenceReview({
  facts,
  children,
}: {
  facts: Fact[];
  children: React.ReactNode;
}) {
  return (
    <ToolDisclosure
      title="Review all evidence"
      status={evidenceRowStatus(facts)}
      autoOpen={false}
    >
      <div className="space-y-5">{children}</div>
    </ToolDisclosure>
  );
}
