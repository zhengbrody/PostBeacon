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
import { DRAFT_SCHEMA_VERSION, isNewerSchema, NEWER_SCHEMA_MESSAGE } from "./schemaVersion";

const KEY = "postbeacon:draft";

export { DRAFT_SCHEMA_VERSION, isNewerSchema, NEWER_SCHEMA_MESSAGE };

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
  // Written by a newer build: this one does not know what the extra fields
  // mean, so it neither reshapes them nor claims the draft as its own version.
  // The page opens it read-only (see `isNewerSchema`) and never writes it back.
  if (isNewerSchema(version)) return { ...d };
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
