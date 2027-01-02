"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch } from "react";
import { api } from "@/lib/api";
import {
  activeRound,
  announceableTasks,
  applyRoundCommand,
  exampleRoundInvitation,
  roundCheckInStates,
  type RoundCommand,
} from "@/lib/round";
import { roundContext, type FlowAction, type FlowState } from "./launchFlowReducer";

export const ROUND_DRAFT_TIMEOUT_MS = 45_000;
/** How often the clock is re-read while a check-in is still to come. */
const CHECK_IN_TICK_MS = 30_000;

/**
 * Async edge of a round. The round lives in the flow reducer; this hook owns
 * only the one in-flight drafting request and the refusal text. Wording is
 * applied against the revision and product version captured BEFORE the
 * request, so a late response cannot overwrite an edit or reach another
 * project or account.
 */
export function useRound(
  state: FlowState,
  dispatch: Dispatch<FlowAction>,
  ownerId: string | null | undefined,
  openaiAvailable: boolean
) {
  const scope = `${ownerId ?? ""}:${state.projectId}:${state.demo}`;
  const live = useRef({ state, scope });
  live.current = { state, scope };
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ scope: string; text: string } | null>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
      setBusy(null);
    },
    [scope]
  );

  const send = useCallback(
    (command: RoundCommand): string | null => {
      const { state: current, scope: currentScope } = live.current;
      const applied = applyRoundCommand(current.workspace, command, roundContext(current));
      if (!applied.ok) {
        setMessage({ scope: currentScope, text: applied.refusal });
        return applied.refusal;
      }
      setMessage(null);
      dispatch({ type: "ROUND_COMMAND", projectId: current.projectId, command });
      return null;
    },
    [dispatch]
  );

  const draft = useCallback(async () => {
    const { state: source, scope: sourceScope } = live.current;
    if (request.current) return;
    const fail = (text: string) => setMessage({ scope: sourceScope, text });
    const round = activeRound(source.workspace.rounds);
    if (!round || round.status !== "draft")
      return fail("Start an invitation first, or reopen the confirmed one.");
    const bound = { roundId: round.id, revision: round.revision };
    const contextKey = roundContext(source).contextKey;
    if (source.demo) {
      send({
        type: "invitation-received",
        contextKey,
        ...exampleRoundInvitation(round),
        factIds: [],
        ...bound,
        at: new Date().toISOString(),
      });
      return;
    }
    if (!source.profile) return fail("Analyze a product before drafting an invitation.");
    if (!ownerId)
      return fail("Sign in to have the agent draft it, or write it yourself below.");
    if (!source.projectId)
      return fail("Your project is still being saved. Try again in a moment.");
    if (!openaiAvailable)
      return fail(
        "Drafting needs OpenAI, which is not configured here. You can write it yourself below."
      );
    const controller = new AbortController();
    request.current = controller;
    setBusy(sourceScope);
    setMessage(null);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, ROUND_DRAFT_TIMEOUT_MS);
    try {
      const response = await Promise.race([
        api.round(
          {
            provider: "openai",
            profile: source.profile,
            facts: source.facts,
            ...(source.url.trim() ? { productUrl: source.url.trim() } : {}),
            round: {
              change: round.change,
              availability: round.availability,
              audience: round.audience,
              tryAction: round.tryAction,
              question: round.question,
            },
            bannedClaims: source.memory.bannedClaims,
          },
          ownerId,
          controller.signal
        ),
        new Promise<never>((_resolve, reject) =>
          controller.signal.addEventListener("abort", () => reject(new Error("aborted")), {
            once: true,
          })
        ),
      ]);
      if (controller.signal.aborted || live.current.scope !== sourceScope) return;
      send({
        type: "invitation-received",
        contextKey,
        ...response.invitation,
        ...bound,
        at: new Date().toISOString(),
      });
    } catch (error) {
      if (live.current.scope !== sourceScope) return;
      if (timedOut) fail("Drafting timed out. Your invitation is unchanged.");
      else if (!controller.signal.aborted)
        fail(
          error instanceof Error
            ? error.message
            : "Drafting failed. Your invitation is unchanged."
        );
    } finally {
      clearTimeout(timer);
      if (request.current === controller) {
        request.current = null;
        setBusy(null);
      }
    }
  }, [ownerId, openaiAvailable, send]);

  const rounds = state.workspace.rounds ?? [];
  // A check-in opens with the clock, not with a click, so the time is re-read
  // only while one is still to open. Once every check-in is open or closed
  // nothing here changes with time, so the timer stops: at the latest 72 hours
  // after a handoff. An archived round counts for those hours too, because its
  // form under "Earlier invitations" opens the same way.
  const [now, setNow] = useState(() => new Date());
  const awaitingCheckIn = rounds.some((item) =>
    roundCheckInStates(item, now).some((checkIn) => checkIn.state === "not-due")
  );
  useEffect(() => {
    if (!awaitingCheckIn) return;
    setNow(new Date());
    const timer = setInterval(() => setNow(new Date()), CHECK_IN_TICK_MS);
    return () => clearInterval(timer);
  }, [awaitingCheckIn]);

  return {
    now,
    round: activeRound(rounds),
    archived: rounds.filter((item) => item.status === "archived"),
    tasks: announceableTasks(state.workspace),
    facts: state.facts,
    profile: state.profile,
    workspace: state.workspace,
    productUrl: state.url,
    /** How many contacts the founder marked as invited with this round. */
    invitedWith: (roundId: string) =>
      (state.workspace.outreach ?? []).filter(
        (contact) => contact.invitedRound?.roundId === roundId
      ).length,
    demo: state.demo,
    drafting: busy === scope,
    message: message?.scope === scope ? message.text : "",
    canAskAgent: state.demo || (Boolean(ownerId) && openaiAvailable),
    send,
    draft,
    dismissMessage: () => setMessage(null),
  };
}

export type RoundController = ReturnType<typeof useRound>;
