"use client";

import type { ReactNode } from "react";
import { Card } from "@/components/ui/Card";
import { Disclosure } from "@/components/ui/Disclosure";
import type { CampaignRow, Campaigns, CampaignTarget } from "@/lib/campaigns";

const SHOWN_PAST = 6;

function Rows({
  rows,
  label,
  onOpen,
}: {
  rows: CampaignRow[];
  label: string;
  onOpen: (target: CampaignTarget) => void;
}) {
  return (
    <ul className="divide-y divide-line" aria-label={label}>
      {rows.map((row) => (
        <li key={row.id}>
          <button
            type="button"
            onClick={() => onOpen(row.target)}
            className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 py-2.5 text-left hover:bg-white/5"
          >
            <span className="min-w-0 flex-1 basis-64">
              <span className="block break-words text-[15px] font-medium text-neutral-100">
                {row.title}
              </span>
              <span
                className={`block text-[13px] ${
                  row.attention ? "text-accent-200" : "text-neutral-400"
                }`}
              >
                {row.status}
              </span>
            </span>
            <span className="text-sm font-medium text-accent-300">{row.actionLabel}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Section({
  id,
  title,
  empty,
  count,
  children,
}: {
  id: string;
  title: string;
  empty: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="text-base font-semibold text-neutral-100">
        {title}
      </h2>
      {count > 0 ? (
        <div className="mt-1">{children}</div>
      ) : (
        <p className="mt-1 text-sm text-neutral-400">{empty}</p>
      )}
    </section>
  );
}

/**
 * Campaigns (M30): the posts and updates themselves, by where they stand.
 * Every row opens the draft, the check or the result it names. `upNext` is
 * the existing queue of posts the founder chose to do next.
 */
export function CampaignsList({
  campaigns,
  upNext,
  onOpen,
}: {
  campaigns: Campaigns;
  upNext?: ReactNode;
  onOpen: (target: CampaignTarget) => void;
}) {
  const { current, past, updates } = campaigns;
  return (
    <Card className="no-print space-y-6 p-5 sm:p-6">
      <Section
        id="campaigns-current"
        title="Now"
        count={current.length}
        empty="Nothing is in progress. A draft appears here when one is written."
      >
        <Rows rows={current} label="In progress" onOpen={onOpen} />
      </Section>
      {upNext}
      <Section
        id="campaigns-past"
        title="Past posts"
        count={past.length}
        empty="No post has a deciding result yet."
      >
        <Rows rows={past.slice(0, SHOWN_PAST)} label="Past posts" onOpen={onOpen} />
        {past.length > SHOWN_PAST && (
          <Disclosure label={`Show all (${past.length})`} className="mt-2">
            <div className="px-3">
              <Rows
                rows={past.slice(SHOWN_PAST)}
                label="Earlier past posts"
                onOpen={onOpen}
              />
            </div>
          </Disclosure>
        )}
      </Section>
      <Section
        id="campaigns-updates"
        title="Updates"
        count={updates.length}
        empty="No update announced yet. Start one from Home with “New update”."
      >
        <Rows rows={updates} label="Updates" onOpen={onOpen} />
      </Section>
    </Card>
  );
}
