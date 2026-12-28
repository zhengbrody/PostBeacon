import { OUTREACH_HOLD_LABEL, OUTREACH_STATUS_LABEL, outreachHold } from "./outreach";
import { ROUND_AVAILABILITY_LABEL, ROUND_STATUS_LABEL, roundCheckInSummary } from "./round";
import type {
  Experiment,
  Fact,
  AnalysisReceipt,
  ProductProfile,
  GenerateResult,
  MarketingStrategy,
  PlatformContent,
  ProductMemory,
  WorkspaceState,
} from "./types";
import { scheduleDate } from "./dates";
import { successContractSummary, OUTCOME_METRICS, outcomeSignal } from "./successContract";
import { VARIABLE_LABELS } from "./experimentQueue";

export interface ExportSnapshot {
  url?: string;
  profile: ProductProfile | null;
  strategy?: MarketingStrategy | null;
  result: GenerateResult | null;
  launchDate?: string;
  facts?: Fact[];
  analysisReceipt?: AnalysisReceipt | null;
  // The learning loop travels with the plan: for anonymous users this export
  // is the ONLY way to take experiments/outcomes/memory off the device.
  workspace?: WorkspaceState;
  memory?: ProductMemory;
}

/** Founder-typed text on one line, so a line break cannot start a new block. */
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * Founder-typed wording exactly as written, as a fenced block under a list
 * item. The fence is longer than any run of backticks in the text and every
 * line is indented, so nothing inside can close it or start a heading.
 */
function verbatimBlock(text: string, indent: string): string[] {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return [
    "",
    `${indent}${fence}text`,
    ...text.split(/\r\n?|\n/).map((line) => `${indent}${line}`),
    `${indent}${fence}`,
    "",
  ];
}

export function toJson(snap: ExportSnapshot): string {
  return JSON.stringify(snap, null, 2);
}

/** Render the whole CMO launch plan as portable Markdown. */
export function toMarkdown(snap: ExportSnapshot): string {
  const {
    profile,
    strategy,
    result,
    launchDate = "",
    facts,
    analysisReceipt,
    workspace,
  } = snap;
  const out: string[] = [];
  out.push(`# ${profile?.name || "Launch"} — launch plan`, "");
  if (profile?.tagline) out.push(`> ${profile.tagline}`, "");

  if (analysisReceipt) {
    out.push("## Analysis receipt", "");
    out.push(
      `- **Provider:** ${analysisReceipt.provider.provider} · ${analysisReceipt.provider.model}${analysisReceipt.provider.fallbackFrom ? ` (fallback from ${analysisReceipt.provider.fallbackFrom})` : ""}`,
      `- **Sources:** ${analysisReceipt.checks.pagesFetched}/${analysisReceipt.sources.length} fetched`,
      `- **Facts:** ${analysisReceipt.checks.claimsVerified} verified · ${analysisReceipt.checks.claimsInferred} inferred · ${analysisReceipt.checks.claimsUnknown} unknown · ${analysisReceipt.checks.claimsDemoted} demoted`
    );
    for (const source of analysisReceipt.sources) {
      out.push(
        `- **${source.kind}:** ${source.status}${source.canonicalUrl ? ` — ${source.canonicalUrl}` : ""}${source.failure ? ` (${source.failure})` : ""}`
      );
    }
    out.push(`- _${analysisReceipt.limitation}_`, "");
  }

  if (facts?.length) {
    out.push("## Fact ledger", "");
    for (const f of facts) {
      if (f.status === "unknown" && !f.claim) {
        out.push(`- **${f.field || f.id}** — _unknown (not assumed)_`);
      } else {
        out.push(
          `- **${f.field || f.id}** [${f.status}] — ${f.claim}${
            f.evidence ? ` _(page: “${f.evidence}”)_` : ""
          }`
        );
      }
    }
    out.push("");
  }

  if (workspace?.successContract) {
    out.push("## Experiment success contract", "");
    out.push(`- **Primary goal:** ${workspace.successContract.primaryGoal}`);
    out.push(`- **Decision rule:** ${successContractSummary(workspace.successContract)}`);
    if (workspace.successContract.baseline !== undefined) {
      out.push(`- **Comparable baseline:** ${workspace.successContract.baseline}`);
    }
    out.push("");
  }

  if (strategy) appendStrategy(out, strategy);

  if (result?.schedule?.length) {
    out.push("## Launch calendar", "");
    for (const s of result.schedule) {
      const d = scheduleDate(launchDate, s.day);
      out.push(`- **Day ${s.day}${d ? ` · ${d}` : ""}** — ${s.action}`);
    }
    out.push("");
  }

  if (workspace?.experiments.length) {
    appendExperiments(out, "Experiment log", workspace.experiments);
  }
  if (workspace?.archivedExperiments?.length) {
    appendExperiments(
      out,
      "Archived experiments (earlier plans)",
      workspace.archivedExperiments
    );
  }
  if (workspace?.rounds?.length) {
    out.push("## Invitations", "");
    for (const round of workspace.rounds) {
      // A draft's wording is not something the founder agreed to send.
      const wording =
        round.status === "draft" ? "draft wording, not confirmed" : "wording you confirmed";
      const piece = (label: string, text: string | undefined, record?: string) => {
        out.push(
          `  - ${label}: ${[record, text ? `${wording}:` : ""].filter(Boolean).join("; ")}`
        );
        if (text) out.push(...verbatimBlock(text, "    "));
      };
      const posted = round.handoff?.postedAt;
      const sent = round.handoff?.sentAt;
      out.push(
        `- **${oneLine(round.change)}** (${ROUND_STATUS_LABEL[round.status]}; ${ROUND_AVAILABILITY_LABEL[round.availability]})`,
        `  - For: ${oneLine(round.audience)}. To try: ${oneLine(round.tryAction)}. Question: ${oneLine(round.question)}`
      );
      piece(
        "Public post",
        // Once posted, the record is the post exactly as it went out.
        round.handoff?.postedText ?? round.invitation?.publicPost,
        posted
          ? `you recorded it as posted ${posted}${round.handoff?.postUrl ? ` (${round.handoff.postUrl})` : ""}`
          : "not recorded as posted"
      );
      piece(
        "One-to-one message",
        round.invitation?.directMessage,
        sent ? `you recorded it as sent ${sent}` : "not recorded as sent"
      );
      if (round.invitation?.followUp) piece("Follow-up", round.invitation.followUp);
      // What the founder entered, as entered: no reading of it is added.
      for (const entry of round.checkIns ?? [])
        out.push(
          `  - ${entry.checkpoint === "early" ? "Early note" : `${entry.checkpoint} check-in`} (you recorded it ${entry.recordedAt}): ${roundCheckInSummary(entry)}`
        );
      if (round.origin)
        out.push(`  - Announces your verified task: ${oneLine(round.origin.taskTitle)}`);
    }
    out.push("");
  }
  if (workspace?.outreach?.length) {
    // Founder-typed text stays inside its bullet: a line break cannot start a new block.
    const flat = (text: string) => text.replace(/[\r\n\u2028\u2029]+/g, " ").trim();
    out.push("## People to contact", "");
    for (const contact of workspace.outreach) {
      const hold = outreachHold(contact);
      out.push(
        `- **${flat(contact.label)}** (${OUTREACH_STATUS_LABEL[contact.status]}${hold ? `; ${OUTREACH_HOLD_LABEL[hold]}` : ""})${contact.url ? ` ${contact.url}` : ""}`,
        `  - Their need: ${flat(contact.need)}`
      );
      if (contact.invitedRound)
        out.push(
          `  - You recorded inviting them on ${new Date(contact.invitedRound.at).toISOString().slice(0, 10)} with: ${flat(contact.invitedRound.change)}`
        );
    }
    out.push("");
  }
  if (workspace?.plannedExperiments?.length) {
    out.push("## Planned experiment queue", "");
    for (const plan of workspace.plannedExperiments) {
      out.push(
        `- **${plan.platformName}** (${plan.status}) — ${plan.angle}; ${VARIABLE_LABELS[plan.variable]}; venue: ${plan.venue || "unconfirmed"}; source: ${plan.sourceExperimentId || "user-selected trial opportunity"}; plan: ${plan.id}${plan.executionId ? `; execution: ${plan.executionId}` : ""}`
      );
      if (plan.opportunity) {
        const trial = plan.opportunity;
        if (trial.mode === "product-led") {
          out.push(
            `  - Mode: product-led; no external demand evidence.`,
            `  - Product fact references: ${trial.factIds?.join(", ") || "not recorded"}; venue rules: user checked ${trial.rulesUserCheckedAt}, not independently reviewed.`
          );
        } else if (trial.source) {
          out.push(
            `  - Source: ${trial.source.url} (${trial.source.verification}); rules: user checked ${trial.rulesUserCheckedAt}, not independently reviewed.`,
            `  - Demand excerpt: “${trial.source.quote}”`
          );
        } else {
          out.push("  - Demand source: unavailable; not reconstructed.");
        }
        out.push(
          `  - Trial audience: ${trial.audience}`,
          `  - Trial entry: ${trial.entryUrl}`
        );
        trial.steps.forEach((step, i) => out.push(`  - Trial step ${i + 1}: ${step}`));
        out.push(`  - Feedback question: ${trial.feedbackQuestion}`);
      }
    }
    out.push("");
  }

  const research = workspace?.opportunityResearch;
  if (research) {
    out.push(
      "## Product trial research — hypotheses, not verified demand",
      "",
      `Task: ${research.input.task}`,
      `Mode: ${research.input.mode === "product-led" ? "product-led; no external demand evidence" : "evidence-led; submitted sources, not verified demand"}`,
      `Audience: ${research.input.audience}`,
      `Entry: ${research.input.entryUrl}`,
      `Provider: ${research.example ? "fictional example; no model call" : research.meta ? `${research.meta.provider} / ${research.meta.model}` : research.input.mode === "product-led" ? "not recorded" : "none; no usable source"}`,
      ""
    );
    for (const source of research.sources)
      out.push(
        `- ${source.url} — ${source.verification}; rules unknown; checked ${source.checkedAt}`,
        `  - Excerpt: “${source.quote}”`
      );
    for (const opportunity of research.opportunities)
      out.push(
        `- Fit hypothesis: ${opportunity.whyFit}; product facts: ${opportunity.factIds.join(", ")}`
      );
    out.push("");
  }

  for (const c of result?.content || []) {
    out.push(`## ${c.platformName}`, "");
    const pb = c.playbook;
    if (pb) {
      if (pb.whyThisPlatform) out.push(`*Why this platform:* ${pb.whyThisPlatform}`);
      if (pb.howToPost) out.push(`*How to post:* ${pb.howToPost}`);
      if (pb.whatToAvoid) out.push(`*Avoid:* ${pb.whatToAvoid}`);
      if (pb.postingWindow) out.push(`*Post during:* ${pb.postingWindow}`);
      out.push("");
    }
    appendPosts(out, c);
    if (pb?.firstReplies?.length) {
      out.push("*First replies to seed discussion:*");
      pb.firstReplies.forEach((r) => out.push(`- ${r}`));
      out.push("");
    }
  }
  return out.join("\n");
}

/** Just the ready-to-post content, per platform — the copy-all-posts payload. */
export function postsToMarkdown(result: GenerateResult): string {
  const out: string[] = [];
  for (const c of result.content) {
    out.push(`## ${c.platformName}`, "");
    appendPosts(out, c);
  }
  return out.join("\n");
}

function appendPosts(out: string[], c: PlatformContent) {
  c.posts.forEach((post, i) => {
    if (c.posts.length > 1) out.push(`### Post ${i + 1}`, "");
    out.push(`**${post.hook}**`, "", post.body, "");
    if (post.imageSuggestion) out.push(`*Image:* ${post.imageSuggestion}`);
    if (post.bestTime) out.push(`*Best time:* ${post.bestTime}`);
    if (post.caveats) out.push(`*Caveat:* ${post.caveats}`);
    out.push("");
  });
}

/** Append the strategic CMO plan (everything that isn't per-platform content). */
function appendStrategy(out: string[], s: MarketingStrategy) {
  if (s.executiveSummary) out.push("## Executive summary", "", s.executiveSummary, "");
  if (s.positioning) out.push("## Positioning", "", s.positioning, "");
  if (s.antiPositioning) out.push(`**Don't position it as:** ${s.antiPositioning}`, "");
  if (s.overallStrategy) out.push("## The play", "", s.overallStrategy, "");
  if (s.coldStart) out.push(`**Cold start:** ${s.coldStart}`, "");

  if (s.audienceSegments?.length) {
    out.push("## Audience", "");
    for (const a of s.audienceSegments) {
      out.push(
        `- **${a.label}** (${a.tier}) — ${a.description}${a.whereTheyHang ? ` _Found in: ${a.whereTheyHang}_` : ""}`
      );
    }
    out.push("");
  }

  if (s.phases?.length) {
    out.push("## The plan, in phases", "");
    for (const p of s.phases) {
      out.push(`### ${p.window} — ${p.focus}`);
      p.actions.forEach((a) => out.push(`- ${a}`));
      out.push("");
    }
  }

  if (s.founderChecklist?.length) {
    out.push("## Founder checklist", "");
    for (const t of s.founderChecklist) out.push(`- **${t.when}** — ${t.task}`);
    out.push("");
  }

  if (s.risks?.length) {
    out.push("## Where this goes sideways", "");
    for (const r of s.risks) {
      out.push(`- **${r.area}** — ${r.risk} _Avoid it: ${r.mitigation}_`);
    }
    out.push("");
  }

  if (s.iterationLoop?.length) {
    out.push("## After you post: what to watch", "");
    for (const m of s.iterationLoop) {
      out.push(`- **${m.signal}** — ${m.read} _If weak: ${m.ifWeak}_`);
    }
    out.push("");
  }
}

/** The M15 learning loop: what was published, what came back, what it taught. */
function appendExperiments(out: string[], heading: string, experiments: Experiment[]) {
  out.push(`## ${heading}`, "");
  for (const e of experiments) {
    const when = e.publishedAt.slice(0, 10);
    out.push(
      `### ${e.platformName}${e.community ? ` · ${e.community}` : ""} — ${when} (${e.status})`
    );
    if (e.hypothesis) out.push(`*Hypothesis:* ${e.hypothesis}`);
    if (e.successContract) {
      out.push(`*Success contract:* ${successContractSummary(e.successContract)}`);
    }
    if (e.angle) out.push(`*Angle:* ${e.angle}`);
    if (e.snapshot) {
      out.push(
        `*Published comparison:* ${VARIABLE_LABELS[e.snapshot.variable]} — ${e.snapshot.heldConstant}`,
        `*Published audience / voice:* ${e.snapshot.audience} / ${e.snapshot.publisherVoice}`,
        `*Published hook:* ${e.snapshot.draft.hook}`,
        "",
        e.snapshot.draft.body,
        ""
      );
      for (const fact of e.snapshot.facts)
        out.push(`- Published fact [${fact.status}] ${fact.id}: ${fact.claim}`);
    }
    if (e.opportunity) {
      if (e.opportunity.mode === "product-led") {
        out.push(
          "*Trial mode:* product-led; no external demand evidence.",
          `*Trial product facts:* ${e.opportunity.factIds?.join(", ") || "not recorded"}; venue rules user-checked, not independently reviewed.`
        );
      } else if (e.opportunity.source) {
        out.push(
          `*Trial source:* ${e.opportunity.source.url} (${e.opportunity.source.verification}); venue rules user-checked, not independently reviewed.`
        );
      } else {
        out.push("*Trial source:* unavailable; not reconstructed.");
      }
      out.push(
        `*Trial task:* ${e.opportunity.task}`,
        `*Trial audience:* ${e.opportunity.audience}`,
        `*Trial entry:* ${e.opportunity.entryUrl}`,
        `*Feedback question:* ${e.opportunity.feedbackQuestion}`
      );
      e.opportunity.steps.forEach((step, i) => out.push(`- Trial step ${i + 1}: ${step}`));
    }
    for (const o of e.outcomes) {
      const metrics = OUTCOME_METRICS.flatMap((metric) => {
        const value = outcomeSignal(o, metric);
        return value === undefined
          ? []
          : [
              `${value} ${metric === "custom" ? e.successContract?.customSignalLabel || "custom signal" : metric}`,
            ];
      }).join(" · ");
      out.push(
        `- **${o.checkpoint}**: ${metrics || "no metrics recorded"}${
          o.qualitativeFeedback ? ` — “${o.qualitativeFeedback}”` : ""
        }`
      );
      if (o.unavailableMetrics?.length)
        out.push(`  - Unavailable: ${o.unavailableMetrics.join(", ")}`);
      if (o.invalidatedReason)
        out.push(`  - Invalidated: ${o.invalidatedReason}; excluded from learning memory.`);
      if (o.verdict) {
        out.push(`  - **Verdict:** ${o.verdict.call} — ${o.verdict.reason}`);
      }
    }
    if (e.verdict && !e.outcomes.some((outcome) => outcome.verdict)) {
      out.push(
        `- **Historical final verdict:** ${e.verdict.call} — ${e.verdict.reason} _(checkpoint unavailable)_`
      );
    }
    out.push("");
  }
}

/** Trigger a client-side file download. */
export function downloadFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
