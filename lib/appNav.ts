/**
 * M29.0 THE navigation of /app, derived. One function decides which mode the
 * page is in, which items exist, which one is current and what a click on each
 * does. The sidebar, the bottom bar and the header's Setup link all render this
 * result; none of them keeps its own list.
 */

/** The four steps of the flow (structurally the reducer's `Step`). */
export type NavStep = "input" | "profile" | "strategy" | "results";

/** What the workspace can show once a plan exists. */
export type Surface = "today" | "agent" | "plan" | "timeline" | "review";

export type AppNavId = Surface | "setup";

/** Setup: no plan yet, the Stepper is the only navigation. */
type AppNavMode = "setup" | "workspace";

export interface AppNavItem {
  id: AppNavId;
  label: string;
  active: boolean;
  enabled: boolean;
  /** Things waiting for the founder; absent when there are none. */
  count?: number;
}

export interface AppNav {
  mode: AppNavMode;
  /** The Stepper shows on every setup step, in either mode. */
  showStepper: boolean;
  /** Empty in setup mode. Workspace order: the five surfaces, then Setup. */
  items: AppNavItem[];
}

export interface AppNavInput {
  step: NavStep;
  surface: Surface;
  hasResult: boolean;
  reachable: readonly NavStep[];
  /**
   * Today's badge: what waits for the founder there. Since M30.0 it is the
   * next-move decision's count: due results (an invitation's check-ins
   * included), confirmed follow-ups and work waiting for review.
   */
  dueRecordCount: number;
}

export const DEFAULT_SURFACE: Surface = "today";

const SURFACES: ReadonlyArray<{ id: Surface; label: string }> = [
  { id: "today", label: "Today" },
  { id: "agent", label: "Agent" },
  { id: "plan", label: "Library" },
  { id: "timeline", label: "Progress" },
  { id: "review", label: "Review" },
];

/**
 * Whose workspace the open surface belongs to. A surface chosen for one
 * account, project or example must not be where the next one opens.
 */
export interface NavContext {
  userId: string | null;
  /** Empty until the project's first save gives it an id. */
  projectId: string;
  demo: boolean;
  inWorkspace: boolean;
}

export function sameNavContext(a: NavContext, b: NavContext): boolean {
  return (
    a.userId === b.userId &&
    a.projectId === b.projectId &&
    a.demo === b.demo &&
    a.inWorkspace === b.inWorkspace
  );
}

/**
 * The surface after the context changed. It survives only inside one
 * workspace: leaving for a setup step, another account, another project or
 * the example returns it to Today. A project's first save (no id, then an id)
 * is the same project. Entering the workspace keeps what was just chosen, so
 * a nav click from a setup step lands where it points.
 */
export function surfaceAfter(
  prev: NavContext,
  next: NavContext,
  surface: Surface
): Surface {
  const sameProject = prev.projectId === next.projectId || prev.projectId === "";
  return next.inWorkspace &&
    prev.userId === next.userId &&
    prev.demo === next.demo &&
    sameProject
    ? surface
    : DEFAULT_SURFACE;
}

/** Setup opens Diagnose; a plan without a profile falls back to Analyze. */
function setupStep(reachable: readonly NavStep[]): NavStep {
  return reachable.includes("profile") ? "profile" : "input";
}

export function deriveAppNav(input: AppNavInput): AppNav {
  const mode: AppNavMode = input.hasResult ? "workspace" : "setup";
  const onSetupStep = input.step !== "results";
  if (mode === "setup") return { mode, showStepper: true, items: [] };

  const workspaceOpen = input.reachable.includes("results");
  const items: AppNavItem[] = SURFACES.map(({ id, label }) => ({
    id,
    label,
    active: !onSetupStep && input.surface === id,
    enabled: workspaceOpen,
    ...(id === "today" && input.dueRecordCount > 0 ? { count: input.dueRecordCount } : {}),
  }));
  items.push({
    id: "setup",
    label: "Setup",
    active: onSetupStep,
    enabled: input.reachable.includes(setupStep(input.reachable)),
  });
  return { mode, showStepper: onSetupStep, items };
}

/** Where a click on a nav item leads. `null`: the item cannot be opened. */
export function appNavTarget(
  id: AppNavId,
  reachable: readonly NavStep[]
): { step: NavStep; surface?: Surface } | null {
  if (id === "setup") {
    const step = setupStep(reachable);
    return reachable.includes(step) ? { step } : null;
  }
  return reachable.includes("results") ? { step: "results", surface: id } : null;
}
