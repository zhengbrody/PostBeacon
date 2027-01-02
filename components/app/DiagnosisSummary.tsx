import { Card } from "@/components/ui/Card";
import type { Fact, ProductProfile } from "@/lib/types";
import { factCounts } from "@/lib/setupSummary";

function SummaryField({ label, value }: { label: string; value?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="mt-0.5 text-sm leading-snug text-neutral-100">
        {value?.trim() || <span className="text-neutral-500">Unknown</span>}
      </dd>
    </div>
  );
}

/** What the analysis found, in one glance: the three things the first
 * experiment depends on and how much of the record is actually verified. The
 * goal has its own section below; everything else is one closed row away. */
export function DiagnosisSummary({
  profile,
  facts,
}: {
  profile: ProductProfile;
  facts: Fact[];
}) {
  const { verified, inferred, unknown } = factCounts(facts);

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-base font-semibold text-neutral-100">What we found</h2>
        <p className="text-xs text-neutral-400">
          {verified} verified · {inferred} inferred · {unknown} unknown
        </p>
      </div>
      <dl className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,2fr)]">
        <SummaryField label="Product" value={profile.name} />
        <SummaryField label="Audience" value={profile.audience} />
        <SummaryField label="Main value" value={profile.valueProp} />
      </dl>
    </Card>
  );
}
