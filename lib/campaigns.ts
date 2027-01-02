import { clipString } from "./coerce";
import { experimentLifecycle } from "./execution";
import { effectiveExperimentVerdict, outcomeVerdict } from "./experimentHistory";
import { checkpointLabel, verdictLabel } from "./resultLabels";
import { roundCheckInStates, roundHandedOverAt } from "./round";
import type { Experiment, GenerateResult, Round, WorkspaceState } from "./types";

/**
 * M30 Campaigns as a projection: what is being worked on, what is over and
 * the updates, each read from the plan and the founder's own records. Nothing
 * here is stored, and a status never says more than a record does.
 */

/** Where a row leads. The page turns it into one of its existing openings. */
export type CampaignTarget =
  | { kind: "draft"; platformId: string; postIdx: number }
  | { kind: "record"; experimentId: string; checkpoint: "24h" | "72h" }
  | { kind: "result"; experimentId: string }
  | { kind: "update" };

export interface CampaignRow {
  id: string;
  title: string;
  status: string;
  /** The founder has something to do here now. */
  attention: boolean;
  actionLabel: string;
  target: CampaignTarget;
}

export interface Campaigns {
  /** Drafts ready to post, posts waiting for a check, and checks that are open. */
  current: CampaignRow[];
  /** Posts whose deciding result is in or that were stopped, newest first. */
  past: CampaignRow[];
  /** Updates announced with the update flow, newest first. */
  updates: CampaignRow[];
}

const quote = (text: string) => `“${clipString(text.trim(), 70)}”`;
const newestFirst = (a: string, b: string) => Date.parse(b) - Date.parse(a);

function pastStatus(experiment: Experiment, earlier: boolean): string {
  const read = outcomeVerdict(experiment);
  const verdict = read?.verdict ?? effectiveExperimentVerdict(experiment);
  const window = experiment.successContract?.evaluationWindow ?? "72h";
  const said =
    experiment.status === "stopped" && verdict?.assessment !== "invalidated"
      ? "Stopped by you"
      : verdict
        ? `${read ? checkpointLabel(read.outcome.checkpoint, window) : "Older result"}: ${verdictLabel(verdict)}`
        : "No result recorded";
  return earlier ? `Earlier plan · ${said}` : said;
}

function updateStatus(round: Round, now: Date): string {
  if (round.status === "archived") return "Archived";
  if (round.status === "draft")
    return round.invitation ? "Wording ready for your review" : "Started, no wording yet";
  if (!roundHandedOverAt(round)) return "Confirmed, not posted or sent yet";
  const due = roundCheckInStates(round, now).find((entry) => entry.state === "due");
  return due
    ? `Posted or sent by you · ${due.checkpoint} check-in is open`
    : "Posted or sent by you";
}

export function deriveCampaigns(
  input: {
    result: Pick<GenerateResult, "content">;
    workspace: Pick<
      WorkspaceState,
      "experiments" | "archivedExperiments" | "plannedExperiments" | "rounds"
    >;
    posted: Record<string, boolean>;
  },
  now: Date
): Campaigns {
  const { result, workspace, posted } = input;
  const current: CampaignRow[] = [];
  const past: CampaignRow[] = [];

  const live = [...workspace.experiments].sort((a, b) =>
    newestFirst(a.publishedAt, b.publishedAt)
  );
  for (const experiment of live) {
    const title = `${experiment.platformName}: ${quote(experiment.variant)}`;
    const lifecycle = experimentLifecycle(experiment, now);
    if (lifecycle.complete) {
      past.push({
        id: `post:${experiment.id}`,
        title,
        status: pastStatus(experiment, false),
        attention: false,
        actionLabel: "See result",
        target: { kind: "result", experimentId: experiment.id },
      });
      continue;
    }
    current.push(
      lifecycle.due && lifecycle.nextCheckpoint
        ? {
            id: `post:${experiment.id}`,
            title,
            status: `Posted by you · ${lifecycle.nextCheckpoint} check is open`,
            attention: true,
            actionLabel: `Add ${lifecycle.nextCheckpoint} results`,
            target: {
              kind: "record",
              experimentId: experiment.id,
              checkpoint: lifecycle.nextCheckpoint,
            },
          }
        : {
            id: `post:${experiment.id}`,
            title,
            status: `Posted by you · ${lifecycle.nextCheckpoint ?? "next"} check opens in ${lifecycle.countdown ?? "a while"}`,
            attention: false,
            actionLabel: "See status",
            target: { kind: "result", experimentId: experiment.id },
          }
    );
  }
  for (const experiment of [...(workspace.archivedExperiments ?? [])].sort((a, b) =>
    newestFirst(a.publishedAt, b.publishedAt)
  ))
    past.push({
      id: `earlier:${experiment.id}`,
      title: `${experiment.platformName}: ${quote(experiment.variant)}`,
      status: pastStatus(experiment, true),
      attention: false,
      actionLabel: "See result",
      target: { kind: "result", experimentId: experiment.id },
    });

  // One row per channel: its first draft that is neither posted nor already
  // listed under "Up next".
  const taken = new Set<string>();
  for (const experiment of workspace.experiments)
    taken.add(`${experiment.platformId}-${experiment.postIdx}`);
  for (const plan of workspace.plannedExperiments ?? [])
    if (plan.status !== "cancelled" && plan.postIdx !== undefined)
      taken.add(`${plan.platformId}-${plan.postIdx}`);
  for (const channel of result.content) {
    const open = channel.posts
      .map((post, postIdx) => ({ post, postIdx }))
      .filter(({ postIdx }) => {
        const key = `${channel.platformId}-${postIdx}`;
        return !posted[key] && !taken.has(key);
      });
    if (!open.length) continue;
    const [{ post, postIdx }] = open;
    current.push({
      id: `draft:${channel.platformId}`,
      title: `${channel.platformName}: ${quote(post.hook)}`,
      status: open.length > 1 ? `Draft ready · ${open.length} versions` : "Draft ready",
      attention: false,
      actionLabel: "Open draft",
      target: { kind: "draft", platformId: channel.platformId, postIdx },
    });
  }

  const updates = [...(workspace.rounds ?? [])]
    .sort((a, b) => newestFirst(a.updatedAt, b.updatedAt))
    .map((round): CampaignRow => {
      const status = updateStatus(round, now);
      return {
        id: `update:${round.id}`,
        title: quote(round.change),
        status,
        attention: round.status === "draft" || status.endsWith("is open"),
        actionLabel: "Open update",
        target: { kind: "update" },
      };
    });

  // What needs the founder leads.
  current.sort((a, b) => Number(b.attention) - Number(a.attention));
  return { current, past, updates };
}
