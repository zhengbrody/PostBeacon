/**
 * A read-only copy of a controller (a hook's commands and state): every
 * command is replaced by `refuse`, so nothing it would write or request can
 * run, and the state beside the commands is still readable.
 */
export function refuseCommands<T extends object>(controller: T, refuse: () => void): T {
  return Object.fromEntries(
    Object.entries(controller).map(([key, value]) => [
      key,
      typeof value === "function" ? refuse : value,
    ])
  ) as T;
}
