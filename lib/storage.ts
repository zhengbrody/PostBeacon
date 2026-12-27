// Local "current draft" persistence for anonymous users. Signed-in users persist
// to Supabase instead (see hooks/useAutosave). One draft slot, last-write-wins.

import type {
  Fact,
  AnalysisReceipt,
  GenerateResult,
  MarketingStrategy,
  ProductMemory,
  ProductProfile,
  WorkspaceState,
} from "./types";
import { migrateWorkspaceHistory } from "./experimentHistory";
import { normalizeAnalysisReceipt } from "./sourceCoverage";

const KEY = "postbeacon:draft";

/**
 * Serialization version for persisted plans (the localStorage draft AND the
 * Supabase `projects.meta` jsonb both carry it).
 *   v1 — pre-M11: url/profile/strategy/result/posted only
 *   v2 — M11: + selected, launchDate
 *   v3 — M13: + facts
 *   v4 — M15: + workspace (experiments, task log, weekly budget)
 *   v5 — M16: + memory (product memory: tone, banned claims, angle verdicts)
 *   v6 — M18: + explicit event-email reminder preference
 *   v7 — M24.1: + checkpoint-owned Outcome verdicts; legacy final verdicts
 *                remain experiment-level and are labelled honestly
 *   v8 — M25.0: + server-authored analysis receipt and submitted-source list
 *   v9 — M25.1: + workspace/experiment Success Contract snapshots
 *   v10 — calibrated observations, immutable publish snapshots, planned queue
 *   v11 — bounded source-research output and confirmed product-trial provenance
 *   v12 — explicit product-led trial mode, fact references and reviewed-context snapshots
 *   v13 — M27.1 weekly task (one reviewed task + small history) in workspace
 *   v14 — M28.1 rounds (one update, one invitation) in workspace
 * Bump this and extend migrateDraft() when the persisted shape changes.
 */
export const DRAFT_SCHEMA_VERSION = 14;

export interface Draft {
  schemaVersion?: number; // absent on pre-versioning saves; stamped on write
  id?: string;
  url?: string;
  profile?: ProductProfile | null;
  strategy?: MarketingStrategy | null;
  result?: GenerateResult | null;
  posted?: Record<string, boolean>;
  selected?: string[]; // channels checked for generation
  launchDate?: string;
  facts?: Fact[]; // M13 fact ledger (provenance for the profile)
  analysisReceipt?: AnalysisReceipt | null; // M25.0 bounded proof, no page text
  workspace?: WorkspaceState; // M15 launch workspace (experiments, task log)
  memory?: ProductMemory; // M16 product memory (lean, never chat transcripts)
}

/**
 * Bring any historical draft blob up to the current shape. Migrations only
 * add structural defaults; derivations that need live data (e.g. a default
 * channel selection from strategy scores) stay in the flow reducer's
 * PROJECT_LOADED, which handles drafts and Supabase rows alike.
 */
export function migrateDraft(raw: unknown): Draft | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Draft;
  const version =
    typeof d.schemaVersion === "number"
      ? d.schemaVersion
      : d.selected !== undefined || d.launchDate !== undefined
        ? 2
        : 1;
  const out: Draft = { ...d, schemaVersion: version };
  if (version < 3) out.facts = out.facts ?? [];
  if (version < 4) out.workspace = out.workspace ?? { experiments: [], taskLog: [] };
  if (version < 5) {
    out.memory = out.memory ?? {
      bannedClaims: [],
      angles: [],
      rewriteFeedback: [],
      userEditedFields: [],
    };
  }
  if (version < 6) {
    out.workspace = {
      ...(out.workspace ?? { experiments: [], taskLog: [] }),
      reminderPreferences: { email: false, updatedAt: "" },
    };
  }
  if (out.workspace) {
    out.workspace = migrateWorkspaceHistory(out.workspace);
  }
  out.analysisReceipt = normalizeAnalysisReceipt(out.analysisReceipt);
  out.schemaVersion = DRAFT_SCHEMA_VERSION;
  return out;
}

export function loadDraft(): Draft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? migrateDraft(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveDraft(draft: Omit<Draft, "schemaVersion">): boolean {
  if (typeof window === "undefined") return false;
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({ ...draft, schemaVersion: DRAFT_SCHEMA_VERSION })
    );
    return true;
  } catch {
    return false; // quota / private mode
  }
}

export function clearDraft() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
