"use client";

import { useEffect, useRef, useState } from "react";
import { activeRound } from "@/lib/round";
import type { useLaunchFlow } from "@/hooks/useLaunchFlow";
import { Button } from "@/components/ui/Button";
import { DiagnosisSummary } from "@/components/app/DiagnosisSummary";
import { EvidenceReview } from "@/components/app/EvidenceReview";
import { FactLedger } from "@/components/app/FactLedger";
import { LaunchSetup } from "@/components/app/LaunchSetup";
import { ProfileForm } from "@/components/app/ProfileForm";
import { SourceCoverageReceipt } from "@/components/app/SourceCoverageReceipt";
import { OutreachCard } from "@/components/app/results/OutreachCard";
import { RoundCard } from "@/components/app/results/RoundCard";
import { ToolDisclosure } from "@/components/app/results/ToolDisclosure";
import { WeeklyTaskCard } from "@/components/app/results/WeeklyTaskCard";
import { diagnosisRowStatus, strategyBlocker } from "@/lib/setupSummary";
import {
  outreachStatus,
  placeTools,
  roundStatus,
  weeklyTaskStatus,
  type ToolId,
  type ToolStatus,
} from "@/lib/toolStatus";
import type { EvidenceSourceInput, ProductProfile } from "@/lib/types";

/**
 * The page's one primary action. When it cannot proceed the reason is beside
 * it, in words, without opening anything.
 */
export function DiagnoseActions({
  blocker,
  goal,
  loading,
  onStartOver,
  onBuildStrategy,
}: {
  blocker: string | null;
  goal?: string;
  loading: boolean;
  onStartOver: () => void;
  onBuildStrategy: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <p
        role={blocker ? "status" : undefined}
        className={`min-w-0 flex-1 basis-56 text-sm ${
          blocker ? "text-amber-300" : "text-neutral-400"
        }`}
      >
        {blocker ?? `The strategy will optimize for ${goal}.`}
      </p>
      {/* Below sm the primary button comes first, at full width. */}
      <div className="flex flex-col-reverse gap-2 max-sm:w-full sm:flex-row">
        <Button variant="ghost" touch onClick={onStartOver}>
          ← Start over
        </Button>
        <Button touch onClick={onBuildStrategy} disabled={loading || Boolean(blocker)}>
          Build focused strategy →
        </Button>
      </div>
    </div>
  );
}

/**
 * M29.2 Diagnose as one short page with one primary action: what was found,
 * any pending question, the goal, then "Build focused strategy". Everything
 * else is a closed row below the button whose status says what is inside.
 * The three tool rows are the ones Today shows (`placeTools`), with the same
 * cards and state, so the short path needs no strategy.
 */
export function DiagnoseStep({
  f,
  profile,
  onBuildStrategy,
  onReanalyze,
  jump,
  onJumpDone,
}: {
  f: ReturnType<typeof useLaunchFlow>;
  profile: ProductProfile;
  /** Already wrapped in the history guard by the page. */
  onBuildStrategy: () => void;
  onReanalyze: (sources: EvidenceSourceInput[]) => void;
  /** A plan link that leads to one of the tool rows: open it and land on it. */
  jump?: { id: ToolId; count: number } | null;
  onJumpDone?: () => void;
}) {
  // After the page has put this step at its top, bring the asked-for row into
  // view, opened (its `openSignal`) and focused. The jump is then handed back,
  // so returning to Diagnose later does not repeat it.
  const toolRows = useRef<Partial<Record<ToolId, HTMLDivElement | null>>>({});
  // M30.4 "Announce this" on a verified task opens the update row below.
  const [announce, setAnnounce] = useState<{ taskId: string; count: number }>();
  useEffect(() => {
    if (!jump) return;
    const frame = requestAnimationFrame(() => {
      const target = toolRows.current[jump.id];
      if (target) {
        target.scrollIntoView({ behavior: "instant", block: "start" });
        target.focus({ preventScroll: true });
      }
      onJumpDone?.();
    });
    return () => cancelAnimationFrame(frame);
  }, [jump, onJumpDone]);
  const tools = placeTools({
    hasProfile: true,
    hasGoal: Boolean(f.successContract),
    hasProductUrl: Boolean(f.url),
    saved: f.demo || Boolean(f.projectId),
  }).today;
  const toolStatuses: Partial<Record<ToolId, ToolStatus>> = {
    "weekly-task": weeklyTaskStatus(f.workspace.weeklyTask),
    round: roundStatus(f.workspace.rounds, f.round.now),
    outreach: outreachStatus(f.workspace.outreach),
  };
  const toolCard = (id: ToolId) =>
    id === "weekly-task" ? (
      <WeeklyTaskCard
        key={`weekly:${f.demo}:${f.weeklyTask.task?.id ?? ""}`}
        controller={f.weeklyTask}
        workspace={f.workspace}
        facts={f.facts}
        productName={profile.name}
        productUrl={f.url}
        demo={f.demo}
        onAnnounce={
          activeRound(f.workspace.rounds)
            ? undefined
            : (taskId) => {
                setAnnounce({ taskId, count: (announce?.count ?? 0) + 1 });
                const row = toolRows.current.round;
                row?.scrollIntoView?.({ behavior: "instant", block: "start" });
                row?.focus({ preventScroll: true });
              }
        }
      />
    ) : id === "round" ? (
      <RoundCard controller={f.round} announce={announce} />
    ) : id === "outreach" ? (
      <OutreachCard controller={f.outreach} />
    ) : null;

  return (
    <div className="space-y-4">
      <DiagnosisSummary profile={profile} facts={f.facts} />
      <FactLedger
        facts={f.facts}
        // The growth goal has one home in LaunchSetup below. Keeping the
        // same question in two adjacent cards made the intake feel broken.
        questions={f.questions.filter((question) => question.id !== "conversionGoal")}
        mode="questions"
        onConfirm={f.confirmFact}
        onCorrect={f.correctFact}
        onDelete={f.deleteFact}
        onAnswer={f.answerQuestion}
      />
      <LaunchSetup
        launchDate={f.launchDate}
        setLaunchDate={f.setLaunchDate}
        weeklyMinutes={f.workspace.weeklyMinutes}
        setWeeklyMinutes={f.setWeeklyMinutes}
        successContract={f.successContract}
        stage={profile.stage}
        setSuccessContract={f.setSuccessContract}
        publisherVoice={profile.publisherVoice}
        setPublisherVoice={(publisherVoice) => f.setProfile({ ...profile, publisherVoice })}
      />

      <DiagnoseActions
        blocker={strategyBlocker(profile)}
        goal={profile.conversionGoal}
        loading={f.loading}
        onStartOver={f.reset}
        onBuildStrategy={onBuildStrategy}
      />

      <div className="space-y-2 pt-2">
        <ToolDisclosure
          title="Edit the diagnosis"
          status={diagnosisRowStatus(profile)}
          autoOpen={false}
        >
          <ProfileForm profile={profile} setProfile={f.setProfile} />
        </ToolDisclosure>
        <EvidenceReview facts={f.facts}>
          {f.analysisReceipt && (
            <SourceCoverageReceipt
              receipt={f.analysisReceipt}
              loading={f.loading}
              example={f.demo}
              onReanalyze={onReanalyze}
            />
          )}
          <FactLedger
            facts={f.facts}
            questions={[]}
            mode="evidence"
            onConfirm={f.confirmFact}
            onCorrect={f.correctFact}
            onDelete={f.deleteFact}
            onAnswer={f.answerQuestion}
          />
        </EvidenceReview>
      </div>

      <section aria-labelledby="skip-the-plan" className="space-y-2 pt-2">
        <h2 id="skip-the-plan" className="text-sm text-neutral-400">
          <span className="font-medium text-neutral-200">Or skip the plan.</span> One task
          or one invitation needs the facts above, not a channel strategy.
        </h2>
        {tools.map(({ id, title }) => (
          <div
            key={id}
            ref={(node) => {
              toolRows.current[id] = node;
            }}
            tabIndex={-1}
            aria-label={title}
            className="scroll-mt-4 rounded-xl"
          >
            <ToolDisclosure
              title={title}
              status={toolStatuses[id] ?? { text: "", attention: false }}
              openSignal={
                (jump?.id === id ? jump.count : 0) +
                (id === "round" ? (announce?.count ?? 0) : 0)
              }
              autoOpen={false}
            >
              {toolCard(id)}
            </ToolDisclosure>
          </div>
        ))}
      </section>
    </div>
  );
}
