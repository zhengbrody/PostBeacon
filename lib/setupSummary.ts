import type { AgentStepId } from "./agentPlan";
import { shortCalendarDate } from "./dates";
import type { Fact, ProductProfile, SuccessContract } from "./types";
import type { ToolId, ToolStatus } from "./toolStatus";

/**
 * M29.2 what the short Diagnose page says in one line each: the fact counts,
 * the closed "More settings" row, why the one button cannot proceed, and the
 * status of the two closed review rows. Pure, so the page keeps no copy of it.
 */

interface FactCounts {
  /** Found on the page by a checked quote, or confirmed by the founder. */
  verified: number;
  inferred: number;
  unknown: number;
}

export function factCounts(facts: Fact[]): FactCounts {
  const count = (...statuses: Fact["status"][]) =>
    facts.filter((fact) => statuses.includes(fact.status)).length;
  return {
    verified: count("observed", "user-confirmed"),
    inferred: count("inferred"),
    unknown: count("unknown"),
  };
}

export const WEEKLY_BUDGETS: ReadonlyArray<{ label: string; minutes: number }> = [
  { label: "2 h/week", minutes: 120 },
  { label: "5 h/week", minutes: 300 },
  { label: "10 h/week", minutes: 600 },
  { label: "20 h/week", minutes: 1200 },
];

function weeklyBudgetLabel(minutes: number): string {
  const known = WEEKLY_BUDGETS.find((budget) => budget.minutes === minutes);
  if (known) return known.label;
  // Below one hour the budget is said in minutes, never rounded to "0 h".
  if (minutes < 60) return `${Math.round(minutes)} min/week`;
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `${hours} h/week`;
}

interface MoreSettings {
  successContract?: SuccessContract;
  launchDate: string;
  weeklyMinutes?: number;
  publisherVoice?: "brand" | "founder";
}

/**
 * The current value of every optional setting, in the order the open row
 * shows them. An unset value is named as unset, never left out, so the closed
 * row tells the founder what the plan will assume.
 */
export function moreSettingsSummary(settings: MoreSettings): string {
  const { successContract, launchDate, weeklyMinutes, publisherVoice } = settings;
  const parts: string[] = [];
  if (successContract) {
    const unit = successContract.primarySignal === "revenue" ? "$" : "";
    parts.push(
      successContract.baseline === undefined
        ? "No baseline"
        : `Baseline ${unit}${successContract.baseline}`
    );
  }
  parts.push(
    launchDate.trim() ? `Starts ${shortCalendarDate(launchDate.trim())}` : "Relative days"
  );
  parts.push(
    weeklyMinutes && weeklyMinutes > 0
      ? weeklyBudgetLabel(weeklyMinutes)
      : "No weekly budget"
  );
  parts.push(publisherVoice === "founder" ? "Founder voice" : "Brand voice");
  return parts.join(" · ");
}

/**
 * Why "Build focused strategy" cannot proceed, or null when it can. The rule
 * is the one the page already had: a primary goal is required.
 */
export function strategyBlocker(profile: Pick<ProductProfile, "conversionGoal">) {
  return profile.conversionGoal?.trim()
    ? null
    : "Choose a primary goal above. The strategy is ranked against it.";
}

/** The closed "Edit the diagnosis" row: how sure the reading of the page is. */
export function diagnosisRowStatus(
  profile: Pick<ProductProfile, "confidence">
): ToolStatus {
  if (!profile.confidence) return { text: "Name, audience, value", attention: false };
  return {
    text: `Our reading of the page · ${profile.confidence} confidence`,
    attention: profile.confidence === "low",
  };
}

/** The closed "Review all evidence" row: what is checked and what is not. */
export function evidenceRowStatus(facts: Fact[]): ToolStatus {
  const { verified, inferred, unknown } = factCounts(facts);
  const open = inferred + unknown;
  return {
    text: `${verified} verified · ${open} not verified`,
    attention: open > 0,
  };
}

/**
 * The closed Diagnose row an agent-plan step leads to. A plan link that lands
 * on Diagnose opens that row, so the founder arrives at the card the step is
 * about and not at a page that hides it.
 */
export function diagnoseToolForStep(stepId: AgentStepId): ToolId | undefined {
  if (stepId === "improve") return "weekly-task";
  if (stepId === "reach") return "outreach";
  return undefined;
}

/**
 * The example holds one prepared strategy. When the visitor has changed the
 * goal, that strategy was not ranked against it, and the page says so.
 */
export function exampleStrategyNotice(input: {
  demo: boolean;
  goal?: string;
  preparedGoal?: string;
}): string | null {
  const goal = input.goal?.trim();
  const prepared = input.preparedGoal?.trim();
  if (!input.demo || !goal || !prepared || goal === prepared) return null;
  return `Example: this strategy was prepared for the example's original goal (${prepared}), not for "${goal}". No request is made in the example.`;
}
