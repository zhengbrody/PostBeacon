export interface ProjectIdentity {
  name: string;
  detail: string;
  label: string;
}

function hostnameOf(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./i, "");
  } catch {
    return "saved project";
  }
}

function shortDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "date unknown";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
  }).format(date);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * What the operator's retention sweep means for a saved project, in the words a
 * founder reads beside the project list. Null when no sweep is configured.
 * The sweep deletes by last edit; opening a project is not an edit.
 */
export function retentionNotice(retentionDays: number | null | undefined): string | null {
  if (!retentionDays || retentionDays < 1) return null;
  return `A project is deleted ${retentionDays} days after its last edit. Opening it does not count as an edit; use "Save now" to keep one.`;
}

/**
 * Whole days before the sweep may delete this project, when that is a week or
 * less. Null when there is more time, no sweep, or no readable date.
 */
export function retentionDaysLeft(
  updatedAt: string,
  retentionDays: number | null | undefined,
  now: Date = new Date()
): number | null {
  if (!retentionDays || retentionDays < 1) return null;
  const edited = new Date(updatedAt).getTime();
  if (Number.isNaN(edited)) return null;
  const left = Math.floor((edited + retentionDays * DAY_MS - now.getTime()) / DAY_MS);
  return left <= 7 ? Math.max(0, left) : null;
}

/** Makes same-name saved projects distinguishable without exposing internal ids. */
export function projectIdentity(
  name: string,
  url: string,
  updatedAt: string
): ProjectIdentity {
  const cleanName = name.trim() || "Untitled project";
  const detail = `${hostnameOf(url)} · ${shortDate(updatedAt)}`;
  return { name: cleanName, detail, label: `${cleanName} — ${detail}` };
}
