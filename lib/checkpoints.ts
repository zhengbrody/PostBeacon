/**
 * The two scheduled check-ins every founder-reported handoff shares: 24 and 72
 * hours after the moment the founder recorded it. One leaf module, so an
 * experiment and a round cannot drift apart on when a check-in opens.
 */

export const HOUR = 3_600_000;

export type ScheduledCheckpoint = "24h" | "72h";

export const SCHEDULED_CHECKPOINTS: readonly ScheduledCheckpoint[] = ["24h", "72h"];

/** When a check-in opens, in epoch milliseconds. Due means `now >= this`. */
export function checkpointDueMs(startedAt: string, checkpoint: ScheduledCheckpoint) {
  return new Date(startedAt).getTime() + (checkpoint === "24h" ? 24 : 72) * HOUR;
}
