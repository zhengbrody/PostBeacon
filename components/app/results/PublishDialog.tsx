"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Disclosure } from "@/components/ui/Disclosure";
import { Field } from "@/components/ui/Field";
import { DraftSafetyNotice } from "./DraftSafetyNotice";
import { auditDraftSafety, platformCharLimit } from "@/lib/contentSafety";
import { checkpointDueMs } from "@/lib/checkpoints";
import { checkWhen } from "@/lib/execution";
import { describeDraft, versionLabel, versionName } from "@/lib/draftVersions";
import { normalizeTrackedUrl } from "@/lib/trackedUrl";
import { trialPublicationIssues } from "@/lib/opportunityResearch";
import { trialDraftIssues } from "@/lib/trialDraftSafety";
import { projectExperimentContract } from "@/lib/experimentContract";
import {
  TESTED_VARIABLES,
  VARIABLE_LABELS,
  comparisonBoundary,
} from "@/lib/experimentQueue";
import type {
  Fact,
  PlatformContent,
  PlatformRecommendation,
  ProductProfile,
  SuccessContract,
  TestedVariable,
  Experiment,
  TrialOpportunitySnapshot,
} from "@/lib/types";

/** Characters of the body shown before "Show full draft". */
const PREVIEW_CHARS = 120;

export interface PublishDetails {
  community: string;
  angle: string;
  postIdx: number;
  variant: string; // the hook actually used
  trackedUrl: string;
  variable: TestedVariable;
  heldConstant: string;
}

/**
 * The founder's report that a post is live. By default it shows the draft on
 * screen, an optional link and when the checks come; audience, variable, angle,
 * venue and the experiment contract are prefilled under "Advanced details".
 * Confirming sends the same `PublishDetails` either way; nothing is posted by us.
 */
export function PublishDialog({
  content,
  facts,
  profile,
  rec,
  successContract: initialSuccessContract,
  defaultPostIdx,
  initialCommunity,
  initialAngle,
  initialVariable,
  heldConstant,
  sourceExperiment,
  trial: initialTrial,
  trialPlans = [],
  currentTrialContextKey,
  bannedClaims = [],
  lockedDraft = false,
  publishedPostIndices = [],
  demo = false,
  recording = false,
  onConfirm,
  onClose,
}: {
  content: PlatformContent;
  facts: Fact[];
  profile: ProductProfile;
  rec?: PlatformRecommendation;
  successContract?: SuccessContract;
  defaultPostIdx: number;
  /** Optional prefills (e.g. from a confirmed create_experiment proposal). */
  initialCommunity?: string;
  initialAngle?: string;
  initialVariable?: TestedVariable;
  heldConstant?: string;
  sourceExperiment?: Experiment;
  trial?: TrialOpportunitySnapshot;
  trialPlans?: import("@/lib/types").PlannedExperiment[];
  currentTrialContextKey?: string;
  bannedClaims?: string[];
  lockedDraft?: boolean;
  publishedPostIndices?: number[];
  demo?: boolean;
  recording?: boolean;
  onConfirm: (details: PublishDetails) => void;
  onClose: () => void;
}) {
  const [community, setCommunity] = useState(
    initialCommunity ?? rec?.venue ?? rec?.bestMove ?? ""
  );
  const [angle, setAngle] = useState(initialAngle ?? rec?.angle ?? "");
  const [postIdx, setPostIdx] = useState(
    Math.min(defaultPostIdx, Math.max(0, content.posts.length - 1))
  );
  const [trackedUrl, setTrackedUrl] = useState("");
  const [variable, setVariable] = useState<TestedVariable>(
    initialVariable ?? "exploratory"
  );
  const normalizedTrackedUrl = normalizeTrackedUrl(trackedUrl);
  const trackedUrlInvalid = trackedUrl.trim() !== "" && !normalizedTrackedUrl;
  const selectedPost = content.posts[postIdx];
  const selectedPlan = trialPlans.find(
    (item) =>
      item.status !== "cancelled" &&
      item.platformId === content.platformId &&
      item.postIdx === postIdx
  );
  const trial = selectedPlan?.opportunity ?? initialTrial;
  const successContract = selectedPlan?.successContract ?? initialSuccessContract;
  const comparison =
    sourceExperiment && selectedPost
      ? comparisonBoundary(
          sourceExperiment,
          {
            audience: profile.audience,
            publisherVoice: profile.publisherVoice ?? "brand",
            facts,
            draft: selectedPost,
            variable,
            heldConstant: heldConstant ?? "",
            successContract,
          },
          community.trim(),
          angle.trim()
        )
      : {
          variable,
          heldConstant: "Intended variable only; no controlled comparison claimed.",
        };
  const safety = selectedPost
    ? auditDraftSafety(selectedPost, facts, profile, content.platformId)
    : { ready: false, issues: [] };
  const trialIssues =
    trial && selectedPost ? trialPublicationIssues(trial, selectedPost, bannedClaims) : [];
  if (selectedPost)
    trialIssues.push(
      ...trialDraftIssues(
        content.platformId,
        postIdx,
        selectedPost,
        trialPlans,
        currentTrialContextKey,
        bannedClaims
      )
    );
  if (trial?.contextKey && trial.contextKey !== currentTrialContextKey)
    trialIssues.push(
      "Product facts or the success goal changed; prepare a fresh trial invitation"
    );
  const experimentContract = selectedPost
    ? projectExperimentContract({
        profile: trial ? { ...profile, audience: trial.audience } : profile,
        recommendation: rec
          ? {
              ...rec,
              venue: community.trim() || rec.venue,
              angle: angle.trim() || rec.angle,
            }
          : undefined,
        content,
        post: selectedPost,
        successContract,
        variable: comparison.variable,
      })
    : undefined;

  const [openedAt] = useState(() => new Date());
  const [fullDraft, setFullDraft] = useState(false);
  const publishedAt = openedAt.toISOString();
  const bodyPreview =
    selectedPost && !fullDraft && selectedPost.body.length > PREVIEW_CHARS
      ? `${selectedPost.body.slice(0, PREVIEW_CHARS).trimEnd()}…`
      : selectedPost?.body;
  const alreadyTracked = publishedPostIndices.includes(postIdx);
  const limit = platformCharLimit(content.platformId);

  return (
    <Dialog
      title={
        demo
          ? `Simulate a post on ${content.platformName}`
          : `Record your post on ${content.platformName}`
      }
      onClose={onClose}
      footer={
        <>
          <Button
            touch
            disabled={
              recording ||
              !safety.ready ||
              trialIssues.length > 0 ||
              trackedUrlInvalid ||
              alreadyTracked
            }
            title={
              !safety.ready ? "Fix the truth-check issues before recording" : undefined
            }
            onClick={() =>
              onConfirm({
                community: community.trim(),
                angle: angle.trim(),
                postIdx,
                variant: content.posts[postIdx]?.hook ?? "",
                trackedUrl: normalizedTrackedUrl ?? "",
                variable: comparison.variable,
                heldConstant: comparison.heldConstant,
              })
            }
          >
            {recording ? "Recording…" : demo ? "Simulate publish" : "Record this post"}
          </Button>
          <Button variant="outline" touch onClick={onClose}>
            Cancel
          </Button>
        </>
      }
    >
      <p className="mt-1 text-sm text-neutral-400">
        {demo
          ? "Example data. Nothing is posted, sent to a model, or saved."
          : "PostBeacon doesn’t post for you. This records what you did."}
      </p>

      {selectedPost && (
        <div className="mt-4 rounded-lg border border-line bg-surface-2 p-3">
          <div className="text-[13px] font-medium text-neutral-400">
            {versionName(postIdx)}
          </div>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm font-semibold text-neutral-100">
            {selectedPost.hook}
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-neutral-300">
            {bodyPreview}
          </p>
          {selectedPost.body.length > PREVIEW_CHARS && (
            <button
              type="button"
              aria-expanded={fullDraft}
              onClick={() => setFullDraft((current) => !current)}
              className="mt-1 text-[13px] font-medium text-accent-300 hover:text-accent-200 max-sm:min-h-11"
            >
              {fullDraft ? "Show less" : "Show full draft"}
            </button>
          )}
        </div>
      )}

      {/* Gates are never folded: they sit above the fields. */}
      {selectedPost && !safety.ready && (
        <div className="mt-3">
          <DraftSafetyNotice report={safety} />
        </div>
      )}
      {trialIssues.length > 0 && (
        <p role="alert" className="mt-3 text-sm text-amber-300">
          Trial publish blocked: {trialIssues.join("; ")}. Restore the reviewed entry and
          remove banned claims, or prepare a new trial.
        </p>
      )}
      {alreadyTracked && (
        <p className="mt-3 text-sm text-amber-300" role="status">
          This draft is already tracked. Prepare a new follow-up draft instead of creating a
          duplicate execution.
        </p>
      )}

      <div className="mt-4 space-y-3">
        <Field
          label="Link to the post (optional)"
          value={trackedUrl}
          onChange={setTrackedUrl}
          placeholder="https://…"
        />
        {trackedUrlInvalid && (
          <p className="text-[13px] text-red-300" role="alert">
            Use a complete http:// or https:// URL. Relative and non-web links cannot be
            tracked.
          </p>
        )}
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-neutral-400">Published</dt>
          <dd className="text-neutral-100">now</dd>
          <dt className="text-neutral-400">Next check</dt>
          <dd className="text-neutral-100">
            {checkWhen(
              new Date(checkpointDueMs(publishedAt, "24h")).toISOString(),
              openedAt
            )}
            <span className="text-neutral-400">
              {" "}
              · then{" "}
              {checkWhen(
                new Date(checkpointDueMs(publishedAt, "72h")).toISOString(),
                openedAt
              )}
            </span>
          </dd>
        </dl>
      </div>

      <Disclosure label="Advanced details" className="mt-4">
        <div className="space-y-3 p-4">
          {content.posts.length > 1 && (
            <label className="block text-[13px] text-neutral-400">
              Which draft did you post?
              <select
                disabled={lockedDraft || Boolean(sourceExperiment)}
                value={postIdx}
                onChange={(e) => setPostIdx(Number(e.target.value))}
                className="mt-1 block min-h-11 w-full rounded-md border border-line bg-surface-2 px-2 text-sm text-neutral-100 outline-none focus:border-accent-500"
              >
                {content.posts.map((p, i) => (
                  <option key={i} value={i} disabled={publishedPostIndices.includes(i)}>
                    {versionLabel(i, describeDraft(p, limit))}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block text-[13px] text-neutral-400">
            What variable are you testing?
            <select
              disabled={Boolean(initialVariable)}
              value={variable}
              onChange={(event) => setVariable(event.target.value as TestedVariable)}
              className="mt-1 min-h-11 w-full rounded-md border border-line bg-surface-2 px-2 text-sm text-neutral-100"
            >
              {TESTED_VARIABLES.map((item) => (
                <option key={item} value={item}>
                  {VARIABLE_LABELS[item]}
                </option>
              ))}
            </select>
          </label>
          <p className="text-[13px] text-neutral-400">{comparison.heldConstant}</p>
          {!trial ? (
            <>
              <Field
                label="Community / venue (where exactly)"
                value={community}
                onChange={setCommunity}
                placeholder="e.g. r/selfhosted"
              />
              <Field label="Angle you led with" value={angle} onChange={setAngle} />
            </>
          ) : (
            <>
              <p className="text-[13px] text-neutral-400">
                Approved publishing venue: {community}. To change it, prepare and review a
                new trial.
              </p>
              <p className="text-[13px] text-neutral-400">Trial task: {angle}</p>
            </>
          )}

          {experimentContract && (
            <div className="rounded-lg border border-line p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[13px] font-semibold text-accent-300">
                  Experiment contract
                </div>
                <span className="text-[13px] text-neutral-400">Snapshot on publish</span>
              </div>
              <dl className="mt-3 grid gap-2 text-[13px] sm:grid-cols-2">
                <div>
                  <dt className="text-neutral-500">Audience / venue</dt>
                  <dd className="mt-0.5 break-words text-neutral-200">
                    {experimentContract.audience} · {experimentContract.venue}
                  </dd>
                </div>
                <div>
                  <dt className="text-neutral-500">Variable</dt>
                  <dd className="mt-0.5 break-words text-neutral-200">
                    {experimentContract.variable} · {experimentContract.candidate}
                  </dd>
                </div>
                <div>
                  <dt className="text-neutral-500">Angle</dt>
                  <dd className="mt-0.5 break-words text-neutral-200">
                    {experimentContract.angle}
                  </dd>
                </div>
                <div>
                  <dt className="text-neutral-500">Success rule</dt>
                  <dd className="mt-0.5 break-words text-neutral-200">
                    {experimentContract.decisionRule}
                  </dd>
                </div>
              </dl>
              <p className="mt-2 text-[13px] text-neutral-500">
                The full draft, audience, publishing voice, product facts and Success
                Contract are saved as this execution&apos;s snapshot. No causal conclusion
                is implied.
              </p>
            </div>
          )}

          {trial && (
            <div className="rounded-lg border border-line p-3 text-[13px] text-neutral-300">
              <p className="font-semibold">Product trial provenance · exploratory</p>
              <p className="mt-2">Trial audience: {trial.audience}</p>
              <p className="mt-2 break-all">
                {trial.source
                  ? `Demand source: ${trial.source.url} · ${trial.source.verification}. This is not the publishing venue.`
                  : `Product facts only (${trial.factIds?.join(", ") || "none"}). No external demand evidence or venue permission verified.`}
              </p>
              <p className="mt-2">
                Venue rules: user checked at {trial.rulesUserCheckedAt}; not independently
                reviewed.
              </p>
              <ol className="ml-5 mt-2 list-decimal space-y-1">
                {trial.steps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
              <p className="mt-2">Ask: {trial.feedbackQuestion}</p>
              <p className="mt-2">
                Recording a publish is your report; it does not prove anyone tried the
                product. Product activation is still unmeasured.
              </p>
            </div>
          )}
        </div>
      </Disclosure>
    </Dialog>
  );
}
