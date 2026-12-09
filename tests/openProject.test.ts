import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearOpenProject,
  decideReopen,
  parseOpenProject,
  readOpenProject,
  rememberOpenProject,
} from "@/lib/openProject";

const remembered = { userId: "user-a", projectId: "project-1" };
const untouched = {
  remembered,
  userId: "user-a",
  listedProjectIds: ["project-2", "project-1"],
  demo: false,
  handoffPending: false,
  flowStarted: false,
};

describe("decideReopen", () => {
  it("reopens the remembered project for the same account on an untouched page", () => {
    expect(decideReopen(untouched)).toEqual({ kind: "open", projectId: "project-1" });
  });

  it("does nothing when no project was remembered", () => {
    expect(decideReopen({ ...untouched, remembered: null })).toEqual({ kind: "none" });
  });

  it("never opens one account's project for another, and forgets the note", () => {
    expect(decideReopen({ ...untouched, userId: "user-b" })).toEqual({ kind: "forget" });
    // Even if the other account happened to list the same id.
    expect(
      decideReopen({ ...untouched, userId: "user-b", listedProjectIds: ["project-1"] })
    ).toEqual({ kind: "forget" });
  });

  it("forgets the note when nobody is signed in", () => {
    expect(decideReopen({ ...untouched, userId: null })).toEqual({ kind: "forget" });
  });

  it("forgets a project that was deleted or is no longer listed", () => {
    expect(decideReopen({ ...untouched, listedProjectIds: ["project-2"] })).toEqual({
      kind: "forget",
    });
    expect(decideReopen({ ...untouched, listedProjectIds: [] })).toEqual({
      kind: "forget",
    });
  });

  it("stays out of the fictional example", () => {
    expect(decideReopen({ ...untouched, demo: true })).toEqual({ kind: "none" });
  });

  it("stays out of a pending guest-preview handoff", () => {
    expect(decideReopen({ ...untouched, handoffPending: true })).toEqual({
      kind: "none",
    });
  });

  it("never replaces a flow the founder already started in this page load", () => {
    expect(decideReopen({ ...untouched, flowStarted: true })).toEqual({ kind: "none" });
  });

  it("checks the account before any reason to wait", () => {
    expect(
      decideReopen({ ...untouched, userId: "user-b", demo: true, flowStarted: true })
    ).toEqual({ kind: "forget" });
  });
});

describe("open-project storage", () => {
  const storage = new Map<string, string>();
  beforeEach(() => {
    storage.clear();
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("stores two ids and nothing else", () => {
    rememberOpenProject("user-a", "project-1");
    expect(readOpenProject()).toEqual(remembered);
    expect([...storage.keys()]).toEqual(["postbeacon:open-project"]);
    expect(JSON.parse(storage.get("postbeacon:open-project")!)).toEqual(remembered);
  });

  it("clears on request", () => {
    rememberOpenProject("user-a", "project-1");
    clearOpenProject();
    expect(readOpenProject()).toBeNull();
  });

  it("refuses to store an empty id", () => {
    rememberOpenProject("user-a", "");
    rememberOpenProject("", "project-1");
    expect(storage.size).toBe(0);
  });

  it("reads malformed or foreign values as nothing", () => {
    storage.set("postbeacon:open-project", "{not json");
    expect(readOpenProject()).toBeNull();
    expect(parseOpenProject(null)).toBeNull();
    expect(parseOpenProject("project-1")).toBeNull();
    expect(parseOpenProject({ userId: "user-a" })).toBeNull();
    expect(parseOpenProject({ userId: 7, projectId: "project-1" })).toBeNull();
    expect(parseOpenProject({ userId: "user-a", projectId: "x".repeat(129) })).toBeNull();
  });

  it("removes a value it cannot use instead of leaving it on the device", () => {
    for (const unusable of ["{not json", '"project-1"', '{"userId":"user-a"}', "null"]) {
      storage.set("postbeacon:open-project", unusable);
      expect(readOpenProject()).toBeNull();
      expect(storage.has("postbeacon:open-project")).toBe(false);
    }
  });

  it("drops extra fields so content can never ride along", () => {
    expect(parseOpenProject({ ...remembered, url: "https://example.com" })).toEqual(
      remembered
    );
  });
});
