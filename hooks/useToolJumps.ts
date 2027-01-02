"use client";

import { useEffect, useRef, useState } from "react";
import type { Surface } from "@/lib/appNav";
import type { ToolId, ToolPlacement } from "@/lib/toolStatus";

type Jump = { id: ToolId; count: number };
type Rows = Partial<Record<ToolId, HTMLDivElement | null>>;

/**
 * Landing on a tool's own row, on Home or on the Agent surface: the row opens
 * (the count lets the same row be asked for twice), and once the page has put
 * the surface at its top the row is scrolled to and focused. The page owns the
 * rows; this owns where a jump lands.
 */
export function useToolJumps(
  surface: Surface,
  setSurface: (surface: Surface) => void,
  tools: ToolPlacement
) {
  const agentRows = useRef<Rows>({});
  const agentSetup = useRef<HTMLDivElement>(null);
  const todayRows = useRef<Rows>({});
  const [agentJump, setAgentJump] = useState<Jump>();
  const [todayJump, setTodayJump] = useState<Jump>();
  const pendingJump = useRef<ToolId | undefined>(undefined);
  const shownSurface = useRef(surface);

  /**
   * Opens the Agent surface and lands on what was asked for: a tool row
   * (opened), or the setup card when the agent tools are not set up yet.
   */
  const openAgentTool = (id: ToolId) => {
    pendingJump.current = id;
    setAgentJump((current) => ({ id, count: (current?.count ?? 0) + 1 }));
    setSurface("agent");
  };
  // After the page has put the new surface at its top, bring the target into
  // view. Leaving Agent drops a jump that never found its target.
  useEffect(() => {
    const left = shownSurface.current === "agent" && surface !== "agent";
    shownSurface.current = surface;
    if (left) pendingJump.current = undefined;
    const id = pendingJump.current;
    if (!id || surface !== "agent") return;
    // A timer, not an animation frame: a frame never comes in a hidden tab.
    const timer = setTimeout(() => {
      // Without tool rows (not set up, or saved only in this browser) every
      // jump lands on the card that says what is missing.
      const target =
        tools.agentTools === "ready" ? agentRows.current[id] : agentSetup.current;
      if (!target) return;
      pendingJump.current = undefined;
      target.scrollIntoView({ behavior: "instant", block: "start" });
      target.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
  }, [agentJump, surface, tools.agentTools]);

  /** Opens a tool where its row lives: on Home, or on the Agent surface. */
  const openTool = (id: ToolId) => {
    if (!tools.today.some((row) => row.id === id)) return openAgentTool(id);
    setSurface("today");
    setTodayJump((current) => ({ id, count: (current?.count ?? 0) + 1 }));
  };
  // The same for a tool row on Home: its row opens in the same commit.
  useEffect(() => {
    if (!todayJump || surface !== "today") return;
    const timer = setTimeout(() => {
      const target = todayRows.current[todayJump.id];
      target?.scrollIntoView?.({ behavior: "instant", block: "start" });
      target?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
  }, [todayJump, surface]);

  return {
    agentRows,
    agentSetup,
    todayRows,
    agentJump,
    todayJump,
    openAgentTool,
    openTool,
  };
}
