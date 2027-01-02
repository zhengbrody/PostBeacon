/**
 * M29.0 THE navigation of /app, derived. One function decides which mode the
 * page is in, which items exist, which one is current and what a click on each
 * does. The sidebar, the bottom bar and the header's Product link all render
 * this result; none of them keeps its own list.
 *
 * M30.1: four destinations (Home, Agent, Campaigns, Results) and the Product
 * link. Progress and Review are one surface now; their old ids still open it.
 */

/** The four steps of the flow (structurally the reducer's `Step`). */
export type NavStep = "input" | "profile" | "strategy" | "results";

/**
 * What the workspace can show once a plan exists. `today` is Home and `plan`
 * is Campaigns: the ids predate the labels and stay, so nothing that names
 * them has to change.
 */
export type Surface = "today" | "agent" | "plan" | "results";

/** Ids from before M30.1. Both open Results. */
export type LegacySurface = "timeline" | "review";

/** The surface an id names today; an old id opens what replaced it. */
export function toSurface(id: Surface | LegacySurface): Surface {
  return id === "timeline" || id === "review" ? "results" : id;
}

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
  /** Empty in setup mode. Workspace order: the four surfaces, then Product. */
  items: AppNavItem[];
}

export interface AppNavInput {
  step: NavStep;
  surface: Surface | LegacySurface;
  hasResult: boolean;
  reachable: readonly NavStep[];
  /**
   * Home's badge: what waits for the founder there. Since M30.0 it is the
   * next-move decision's count: due results (an invitation's check-ins
   * included), confirmed follow-ups and work waiting for review.
   */
  waitingCount: number;
}

export const DEFAULT_SURFACE: Surface = "today";

const SURFACES: ReadonlyArray<{ id: Surface; label: string }> = [
  { id: "today", label: "Home" },
  { id: "agent", label: "Agent" },
  { id: "plan", label: "Campaigns" },
  { id: "results", label: "Results" },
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
 * the example returns it to Home. A project's first save (no id, then an id)
 * is the same project. Entering the workspace keeps what was just chosen, so
 * a nav click from a setup step lands where it points.
 */
export function surfaceAfter(
  prev: NavContext,
  next: NavContext,
  surface: Surface | LegacySurface
): Surface {
  const sameProject = prev.projectId === next.projectId || prev.projectId === "";
  return next.inWorkspace &&
    prev.userId === next.userId &&
    prev.demo === next.demo &&
    sameProject
    ? toSurface(surface)
    : DEFAULT_SURFACE;
}

/** Product opens Diagnose; a plan without a profile falls back to Analyze. */
function setupStep(reachable: readonly NavStep[]): NavStep {
  return reachable.includes("profile") ? "profile" : "input";
}

export function deriveAppNav(input: AppNavInput): AppNav {
  const mode: AppNavMode = input.hasResult ? "workspace" : "setup";
  const onSetupStep = input.step !== "results";
  if (mode === "setup") return { mode, showStepper: true, items: [] };

  const workspaceOpen = input.reachable.includes("results");
  const surface = toSurface(input.surface);
  const items: AppNavItem[] = SURFACES.map(({ id, label }) => ({
    id,
    label,
    active: !onSetupStep && surface === id,
    enabled: workspaceOpen,
    ...(id === "today" && input.waitingCount > 0 ? { count: input.waitingCount } : {}),
  }));
  items.push({
    id: "setup",
    label: "Product",
    active: onSetupStep,
    enabled: input.reachable.includes(setupStep(input.reachable)),
  });
  return { mode, showStepper: onSetupStep, items };
}

/** Where a click on a nav item leads. `null`: the item cannot be opened. */
export function appNavTarget(
  id: AppNavId | LegacySurface,
  reachable: readonly NavStep[]
): { step: NavStep; surface?: Surface } | null {
  if (id === "setup") {
    const step = setupStep(reachable);
    return reachable.includes(step) ? { step } : null;
  }
  return reachable.includes("results") ? { step: "results", surface: toSurface(id) } : null;
}
