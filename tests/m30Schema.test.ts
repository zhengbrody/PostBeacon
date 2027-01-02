// M30.0 P2-10 — data written by a newer build is never claimed or reshaped.
import { describe, expect, it } from "vitest";
import { flowReducer, initialFlowState } from "@/hooks/launchFlowReducer";
import { DRAFT_SCHEMA_VERSION, isNewerSchema, migrateDraft } from "@/lib/storage";
import { historyGuardCopy, productChange, productHost } from "@/lib/historyGuard";
import type { AnalysisReceipt, Fact } from "@/lib/types";

describe("a draft newer than this build", () => {
  const future = {
    schemaVersion: DRAFT_SCHEMA_VERSION + 1,
    url: "a.dev",
    futureTop: { a: 1 },
    analysisReceipt: { shape: "this build does not know" },
    workspace: { experiments: [], taskLog: [], m31Campaigns: [{ id: "c1" }] },
  };

  it("keeps its version and every field exactly as stored", () => {
    const frozen = JSON.stringify(future);
    const out = migrateDraft(future);
    expect(out?.schemaVersion).toBe(DRAFT_SCHEMA_VERSION + 1);
    expect(JSON.stringify(out)).toBe(frozen);
    expect(JSON.stringify(future)).toBe(frozen);
  });

  it("is marked when opened, as a local draft or as an account row", () => {
    const draft = flowReducer(initialFlowState, {
      type: "PROJECT_LOADED",
      project: migrateDraft(future)!,
      demo: false,
    });
    expect(draft.newerSchemaVersion).toBe(DRAFT_SCHEMA_VERSION + 1);
    const row = flowReducer(initialFlowState, {
      type: "PROJECT_LOADED",
      project: { id: "x", url: "a.dev", meta: { schemaVersion: 99 } },
      demo: false,
    });
    expect(row.newerSchemaVersion).toBe(99);
    // The mark belongs to that project only.
    expect(flowReducer(row, { type: "RESET" }).newerSchemaVersion).toBeUndefined();
    expect(
      flowReducer(row, {
        type: "PROJECT_LOADED",
        project: { id: "y", url: "b.dev", meta: { schemaVersion: DRAFT_SCHEMA_VERSION } },
        demo: false,
      }).newerSchemaVersion
    ).toBeUndefined();
  });

  it("current and older drafts are migrated and stamped as before", () => {
    expect(isNewerSchema(DRAFT_SCHEMA_VERSION)).toBe(false);
    expect(isNewerSchema(undefined)).toBe(false);
    expect(migrateDraft({ url: "a.dev" })?.schemaVersion).toBe(DRAFT_SCHEMA_VERSION);
    expect(migrateDraft({ schemaVersion: 9, url: "a.dev" })?.schemaVersion).toBe(
      DRAFT_SCHEMA_VERSION
    );
    const loaded = flowReducer(initialFlowState, {
      type: "PROJECT_LOADED",
      project: migrateDraft({ schemaVersion: 9, url: "a.dev" })!,
      demo: false,
    });
    expect(loaded.newerSchemaVersion).toBeUndefined();
  });
});

describe("another product inside a project (P2-5)", () => {
  const receipt = (requestedUrl: string, canonicalUrl?: string) =>
    ({
      sources: [
        { kind: "docs", requestedUrl: "https://docs.other.dev", status: "fetched" },
        { kind: "primary", requestedUrl, canonicalUrl, status: "fetched" },
      ],
    }) as AnalysisReceipt;

  it("reads a site from what the founder types", () => {
    expect(productHost("yourproduct.com")).toBe("yourproduct.com");
    expect(productHost(" HTTPS://WWW.Mine.App/pricing?x=1 ")).toBe("mine.app");
    expect(productHost("")).toBe("");
    expect(productHost("not a url")).toBe("");
  });

  it("is a change only when the site differs from the analysed one", () => {
    const analysed = { receipt: receipt("https://mine.app"), facts: [] };
    expect(productChange(analysed, "www.mine.app/pricing")).toBeNull();
    expect(productChange(analysed, "https://other.dev")).toEqual({
      from: "mine.app",
      to: "other.dev",
      fromUrl: "https://mine.app",
    });
    // A redirect target is the same product.
    const redirected = {
      receipt: receipt("https://mine.app", "https://getmine.com/"),
      facts: [],
    };
    expect(productChange(redirected, "getmine.com")).toBeNull();
  });

  it("falls back to a fact's source, and stays quiet with nothing to compare", () => {
    const facts = [{ sourceUrl: "https://mine.app/about" }] as Fact[];
    expect(productChange({ receipt: null, facts }, "other.dev")?.from).toBe("mine.app");
    expect(productChange({ receipt: null, facts }, "mine.app")).toBeNull();
    expect(productChange({ receipt: null, facts: [] }, "other.dev")).toBeNull();
    expect(productChange({ receipt: receipt("https://mine.app"), facts }, "")).toBeNull();
  });

  it("says what is replaced, what is archived and what stays", () => {
    const change = { from: "mine.app", to: "other.dev", fromUrl: "https://mine.app" };
    const plain = historyGuardCopy("analysis", null, change);
    expect(plain.title).toBe("Analyze other.dev inside this project?");
    expect(plain.keep).toBe("Keep this project");
    expect(plain.proceed).toBe("Replace with other.dev");
    expect(plain.body).not.toContain("archive");
    expect(
      historyGuardCopy("analysis", { experiments: 2, results: 1 }, change).body
    ).toContain("Its 2 published experiments move to the archive.");
  });
});
