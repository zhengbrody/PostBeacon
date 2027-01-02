"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import type { AgentCommand } from "@/lib/agentInbox";
import {
  QUICK_INTENTS,
  routeIntent,
  type AgentIntentId,
  type IntentState,
} from "@/lib/agentIntent";

const CHIP =
  "min-h-11 rounded-full border border-line px-4 text-sm text-neutral-200 transition-colors hover:border-accent-500 hover:text-white";

/**
 * "What should we work on?" The text is read by a fixed keyword table
 * (`lib/agentIntent.ts`), never by a model. Typing or pressing a chip only
 * shows where it leads; the founder presses again to go there, and nothing
 * here starts a model request.
 */
export function AgentCommandInput({
  state,
  onCommand,
}: {
  state: IntentState;
  onCommand: (command: AgentCommand) => void;
}) {
  const [text, setText] = useState("");
  const [asked, setAsked] = useState<{ text: string; chip?: AgentIntentId }>();
  const inputId = useId();
  // Derived on every render, so the route always describes the current state.
  const route = asked ? routeIntent(asked.text, state, asked.chip) : undefined;
  return (
    <section aria-labelledby={`${inputId}-title`} className="space-y-3">
      <h2 id={`${inputId}-title`} className="text-xl font-semibold text-neutral-100">
        What should we work on?
      </h2>
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim()) setAsked({ text });
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          Say it in your own words
        </label>
        <input
          id={inputId}
          type="text"
          value={text}
          maxLength={300}
          autoComplete="off"
          placeholder="For example: I just shipped dark mode"
          onChange={(event) => {
            setText(event.target.value);
            setAsked(undefined);
          }}
          className="min-h-11 w-full min-w-0 flex-1 rounded-lg border border-line bg-surface/60 px-3 text-base text-neutral-100 placeholder:text-neutral-500 focus:border-accent-500 focus:outline-none"
        />
        <Button
          type="submit"
          variant="outline"
          className="min-h-11"
          disabled={!text.trim()}
        >
          Show where this goes
        </Button>
      </form>
      {/* Directly under the box: where the words would lead, before anything happens. */}
      {route && (
        <div
          role="status"
          className="space-y-3 rounded-xl border border-accent-700/60 bg-accent-950/20 p-4"
        >
          <p className="text-[15px] leading-relaxed text-neutral-100">{route.notice}</p>
          <div className="flex flex-wrap gap-2">
            {route.command && route.actionLabel && (
              <Button
                variant="outline"
                className="min-h-11"
                onClick={() => {
                  onCommand(route.command!);
                  setAsked(undefined);
                }}
              >
                {route.actionLabel}
              </Button>
            )}
            <Button
              variant="ghost"
              className="min-h-11"
              onClick={() => setAsked(undefined)}
            >
              Not this
            </Button>
          </div>
        </div>
      )}
      <ul className="flex flex-wrap gap-2" aria-label="Common requests">
        {QUICK_INTENTS.map((intent) => (
          <li key={intent.id}>
            <button
              type="button"
              className={CHIP}
              aria-pressed={asked?.chip === intent.id}
              onClick={() => setAsked({ text, chip: intent.id })}
            >
              {intent.label}
            </button>
          </li>
        ))}
      </ul>
      <p className="text-[13px] text-neutral-500">
        This box matches a few plain phrases. It does not call a model and starts nothing by
        itself.
      </p>
    </section>
  );
}
