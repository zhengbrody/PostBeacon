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
  toSurface,
  type LegacySurface,
  type Surface,
} from "@/lib/appNav";

const ALL: NavStep[] = ["input", "profile", "strategy", "results"];
const SURFACES: Surface[] = ["today", "agent", "plan", "results"];
const LEGACY: LegacySurface[] = ["timeline", "review"];
const workspace = (patch: Partial<AppNavInput> = {}) =>
  deriveAppNav({
    step: "results",
    surface: "today",
    hasResult: true,
    reachable: ALL,
    waitingCount: 0,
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
        waitingCount: 3,
      });
      expect(nav).toEqual({ mode: "setup", showStepper: true, items: [] });
    }
  });

  it("is workspace once a plan exists, on the setup steps too", () => {
    for (const step of ALL) expect(workspace({ step }).mode).toBe("workspace");
  });
});

describe("workspace items", () => {
  it("lists the four destinations, then Product, in one fixed order", () => {
    expect(workspace().items.map((item) => [item.id, item.label])).toEqual([
      ["today", "Home"],
      ["agent", "Agent"],
      ["plan", "Campaigns"],
      ["results", "Results"],
      ["setup", "Product"],
    ]);
  });

  it("has no Conversations or Settings destination: they would be empty pages", () => {
    const labels = workspace().items.map((item) => item.label);
    expect(labels).not.toContain("Conversations");
    expect(labels).not.toContain("Settings");
  });

  it("marks exactly the open surface and hides the Stepper there", () => {
    for (const surface of SURFACES) {
      const nav = workspace({ surface });
      expect(active(nav)).toEqual([surface]);
      expect(nav.showStepper).toBe(false);
    }
    expect(DEFAULT_SURFACE).toBe("today");
  });

  it("marks Results for the ids Progress and Review had before they merged", () => {
    for (const surface of LEGACY) {
      expect(toSurface(surface)).toBe("results");
      expect(active(workspace({ surface }))).toEqual(["results"]);
    }
    for (const surface of SURFACES) expect(toSurface(surface)).toBe(surface);
  });

  it("marks Product, and only Product, on every setup step and shows the Stepper", () => {
    for (const step of ["input", "profile", "strategy"] as const) {
      for (const surface of SURFACES) {
        const nav = workspace({ step, surface });
        expect(active(nav)).toEqual(["setup"]);
        expect(nav.showStepper).toBe(true);
      }
    }
  });

  it("carries the waiting check-ins on Home and nowhere else", () => {
    const nav = workspace({ waitingCount: 2, surface: "review" });
    expect(nav.items.find((item) => item.id === "today")!.count).toBe(2);
    expect(nav.items.filter((item) => "count" in item)).toHaveLength(1);
    expect(workspace({ waitingCount: 0 }).items.some((item) => "count" in item)).toBe(
      false
    );
  });

  it("enables every item when its destination is reachable", () => {
    expect(workspace().items.every((item) => item.enabled)).toBe(true);
  });

  it("disables the surfaces, not Product, when the workspace is not reachable", () => {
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

  it("opens Results for an old Progress or Review id", () => {
    for (const surface of LEGACY) {
      expect(appNavTarget(surface, ALL)).toEqual({ step: "results", surface: "results" });
      expect(appNavTarget(surface, ["input", "profile"])).toBeNull();
    }
  });

  it("opens Diagnose for Product and leaves the surface alone", () => {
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
    expect(after({ projectId: "p1" }, { projectId: "" })).toBe("results");
  });

  it("keeps the surface a nav click chose while entering the workspace", () => {
    expect(after({ inWorkspace: true }, { inWorkspace: false })).toBe("results");
    expect(
      surfaceAfter({ ...open, inWorkspace: false }, { ...open, inWorkspace: true }, "agent")
    ).toBe("agent");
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
