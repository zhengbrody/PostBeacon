import { describe, expect, it } from "vitest";
import {
  DEFAULT_SURFACE,
  surfaceAfter,
  sameNavContext,
  type NavContext,
  appNavTarget,
  deriveAppNav,
  type AppNavInput,
  type NavStep,
  type Surface,
} from "@/lib/appNav";

const ALL: NavStep[] = ["input", "profile", "strategy", "results"];
const SURFACES: Surface[] = ["today", "agent", "plan", "timeline", "review"];
const workspace = (patch: Partial<AppNavInput> = {}) =>
  deriveAppNav({
    step: "results",
    surface: "today",
    hasResult: true,
    reachable: ALL,
    dueRecordCount: 0,
    ...patch,
  });
const active = (nav: ReturnType<typeof deriveAppNav>) =>
  nav.items.filter((item) => item.active).map((item) => item.id);

describe("mode", () => {
  it("is setup until a plan exists, on every step", () => {
    for (const step of ["input", "profile", "strategy"] as const) {
      const nav = deriveAppNav({
        step,
        surface: "today",
        hasResult: false,
        reachable: ["input", "profile", "strategy"],
        dueRecordCount: 3,
      });
      expect(nav).toEqual({ mode: "setup", showStepper: true, items: [] });
    }
  });

  it("is workspace once a plan exists, on the setup steps too", () => {
    for (const step of ALL) expect(workspace({ step }).mode).toBe("workspace");
  });
});

describe("workspace items", () => {
  it("lists the five surfaces, then Setup, in one fixed order", () => {
    expect(workspace().items.map((item) => [item.id, item.label])).toEqual([
      ["today", "Today"],
      ["agent", "Agent"],
      ["plan", "Library"],
      ["timeline", "Progress"],
      ["review", "Review"],
      ["setup", "Setup"],
    ]);
  });

  it("marks exactly the open surface and hides the Stepper there", () => {
    for (const surface of SURFACES) {
      const nav = workspace({ surface });
      expect(active(nav)).toEqual([surface]);
      expect(nav.showStepper).toBe(false);
    }
    expect(DEFAULT_SURFACE).toBe("today");
  });

  it("marks Setup, and only Setup, on every setup step and shows the Stepper", () => {
    for (const step of ["input", "profile", "strategy"] as const) {
      for (const surface of SURFACES) {
        const nav = workspace({ step, surface });
        expect(active(nav)).toEqual(["setup"]);
        expect(nav.showStepper).toBe(true);
      }
    }
  });

  it("carries the waiting check-ins on Today and nowhere else", () => {
    const nav = workspace({ dueRecordCount: 2, surface: "review" });
    expect(nav.items.find((item) => item.id === "today")!.count).toBe(2);
    expect(nav.items.filter((item) => "count" in item)).toHaveLength(1);
    expect(workspace({ dueRecordCount: 0 }).items.some((item) => "count" in item)).toBe(
      false
    );
  });

  it("enables every item when its destination is reachable", () => {
    expect(workspace().items.every((item) => item.enabled)).toBe(true);
  });

  it("disables the surfaces, not Setup, when the workspace is not reachable", () => {
    const nav = workspace({ step: "profile", reachable: ["input", "profile"] });
    expect(nav.items.filter((item) => item.enabled).map((item) => item.id)).toEqual([
      "setup",
    ]);
  });
});

describe("where a click leads", () => {
  it("opens the workspace on the chosen surface", () => {
    for (const surface of SURFACES) {
      expect(appNavTarget(surface, ALL)).toEqual({ step: "results", surface });
    }
  });

  it("opens Diagnose for Setup and leaves the surface alone", () => {
    expect(appNavTarget("setup", ALL)).toEqual({ step: "profile" });
  });

  it("falls back to Analyze when there is no profile to diagnose", () => {
    expect(appNavTarget("setup", ["input", "results"])).toEqual({ step: "input" });
    expect(
      workspace({ reachable: ["input", "results"] }).items.find(
        (item) => item.id === "setup"
      )!.enabled
    ).toBe(true);
  });

  it("opens nothing that is not reachable", () => {
    for (const surface of SURFACES) {
      expect(appNavTarget(surface, ["input", "profile"])).toBeNull();
    }
    expect(appNavTarget("setup", [])).toBeNull();
    expect(workspace({ reachable: [] }).items.every((item) => item.enabled === false)).toBe(
      true
    );
  });
});

describe("which workspace a surface belongs to", () => {
  const open: NavContext = { userId: "a", projectId: "p1", demo: false, inWorkspace: true };
  const after = (next: Partial<NavContext>, prev: Partial<NavContext> = {}) =>
    surfaceAfter({ ...open, ...prev }, { ...open, ...next }, "review");

  it("returns to Today for another account, including signing out", () => {
    expect(after({ userId: "b" })).toBe("today");
    expect(after({ userId: null })).toBe("today");
    expect(after({ userId: "a" }, { userId: null })).toBe("today");
  });

  it("returns to Today for another project", () => {
    expect(after({ projectId: "p2" })).toBe("today");
    expect(after({ projectId: "" })).toBe("today");
  });

  it("returns to Today when the example opens or closes, with or without a sign-in", () => {
    expect(after({ demo: true, projectId: "" })).toBe("today");
    expect(after({ demo: true })).toBe("today");
    expect(after({ demo: false }, { demo: true })).toBe("today");
    expect(after({ userId: "b" }, { userId: null, demo: true, projectId: "" })).toBe(
      "today"
    );
  });

  it("returns to Today on leaving the workspace for a setup step", () => {
    expect(after({ inWorkspace: false })).toBe("today");
  });

  it("keeps the surface when a project is saved for the first time", () => {
    expect(after({ projectId: "p1" }, { projectId: "" })).toBe("review");
  });

  it("keeps the surface a nav click chose while entering the workspace", () => {
    expect(after({ inWorkspace: true }, { inWorkspace: false })).toBe("review");
  });

  it("compares every part of the context", () => {
    expect(sameNavContext(open, { ...open })).toBe(true);
    for (const patch of [
      { userId: null },
      { projectId: "" },
      { demo: true },
      { inWorkspace: false },
    ]) {
      expect(sameNavContext(open, { ...open, ...patch })).toBe(false);
    }
  });
});
