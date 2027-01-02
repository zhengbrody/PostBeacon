"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  projectSaveErrorMessage,
  SAVE_STEP_TIMEOUT_MS,
  SAVE_TIMEOUT_MESSAGE,
} from "@/lib/projectSaveError";
import { TimeoutError, withTimeout } from "@/lib/async";
import {
  saveDraft,
  clearDraft,
  DRAFT_SCHEMA_VERSION,
  NEWER_SCHEMA_MESSAGE,
} from "@/lib/storage";
import { syncWorkspaceTables } from "@/lib/workspace";
import { createAsyncScope, createSerialQueue } from "@/lib/asyncScope";
import type {
  Fact,
  AnalysisReceipt,
  GenerateResult,
  MarketingStrategy,
  ProductMemory,
  ProductProfile,
  WorkspaceState,
} from "@/lib/types";

interface AutosaveFlow {
  snapshot: {
    url: string;
    profile: ProductProfile | null;
    strategy: MarketingStrategy | null;
    result: GenerateResult | null;
    posted: Record<string, boolean>;
    selected: string[];
    facts: Fact[];
    analysisReceipt: AnalysisReceipt | null;
    workspace: WorkspaceState;
    memory: ProductMemory;
  };
  launchDate: string;
  projectId: string;
  setProjectId: (id: string) => void;
  /** Bumps in the render where a saved project or draft was loaded. */
  loadRevision?: number;
  demo?: boolean; // when viewing the example plan, never persist it
  /** Saved by a newer build: never written back by this one. */
  readOnly?: boolean;
}

/** `projects.id` is a uuid column; nothing else may ever be sent as an id. */
const PROJECT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isProjectId = (id: string) => PROJECT_ID.test(id);

/** What a save would write, as text: equal text means nothing to save. */
function contentOf(f: AutosaveFlow) {
  return JSON.stringify([f.snapshot, f.launchDate]);
}

function timeNow() {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/**
 * Debounced autosave for the launch flow. Anonymous → a single localStorage
 * draft; signed-in → upsert one row in Supabase `projects` (stable id). The app
 * treats sign-in/account changes as a hard client-data boundary, so it never
 * assumes an existing browser draft belongs to the arriving account.
 *
 * Opening is not editing: after a saved project is loaded, the debounce stays
 * idle until the content differs from what the load produced, so a reload never
 * rewrites the row (or its `updated_at`). "Save now" always writes.
 *
 * Leaving is not losing: `flush()` writes an edit still waiting in the debounce
 * (and waits for a save already under way), so callers await it before they
 * switch project, reset or sign out. It writes nothing when nothing is waiting.
 * The same flush runs, best effort, when the page is hidden or closed.
 *
 * Saving is not waiting forever: each step of a save is given up after
 * SAVE_STEP_TIMEOUT_MS, the request is aborted, and the edit stays unsaved
 * with an error the founder can act on.
 */
export function useAutosave(
  f: AutosaveFlow,
  auth: { userId: string | null; supabase: SupabaseClient | null; loading?: boolean }
) {
  const { userId, supabase, loading: authLoading = false } = auth;
  const [lastSaved, setLastSaved] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const projectIdRef = useRef(f.projectId);
  const observedProjectIdRef = useRef(f.projectId);
  const observedUserRef = useRef(userId);
  const observedDemoRef = useRef(f.demo);
  const scope = useRef(createAsyncScope());
  const queue = useRef(createSerialQueue());
  if (observedUserRef.current !== userId || observedDemoRef.current !== f.demo) {
    scope.current.invalidate();
    observedUserRef.current = userId;
    observedDemoRef.current = f.demo;
  }
  if (f.projectId !== observedProjectIdRef.current) {
    scope.current.invalidate();
    observedProjectIdRef.current = f.projectId;
    projectIdRef.current = f.projectId;
  }

  // The content exactly as the last load left it, until the first difference.
  const asLoaded = useRef<string | null>(null);
  const observedLoadRef = useRef(f.loadRevision);
  if (f.loadRevision !== observedLoadRef.current) {
    observedLoadRef.current = f.loadRevision;
    asLoaded.current = contentOf(f);
  }

  // Latest values in a ref so the debounced persist() never reads stale state.
  const ref = useRef({ ...f, userId, supabase, authLoading });
  ref.current = { ...f, userId, supabase, authLoading };
  useEffect(() => () => scope.current.invalidate(), []);

  const inFlight = useRef<Promise<boolean> | null>(null);
  const write = useCallback(async (): Promise<boolean> => {
    const {
      snapshot: snap,
      launchDate,
      projectId,
      setProjectId,
      userId,
      supabase,
      demo,
      readOnly,
      authLoading,
    } = ref.current;
    if (demo) return true; // the example plan is read-only — don't save it
    if (readOnly) {
      setSaveError(NEWER_SCHEMA_MESSAGE);
      return false;
    }
    if (authLoading) return false;
    if (!(snap.profile || snap.url)) return true;

    let id = projectIdRef.current || projectId;
    // No id yet, or one no saved project can have (the example's, a corrupted
    // draft's): this is a new project and gets a real id before any write.
    if (!isProjectId(id)) {
      id = crypto.randomUUID();
      // Manual Save/Export and the debounce can overlap. Claim the id
      // synchronously so both upserts target one project rather than creating
      // duplicate rows before React applies setProjectId.
      projectIdRef.current = id;
      observedProjectIdRef.current = id;
      setProjectId(id);
    }
    const ticket = scope.current.capture(
      () =>
        ref.current.userId === userId &&
        projectIdRef.current === id &&
        !ref.current.demo &&
        !ref.current.authLoading
    );
    return queue.current.enqueue(
      async () => {
        if (!ticket.current()) {
          ticket.release();
          return false;
        }
        setSaving(true);
        setSaveError("");
        try {
          if (userId && !supabase)
            throw new Error("Configured account storage is unavailable.");
          if (userId && supabase) {
            const { data: u } = await withTimeout(
              supabase.auth.getUser(),
              SAVE_STEP_TIMEOUT_MS
            );
            ticket.check();
            if (!u.user || u.user.id !== userId) {
              setLastSaved("");
              setSaveError("Your session changed. Sign in again before saving.");
              return false;
            }
            // Aborted on timeout so a request that never left cannot land after
            // a newer save. One the server already received may still commit.
            const request = new AbortController();
            const { error } = await withTimeout(
              supabase
                .from("projects")
                .upsert(
                  {
                    id,
                    user_id: u.user.id,
                    name: snap.profile?.name || snap.url || "Untitled",
                    url: snap.url,
                    profile: snap.profile,
                    strategy: snap.strategy,
                    result: snap.result,
                    posted: snap.posted,
                    // Client-side plan state that isn't a server response: channel
                    // selection, launch date, the M13 fact ledger — plus the
                    // serialization version so future readers can migrate.
                    meta: {
                      schemaVersion: DRAFT_SCHEMA_VERSION,
                      selected: snap.selected,
                      launchDate,
                      facts: snap.facts,
                      analysisReceipt: snap.analysisReceipt,
                      workspace: snap.workspace,
                      memory: snap.memory,
                    },
                    updated_at: new Date().toISOString(),
                  },
                  { onConflict: "id" }
                )
                .abortSignal(request.signal),
              SAVE_STEP_TIMEOUT_MS,
              () => request.abort()
            );
            ticket.check();
            if (error) {
              setLastSaved("");
              setSaveError(projectSaveErrorMessage(error));
              return false;
            }
            clearDraft(); // migrated to the account
            setLastSaved(timeNow());
            // Write-through to the normalized workspace tables (best-effort,
            // feature-detected; meta.workspace above remains the hydration
            // source — see docs/M15-workspace.md §11).
            // The project row is saved; a mirror that stalls is not worth
            // holding the founder for. Once abandoned it stops writing, so it
            // cannot overwrite the rows of a newer save's mirror.
            let mirrorAbandoned = false;
            await withTimeout(
              syncWorkspaceTables(
                supabase,
                u.user.id,
                id,
                {
                  workspace: snap.workspace,
                  profile: snap.profile,
                  launchDate,
                },
                () => !mirrorAbandoned && ticket.current()
              ),
              SAVE_STEP_TIMEOUT_MS
            ).catch((error: unknown) => {
              if (!(error instanceof TimeoutError)) throw error;
              mirrorAbandoned = true;
            });
          } else {
            const saved = saveDraft({
              id,
              url: snap.url,
              profile: snap.profile,
              strategy: snap.strategy,
              result: snap.result,
              posted: snap.posted,
              selected: snap.selected,
              launchDate,
              facts: snap.facts,
              analysisReceipt: snap.analysisReceipt,
              workspace: snap.workspace,
              memory: snap.memory,
            });
            if (!saved) {
              setLastSaved("");
              setSaveError("Browser storage is unavailable; this draft was not saved.");
              return false;
            }
            setLastSaved(timeNow());
          }
          return ticket.current();
        } catch (error) {
          if (ticket.current()) {
            setLastSaved("");
            setSaveError(
              error instanceof TimeoutError
                ? SAVE_TIMEOUT_MESSAGE
                : "Project save failed. Check your connection and try Save now again."
            );
          }
          return false;
        } finally {
          if (ticket.current()) setSaving(false);
          ticket.release();
        }
      },
      `${userId ?? "local"}:${id}`
    );
  }, []);

  // True from the first unsaved change until a save of the latest content
  // succeeds: a failed save leaves it set, so leaving keeps being refused.
  const dirty = useRef(false);
  const persist = useCallback((): Promise<boolean> => {
    const save = write()
      .then((saved) => {
        // A newer change may be waiting in the debounce: that one stays dirty.
        if (inFlight.current === save) dirty.current = !saved || timer.current !== null;
        return saved;
      })
      .finally(() => {
        if (inFlight.current === save) inFlight.current = null;
      });
    inFlight.current = save;
    return save;
  }, [write]);

  const flushPending = useCallback(async (): Promise<boolean> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
      return persist();
    }
    if (inFlight.current && (await inFlight.current)) return true;
    // Nothing waiting, or the last attempt failed: retry what is still unsaved.
    return dirty.current ? persist() : true;
  }, [persist]);

  // True while a caller is waiting on a save in order to leave, so the page
  // can say why the click has not taken effect yet.
  const [leaving, setLeaving] = useState(false);
  const flush = useCallback(async (): Promise<boolean> => {
    setLeaving(true);
    try {
      return await flushPending();
    } finally {
      setLeaving(false);
    }
  }, [flushPending]);

  /**
   * For deleting the open project: drops the edit waiting in the debounce and
   * waits out a save already under way, so nothing can write the row again
   * after the delete. The caller then closes the project.
   */
  const discard = useCallback(async (): Promise<void> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    dirty.current = false;
    const pending = inFlight.current;
    scope.current.invalidate();
    await pending?.catch(() => false);
  }, []);

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") void flushPending();
    };
    const onPageHide = () => void flushPending();
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [flushPending]);

  useEffect(() => {
    setLastSaved("");
    setSaveError("");
    setSaving(false);
    // Another project, account or the example: nothing of the old one is owed.
    dirty.current = false;
  }, [userId, f.projectId, f.demo]);

  // Re-run whenever the content, the launch date, or the auth state changes.
  // `f.snapshot` is memoized upstream, so its identity is a cheap change signal.
  const hasContent = !!(f.snapshot.profile || f.snapshot.url);

  useEffect(() => {
    if (!hasContent || authLoading || f.demo || f.readOnly) return;
    if (asLoaded.current !== null) {
      if (asLoaded.current === contentOf(f)) return;
      asLoaded.current = null;
    }
    if (timer.current) clearTimeout(timer.current);
    dirty.current = true;
    timer.current = setTimeout(() => {
      timer.current = null;
      void persist();
    }, 1500);
    return () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.snapshot, f.launchDate, userId, authLoading, f.demo, f.readOnly]);

  return { lastSaved, saveError, saving, leaving, saveNow: persist, flush, discard };
}
