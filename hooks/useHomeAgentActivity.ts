"use client";

import { useMemo } from "react";
import {
  agentCenterInput,
  homeAgentSummary,
  type AgentCenterSource,
  type HomeAgentSummary,
} from "@/lib/agentInbox";

/** Exactly the records read below: a field added here is also added to the memo. */
type Source = Pick<
  AgentCenterSource,
  | "decision"
  | "launchDate"
  | "strategy"
  | "result"
  | "workspace"
  | "profile"
  | "facts"
  | "memory"
  | "productUrl"
  | "analysisReceipt"
  | "demo"
  | "runs"
  | "runsChecked"
  | "planLoading"
  | "planMessage"
  | "roundDrafting"
  | "contactsDrafting"
  | "taskPlanning"
  | "researchBusy"
  | "mission"
>;

/**
 * Home's "Agent activity": the Agent surface's own projections, read for the
 * move on screen. Recomputed only when one of the records it reads changes.
 */
export function useHomeAgentActivity(
  source: Source,
  now: Date,
  moveId: string
): HomeAgentSummary {
  const {
    decision,
    launchDate,
    strategy,
    result,
    workspace,
    profile,
    facts,
    memory,
    productUrl,
    analysisReceipt,
    demo,
    runs,
    runsChecked,
    planLoading,
    planMessage,
    roundDrafting,
    contactsDrafting,
    taskPlanning,
    researchBusy,
    mission,
  } = source;
  return useMemo(
    () =>
      homeAgentSummary(
        agentCenterInput({
          decision,
          launchDate,
          strategy,
          result,
          workspace,
          profile,
          facts,
          memory,
          productUrl,
          analysisReceipt,
          demo,
          runs,
          runsChecked,
          planLoading,
          planMessage,
          roundDrafting,
          contactsDrafting,
          taskPlanning,
          researchBusy,
          mission,
        }),
        now,
        moveId
      ),
    [
      decision,
      launchDate,
      strategy,
      result,
      workspace,
      profile,
      facts,
      memory,
      productUrl,
      analysisReceipt,
      demo,
      runs,
      runsChecked,
      planLoading,
      planMessage,
      roundDrafting,
      contactsDrafting,
      taskPlanning,
      researchBusy,
      mission,
      now,
      moveId,
    ]
  );
}
