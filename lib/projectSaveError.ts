interface DatabaseErrorLike {
  code?: string | null;
  message?: string | null;
}

/**
 * Turn Supabase/PostgREST save failures into useful, bounded UI copy without
 * echoing arbitrary database detail. PGRST204 is safe to specialize because
 * its contract is specifically "requested column not found".
 */
export function projectSaveErrorMessage(error: DatabaseErrorLike): string {
  const code = typeof error.code === "string" ? error.code : "";
  if (code === "PGRST204") {
    const column = error.message?.match(/['"]([a-z_][a-z0-9_]*)['"]\s+column/i)?.[1];
    return column
      ? `Database schema is missing “${column}” (PGRST204). Run the latest Supabase migration.`
      : "Database schema is missing a project column (PGRST204). Run the latest Supabase migration.";
  }
  return `Project save failed${code ? ` (${code})` : ""}. Try Save now again.`;
}

/** How long one step of a project save may take before it is given up. */
export const SAVE_STEP_TIMEOUT_MS = 20_000;

export const SAVE_TIMEOUT_MESSAGE =
  "Saving took too long and was stopped. Check your connection and try Save now again.";

/** The one-line save status beside the account name. */
export function saveStatusLabel(state: {
  saving: boolean;
  leaving: boolean;
  lastSaved: string;
}): string {
  if (state.saving) return state.leaving ? "Saving before you leave…" : "Saving…";
  return state.lastSaved ? `Saved ✓ ${state.lastSaved}` : "";
}
