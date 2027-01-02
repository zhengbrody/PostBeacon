"use client";

import type { ComponentProps } from "react";
import { BufferPublishingCard } from "@/components/app/results/BufferPublishingCard";
import { DailyResearchMission } from "@/components/app/results/DailyResearchMission";
import { OpportunityWorkbench } from "@/components/app/results/OpportunityWorkbench";
import type { ToolId } from "@/lib/toolStatus";
import type { GenerateResult, WorkspaceState } from "@/lib/types";

type Workbench = ComponentProps<typeof OpportunityWorkbench>;
type Daily = ComponentProps<typeof DailyResearchMission>;
type Publishing = ComponentProps<typeof BufferPublishingCard>;

/**
 * The card inside one Agent-surface tool row: the trial invitation, the daily
 * search or scheduled posting. Each is keyed to the account, project and
 * example flag, so none carries its state into another project.
 */
export function AgentToolCard({
  id,
  ownerId,
  projectId,
  demo,
  profile,
  facts,
  contract,
  bannedClaims,
  productUrl,
  provider,
  workspace,
  result,
  loading,
  agent,
  active,
  onReviewAgent,
  onOpenToday,
  onResearch,
  onClear,
  onQueue,
  onDailyStatus,
  onMission,
  onPublishingStatus,
}: {
  id: ToolId;
  ownerId: Daily["ownerId"];
  projectId: string;
  demo: boolean;
  profile: Workbench["profile"];
  facts: Workbench["facts"];
  contract: Workbench["contract"];
  bannedClaims: Workbench["bannedClaims"];
  productUrl: string;
  provider: Workbench["provider"];
  workspace: WorkspaceState;
  result: GenerateResult;
  loading: boolean;
  agent: NonNullable<Workbench["agent"]>;
  /** Scheduled posting reads its server state only on Home and Agent. */
  active: boolean;
  onReviewAgent: Workbench["onReviewAgent"];
  onOpenToday: Workbench["onOpenToday"];
  onResearch: Workbench["onResearch"];
  onClear: Workbench["onClear"];
  onQueue: Workbench["onQueue"];
  onDailyStatus: Daily["onStatus"];
  onMission: Daily["onMission"];
  onPublishingStatus: Publishing["onStatus"];
}) {
  if (id === "trial-kit")
    return (
      <OpportunityWorkbench
        key={`${projectId}:${productUrl}:${demo}`}
        profile={profile}
        facts={facts}
        contract={contract}
        bannedClaims={bannedClaims}
        productUrl={productUrl}
        provider={provider}
        research={workspace.opportunityResearch}
        queue={workspace.plannedExperiments ?? []}
        draftCounts={Object.fromEntries(
          result.content.map((c) => [c.platformId, c.posts.length])
        )}
        loading={loading}
        demo={demo}
        agent={agent}
        onReviewAgent={onReviewAgent}
        onOpenToday={onOpenToday}
        onResearch={onResearch}
        onClear={onClear}
        onQueue={onQueue}
      />
    );
  if (id === "daily-research")
    return (
      <DailyResearchMission
        key={`daily:${ownerId ?? ""}:${projectId}:${demo}`}
        ownerId={ownerId}
        projectId={projectId}
        demo={demo}
        profile={profile}
        facts={facts}
        contract={contract}
        productUrl={productUrl}
        bannedClaims={bannedClaims}
        initialBrief={workspace.opportunityResearch?.input}
        onRunsChanged={agent.refresh}
        onStatus={onDailyStatus}
        onMission={onMission}
      />
    );
  return (
    <BufferPublishingCard
      key={`publishing:${ownerId ?? ""}:${projectId}:${demo}`}
      ownerId={ownerId}
      projectId={projectId}
      demo={demo}
      result={result}
      profile={profile}
      facts={facts}
      contract={contract}
      plans={workspace.plannedExperiments ?? []}
      bannedClaims={bannedClaims}
      productUrl={productUrl}
      onStatus={onPublishingStatus}
      active={active}
    />
  );
}
