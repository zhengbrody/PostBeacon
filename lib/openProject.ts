// Remembers WHICH saved project a signed-in founder had open, so a reload can
// return to it. Only two ids are stored — never a URL, a name or plan content.
// The project itself is always re-read from the account's own project list.

const KEY = "postbeacon:open-project";
const MAX_ID_LENGTH = 128;

export interface OpenProjectRecord {
  userId: string;
  projectId: string;
}

export type ReopenDecision =
  { kind: "open"; projectId: string } | { kind: "forget" } | { kind: "none" };

function isId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_ID_LENGTH;
}

export function parseOpenProject(raw: unknown): OpenProjectRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Partial<OpenProjectRecord>;
  if (!isId(record.userId) || !isId(record.projectId)) return null;
  return { userId: record.userId, projectId: record.projectId };
}

/**
 * The one rule for reopening after a reload. It runs once per page load, when
 * the signed-in account's project list first arrives.
 *   forget — the note belongs to another account, or its project is gone
 *   none   — nothing remembered, or this page load is already doing something
 *            else (the example, a guest-preview handoff, a flow in progress)
 *   open   — the same account still lists the project and the page is untouched
 */
export function decideReopen(input: {
  remembered: OpenProjectRecord | null;
  userId: string | null;
  listedProjectIds: readonly string[];
  demo: boolean;
  handoffPending: boolean;
  flowStarted: boolean;
}): ReopenDecision {
  const { remembered, userId } = input;
  if (!remembered) return { kind: "none" };
  if (!userId || remembered.userId !== userId) return { kind: "forget" };
  if (input.demo || input.handoffPending || input.flowStarted) return { kind: "none" };
  if (!input.listedProjectIds.includes(remembered.projectId)) return { kind: "forget" };
  return { kind: "open", projectId: remembered.projectId };
}

export function readOpenProject(): OpenProjectRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? parseOpenProject(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function rememberOpenProject(userId: string, projectId: string) {
  if (typeof window === "undefined" || !isId(userId) || !isId(projectId)) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ userId, projectId }));
  } catch {
    // quota / private mode: the founder simply reopens by hand
  }
}

export function clearOpenProject() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
