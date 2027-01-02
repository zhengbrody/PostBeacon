"use client";

import type { Ref } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

/**
 * Shown on the Agent surface in place of the tool rows when they cannot be
 * used yet: the plan lacks a profile or goal, or the project is not saved to
 * the account. It says which, and offers the one way to fix it.
 */
export function AgentSetupCard({
  ref,
  missing,
  onCompleteSetup,
  onSaveProject,
}: {
  ref: Ref<HTMLDivElement>;
  missing: "needs-setup" | "needs-save";
  onCompleteSetup: () => void;
  onSaveProject: () => void | Promise<unknown>;
}) {
  return (
    <Card ref={ref} tabIndex={-1} aria-label="Agent setup" className="p-5 sm:p-6">
      <p className="text-[13px] font-semibold text-accent-300">Agent</p>
      <h3 className="mt-2 text-xl font-semibold">Give your next post a clear goal</h3>
      <p className="my-3 text-sm text-neutral-400">
        {missing === "needs-setup"
          ? "This saved plan needs a product profile and success definition before preparing a trial invitation. Your old plan is preserved."
          : "Save this project to your account before starting a persistent task. No research runs in the background yet."}
      </p>
      {missing === "needs-setup" ? (
        <Button variant="outline" onClick={onCompleteSetup}>
          Finish setup →
        </Button>
      ) : (
        <Button variant="outline" onClick={() => void onSaveProject()}>
          Save project first →
        </Button>
      )}
    </Card>
  );
}
