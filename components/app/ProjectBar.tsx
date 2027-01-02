"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { downloadFile } from "@/lib/export";
import { clearDraft } from "@/lib/storage";
import { clearOpenProject, decideReopen, readOpenProject } from "@/lib/openProject";
import { supabaseConfigured } from "@/lib/supabase/client";
import { projectIdentity, retentionDaysLeft, retentionNotice } from "@/lib/projectIdentity";
import { createAsyncScope } from "@/lib/asyncScope";
import { saveStatusLabel } from "@/lib/projectSaveError";
import { Button } from "@/components/ui/Button";
import { AccountName, SignIn, useSupabaseUser } from "./SignIn";
import type {
  AnalysisReceipt,
  Fact,
  GenerateResult,
  MarketingStrategy,
  ProductProfile,
} from "@/lib/types";

export interface ProjectSnapshot {
  url: string;
  profile: ProductProfile | null;
  strategy: MarketingStrategy | null;
  result: GenerateResult | null;
  posted: Record<string, boolean>;
  selected: string[];
  facts: Fact[];
  analysisReceipt: AnalysisReceipt | null;
}

/** A `projects` row as loadProject consumes it (meta carries client state). */
interface SavedProject extends Omit<ProjectSnapshot, "selected" | "facts"> {
  id: string;
  name: string;
  updated_at: string;
  meta?: {
    schemaVersion?: number;
    selected?: string[];
    launchDate?: string;
    facts?: Fact[];
    analysisReceipt?: AnalysisReceipt | null;
  };
}

export function ProjectBar({
  snapshot,
  onLoad,
  reopenSettled,
  reopenGuard,
  lastSaved,
  saveError,
  saving,
  leaving,
  onSaveNow,
  onBeforeSignOut,
  openProjectId,
  onBeforeDeleteOpen,
  onDeletedOpen,
  retentionDays,
}: {
  snapshot: ProjectSnapshot;
  onLoad: (p: SavedProject) => void;
  /** Owned by the page: true once this page load has made its one reopen decision. */
  reopenSettled: { current: boolean };
  /** Why this page load must not reopen the remembered project by itself. */
  reopenGuard: { demo: boolean; handoffPending: boolean; flowStarted: boolean };
  lastSaved: string;
  saveError: string;
  saving: boolean;
  /** A save is being waited on before switching project or signing out. */
  leaving: boolean;
  onSaveNow: () => Promise<boolean>;
  /** Writes an edit still waiting to be saved; false means it failed. */
  onBeforeSignOut: () => Promise<boolean>;
  /** The saved project shown on the page right now; empty when there is none. */
  openProjectId: string;
  /** Stops anything still being saved for the open project, before its delete. */
  onBeforeDeleteOpen: () => Promise<void>;
  /** Closes the open project once its row is gone, so no edit can re-create it. */
  onDeletedOpen: () => void;
  /** The operator's retention period in days; null when nothing is swept. */
  retentionDays?: number | null;
}) {
  const { userId, userEmail, displayName, supabase, updateDisplayName } = useSupabaseUser();
  const [projects, setProjects] = useState<SavedProject[]>([]);
  const [confirmProject, setConfirmProject] = useState<string | null>(null); // armed × id
  const [dataOpen, setDataOpen] = useState(false);
  const [dataMsg, setDataMsg] = useState("");
  const [dataBusy, setDataBusy] = useState(false);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [deletePhrase, setDeletePhrase] = useState("");
  const requests = useRef(createAsyncScope());
  const listRequests = useRef(createAsyncScope());
  // The fetch resolves later than the render that started it, so the reopen
  // decision reads the latest guard and load path.
  const reopen = useRef({ guard: reopenGuard, onLoad });
  reopen.current.guard = reopenGuard;
  reopen.current.onLoad = onLoad;
  const currentOwner = useRef(userId);
  if (currentOwner.current !== userId) {
    requests.current.invalidate();
    listRequests.current.invalidate();
    currentOwner.current = userId;
  }
  useEffect(
    () => () => {
      requests.current.invalidate();
      listRequests.current.invalidate();
    },
    []
  );

  // Refresh the list on sign-in and after each autosave (so the current project shows up).
  useEffect(() => {
    if (userEmail) refresh();
    else setProjects([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, lastSaved]);

  if (!supabaseConfigured()) {
    return (
      <p className="max-w-[14rem] text-right text-xs text-neutral-600">
        Add Supabase keys to enable accounts & saved projects.
      </p>
    );
  }

  async function refresh() {
    if (!supabase || !userId) return;
    const ticket = listRequests.current.begin(() => currentOwner.current === userId);
    try {
      const { data, error } = await supabase
        .from("projects")
        .select("*")
        .eq("user_id", userId)
        .order("updated_at", { ascending: false });
      if (ticket.current()) {
        if (error) setDataMsg("Saved projects could not be refreshed. Try again.");
        else {
          const listed = (data as SavedProject[]) || [];
          setProjects(listed);
          reopenRemembered(listed);
        }
      }
    } catch {
      if (ticket.current()) setDataMsg("Saved projects could not be refreshed. Try again.");
    } finally {
      ticket.release();
    }
  }

  // A reload returns to the project that was open: the first list this account
  // receives decides, through the same load path as clicking the project chip.
  function reopenRemembered(listed: SavedProject[]) {
    if (reopenSettled.current) return;
    reopenSettled.current = true;
    const decision = decideReopen({
      remembered: readOpenProject(),
      userId,
      listedProjectIds: listed.map((project) => project.id),
      ...reopen.current.guard,
    });
    if (decision.kind === "forget") clearOpenProject();
    if (decision.kind !== "open") return;
    const project = listed.find((item) => item.id === decision.projectId);
    if (project) reopen.current.onLoad(project);
  }

  // Deleting a project cascades its campaigns → experiments → outcomes →
  // tasks (schema FKs), and meta carried workspace/memory — hence the arm step.
  async function remove(id: string) {
    if (!supabase || !userId) return;
    const ticket = requests.current.capture();
    const open = id === openProjectId;
    try {
      // A save under way or waiting would write the row again after the delete.
      if (open) await onBeforeDeleteOpen();
      if (!ticket.current()) return;
      const { error } = await supabase
        .from("projects")
        .delete()
        .eq("id", id)
        .eq("user_id", userId);
      if (!ticket.current()) return;
      if (error) {
        setDataMsg("Project deletion failed. Your project list was not changed.");
        // The project is still there and still open: save what was waiting.
        if (open) void onSaveNow();
        return;
      }
      if (readOpenProject()?.projectId === id) clearOpenProject();
      if (open) onDeletedOpen();
      setConfirmProject(null);
      void refresh();
    } catch {
      if (ticket.current()) setDataMsg("Project deletion failed. Try again.");
    } finally {
      ticket.release();
    }
  }

  async function exportData() {
    if (!userId) return;
    const ticket = requests.current.capture();
    setDataBusy(true);
    setDataMsg("");
    try {
      if (snapshot.profile || snapshot.url) {
        const saved = await onSaveNow();
        ticket.check();
        if (!saved) {
          setDataMsg("Export stopped because the current project was not saved.");
          return;
        }
      }
      const exported = await api.exportAccount(userId, ticket.signal);
      ticket.check();
      downloadFile("postbeacon-account-export.json", exported, "application/json");
      setDataMsg("Exported ✓");
    } catch (e) {
      if (ticket.current()) setDataMsg((e as Error).message);
    } finally {
      if (ticket.current()) setDataBusy(false);
      ticket.release();
    }
  }

  async function deleteAccount() {
    if (!userId) return;
    const ticket = requests.current.capture();
    setDataBusy(true);
    setDataMsg("");
    try {
      await api.deleteAccount(userId, ticket.signal);
      ticket.check();
      clearDraft(); // leave nothing on this device either
      clearOpenProject();
      await supabase?.auth.signOut();
      if (ticket.current()) window.location.assign("/app");
    } catch (e) {
      if (ticket.current()) {
        setDataMsg((e as Error).message);
        setDataBusy(false);
      }
    } finally {
      ticket.release();
    }
  }

  if (!userEmail) {
    return <SignIn redirectTo="/app" />;
  }

  const retention = retentionNotice(retentionDays);

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex items-center gap-2 text-xs">
        <AccountName email={userEmail} name={displayName} onSave={updateDisplayName} />
        <span className="text-neutral-500" role="status">
          {saveStatusLabel({ saving, leaving, lastSaved })}
        </span>
        <Button
          size="sm"
          onClick={() => void onSaveNow()}
          disabled={saving || !snapshot.profile}
        >
          Save now
        </Button>
        <button
          onClick={() =>
            void onBeforeSignOut().then((saved) => {
              if (saved) void supabase?.auth.signOut();
            })
          }
          className="text-neutral-500 hover:text-neutral-300"
        >
          Sign out
        </button>
        <button
          onClick={() => {
            setDataOpen(!dataOpen);
            setDataMsg("");
            setDeleteArmed(false);
            setDeletePhrase("");
          }}
          className={
            dataOpen ? "text-accent-300" : "text-neutral-500 hover:text-neutral-300"
          }
        >
          Data &amp; privacy
        </button>
      </div>

      {saveError && <p className="max-w-sm text-right text-xs text-red-400">{saveError}</p>}

      {dataOpen && (
        <div className="w-64 space-y-2 rounded-md border border-line bg-surface-2 p-3 text-left text-xs">
          <button
            onClick={exportData}
            disabled={dataBusy || saving}
            className="block text-neutral-300 hover:text-accent-300 disabled:opacity-40"
          >
            Export my data (JSON)
          </button>
          {!deleteArmed ? (
            <button
              onClick={() => setDeleteArmed(true)}
              disabled={dataBusy}
              className="block text-neutral-500 hover:text-red-400 disabled:opacity-40"
            >
              Delete account…
            </button>
          ) : (
            <div className="space-y-1.5 rounded border border-red-900/60 bg-red-950/30 p-2">
              <p className="text-red-300">
                Permanently deletes every project, experiment, outcome and your account
                record. Type <span className="font-mono font-semibold">DELETE</span> to
                confirm.
              </p>
              <input
                value={deletePhrase}
                onChange={(e) => setDeletePhrase(e.target.value)}
                placeholder="DELETE"
                className="w-full rounded border border-line bg-surface px-2 py-1 outline-none focus:border-red-500"
              />
              <div className="flex gap-2">
                <button
                  onClick={deleteAccount}
                  disabled={dataBusy || deletePhrase !== "DELETE"}
                  className="rounded bg-red-900/80 px-2 py-1 text-red-100 disabled:opacity-40"
                >
                  {dataBusy ? "Deleting…" : "Delete everything"}
                </button>
                <button
                  onClick={() => setDeleteArmed(false)}
                  disabled={dataBusy}
                  className="text-neutral-500 hover:text-neutral-300"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
          {dataMsg && <p className="text-neutral-400">{dataMsg}</p>}
          <Link href="/privacy" className="block text-neutral-600 hover:text-neutral-400">
            What we store and why →
          </Link>
        </div>
      )}

      {projects.length > 0 && (
        <div className="flex max-w-3xl flex-wrap justify-end gap-1.5">
          {projects.map((p) => {
            const identity = projectIdentity(p.name, p.url, p.updated_at);
            const daysLeft = retentionDaysLeft(p.updated_at, retentionDays);
            return (
              <span
                key={p.id}
                className="flex items-center gap-1.5 rounded-md border border-line bg-surface-2 px-2.5 py-1.5 text-xs"
              >
                <button
                  onClick={() => onLoad(p)}
                  aria-label={`Load ${identity.label}`}
                  title={identity.label}
                  className="min-w-0 text-left hover:text-accent-300"
                >
                  <span className="block max-w-40 truncate text-neutral-200">
                    {identity.name}
                  </span>
                  <span className="block max-w-40 truncate text-[10px] text-neutral-600">
                    {identity.detail}
                  </span>
                  {daysLeft !== null && (
                    <span className="block max-w-40 text-[10px] text-amber-300">
                      {daysLeft === 0
                        ? "May be deleted today"
                        : `Deleted in ${daysLeft} day${daysLeft === 1 ? "" : "s"} unless edited`}
                    </span>
                  )}
                </button>
                {confirmProject === p.id ? (
                  <>
                    <button
                      onClick={() => remove(p.id)}
                      className="font-medium text-red-400 hover:text-red-300"
                    >
                      delete?
                    </button>
                    <button
                      onClick={() => setConfirmProject(null)}
                      className="text-neutral-500 hover:text-neutral-300"
                    >
                      ·no
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => setConfirmProject(p.id)}
                    aria-label={`Delete ${identity.label}`}
                    title="Delete this project (and its experiments & outcomes)"
                    className="text-neutral-600 hover:text-red-400"
                  >
                    ×
                  </button>
                )}
              </span>
            );
          })}
        </div>
      )}
      {projects.length > 0 && retention && (
        <p className="max-w-md text-right text-[11px] text-neutral-500">{retention}</p>
      )}
    </div>
  );
}
