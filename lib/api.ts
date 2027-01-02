import { getSupabase } from "./supabase/client";
import { OUTCOME_METRICS } from "./successContract";
import type { AgentRun, AgentRunList } from "./agentRuns";
import type {
  BufferConnectionCommand,
  BufferConnectionList,
  BufferConnectionResult,
} from "./bufferConnections";
import type {
  BufferDeliveryCommand,
  BufferDeliveryList,
  BufferDeliveryResult,
} from "./bufferPublishing";
import type {
  AgentMissionCommand,
  AgentMissionList,
  AgentMissionResponse,
} from "./agentMissions";
import type { ApiErrorCode } from "./errors";
import type {
  Provider,
  ProductProfile,
  MarketingStrategy,
  GenerateResult,
  GenerationMeta,
  PlatformPost,
  PlatformPlaybook,
  ClarifyingQuestion,
  CopilotReplyV2,
  CopilotRequest,
  Fact,
  AnalysisReceipt,
  EvidenceSourceInput,
  GuestPreviewProviderCapability,
  GuestPreviewResult,
  SuccessContract,
  OpportunityResearch,
  TrialResearchInput,
  WeeklyTaskIntake,
} from "./types";
import type { WeeklyTaskProposalResponse } from "./weeklyTaskServer";
import type { OutreachDraftResponse } from "./outreachServer";
import type { RoundInputs } from "./round";
import type { RoundDraftResponse } from "./roundServer";

export interface UsageInfo {
  enabled: boolean;
  signedIn?: boolean;
  plan?: string;
  used?: number;
  limit?: number;
  remaining?: number | null;
}

export interface ApiError extends Error {
  code?: ApiErrorCode;
  status?: number;
}

/** Attach the Supabase access token so the server can identify the user. */
async function authHeader(expectedUserId?: string): Promise<Record<string, string>> {
  const sb = getSupabase();
  if (!sb) {
    if (expectedUserId !== undefined)
      throw new Error("Your session changed. Sign in again.");
    return {};
  }
  const { data } = await sb.auth.getSession();
  if (
    expectedUserId !== undefined &&
    (!expectedUserId || data.session?.user.id !== expectedUserId)
  )
    throw new Error("Your session changed. The operation was stopped.");
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function post<T>(
  path: string,
  body: unknown,
  signal?: AbortSignal,
  expectedUserId?: string
): Promise<T> {
  const authorization = await authHeader(expectedUserId);
  signal?.throwIfAborted();
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authorization },
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Every route emits the shared ApiErrorBody shape (lib/errors.ts).
    const body = data as { error?: string; code?: ApiErrorCode };
    const err = new Error(body.error || `${path} failed`) as ApiError;
    err.code = body.code;
    err.status = res.status;
    throw err;
  }
  return data as T;
}

/** Same response contract as post(), but intentionally carries no account
 * bearer. Only the separately quota-gated guest preview may use this seam. */
async function postGuest<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const response = data as { error?: string; code?: ApiErrorCode };
    const err = new Error(response.error || `${path} failed`) as ApiError;
    err.code = response.code;
    err.status = res.status;
    throw err;
  }
  return data as T;
}

// Single typed surface for the browser → server calls. Keeps fetch boilerplate
// out of components and the hook.
/**
 * What a Copilot request may carry out of the browser: an allowlist, field by
 * field, matching what the server's schema reads (lib/validate.ts). Anything
 * else in the workspace stays here by default — the weekly task, contacts,
 * invitations, earlier plans, the audit log, research, reminder settings, and
 * every field a later version adds — until someone lists it below on purpose.
 * Durable and exported project history is not changed by this.
 */
export function boundedCopilotRequest(body: CopilotRequest): CopilotRequest {
  const workspace = body.workspace;
  return {
    provider: body.provider,
    profile: body.profile,
    strategy: body.strategy,
    result: body.result,
    facts: body.facts,
    workspace: workspace
      ? {
          successContract: workspace.successContract,
          plannedExperiments: workspace.plannedExperiments,
          experiments: workspace.experiments.slice(-30).map((experiment) => ({
            id: experiment.id,
            platformId: experiment.platformId,
            platformName: experiment.platformName,
            community: experiment.community,
            angle: experiment.angle,
            variant: experiment.variant,
            hypothesis: experiment.hypothesis,
            trackedUrl: experiment.trackedUrl,
            publishedAt: experiment.publishedAt,
            status: experiment.status,
            postIdx: experiment.postIdx,
            plannedExperimentId: experiment.plannedExperimentId,
            snapshot: experiment.snapshot,
            successContract: experiment.successContract,
            verdict: experiment.verdict,
            outcomes: experiment.outcomes.slice(-6).map((outcome) => ({
              id: outcome.id,
              checkpoint: outcome.checkpoint,
              recordedAt: outcome.recordedAt,
              ...Object.fromEntries(
                OUTCOME_METRICS.flatMap((metric) =>
                  outcome[metric] === undefined ? [] : [[metric, outcome[metric]]]
                )
              ),
              unavailableMetrics: outcome.unavailableMetrics,
              invalidatedReason: outcome.invalidatedReason,
              qualitativeFeedback: outcome.qualitativeFeedback,
              verdict: outcome.verdict,
            })),
          })),
          taskLog: [],
        }
      : undefined,
    memory: body.memory,
    launchDate: body.launchDate,
    action: body.action,
    question: body.question,
    targetPlatformId: body.targetPlatformId,
    targetPostIdx: body.targetPostIdx,
    history: body.history,
  };
}

export const api = {
  bufferConnections: async (
    ownerId: string,
    signal?: AbortSignal
  ): Promise<BufferConnectionList> => {
    const authorization = await authHeader(ownerId);
    signal?.throwIfAborted();
    const response = await fetch("/api/buffer/connections", {
      headers: authorization,
      cache: "no-store",
      signal,
    });
    const data = await response.json();
    if (!response.ok)
      throw new Error(data.error || "Publishing connection could not be read.");
    return data;
  },
  bufferConnectionCommand: (
    body: BufferConnectionCommand,
    ownerId: string,
    signal?: AbortSignal
  ) => post<BufferConnectionResult>("/api/buffer/connections", body, signal, ownerId),
  bufferDeliveries: async (
    projectId: string,
    ownerId: string,
    signal?: AbortSignal
  ): Promise<BufferDeliveryList> => {
    const authorization = await authHeader(ownerId);
    signal?.throwIfAborted();
    const response = await fetch(
      `/api/buffer/deliveries?projectId=${encodeURIComponent(projectId)}`,
      { headers: authorization, cache: "no-store", signal }
    );
    const data = await response.json();
    if (!response.ok)
      throw new Error(data.error || "Publishing receipts could not be read.");
    return data;
  },
  bufferDeliveryCommand: (
    body: BufferDeliveryCommand,
    ownerId: string,
    signal?: AbortSignal
  ) => post<BufferDeliveryResult>("/api/buffer/deliveries", body, signal, ownerId),
  agentMission: async (
    projectId: string,
    ownerId: string,
    signal?: AbortSignal
  ): Promise<AgentMissionList> => {
    const authorization = await authHeader(ownerId);
    signal?.throwIfAborted();
    const res = await fetch(
      `/api/agent-missions?projectId=${encodeURIComponent(projectId)}`,
      { headers: authorization, cache: "no-store", signal }
    );
    const data = await res.json();
    if (!res.ok)
      throw new Error(data.error || "Daily research settings could not be loaded.");
    return data;
  },
  agentMissionCommand: (body: AgentMissionCommand, ownerId: string, signal?: AbortSignal) =>
    post<AgentMissionResponse>("/api/agent-missions", body, signal, ownerId),
  agentRuns: async (
    projectId: string,
    ownerId: string,
    signal?: AbortSignal
  ): Promise<AgentRunList> => {
    const authorization = await authHeader(ownerId);
    signal?.throwIfAborted();
    const res = await fetch(`/api/agent-runs?projectId=${encodeURIComponent(projectId)}`, {
      headers: authorization,
      cache: "no-store",
      signal,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Agent tasks could not be loaded.");
    return data;
  },
  agentCommand: (body: unknown, ownerId: string, signal?: AbortSignal) =>
    post<AgentRun>("/api/agent-runs", body, signal, ownerId),
  providers: () =>
    fetch("/api/providers").then((r) => r.json()) as Promise<{
      providers: Provider[];
      guestPreviewEnabled?: boolean;
      guestPreview?: GuestPreviewProviderCapability;
      retentionDays?: number | null;
    }>,
  /** Signed-out, strictly quota-limited preview. Deliberately does not attach
   * an account bearer token or persist the returned data. */
  guestPreview: (url: string, deepseekConsent: boolean, signal?: AbortSignal) =>
    postGuest<GuestPreviewResult>("/api/preview", { url, deepseekConsent }, signal),
  analyze: (
    url: string,
    provider: Provider,
    evidenceSources: EvidenceSourceInput[] = [],
    signal?: AbortSignal
  ) =>
    post<{
      profile: ProductProfile;
      facts: Fact[];
      questions: ClarifyingQuestion[];
      meta: GenerationMeta;
      receipt: AnalysisReceipt;
      page: { url: string; title: string };
    }>("/api/analyze", { url, provider, evidenceSources }, signal),
  strategy: (
    profile: ProductProfile,
    provider: Provider,
    facts: Fact[],
    successContract?: SuccessContract,
    signal?: AbortSignal
  ) =>
    post<MarketingStrategy>(
      "/api/strategy",
      {
        profile,
        provider,
        facts,
        successContract,
      },
      signal
    ),
  generate: (
    profile: ProductProfile,
    platformIds: string[],
    provider: Provider,
    facts: Fact[],
    successContract?: SuccessContract,
    signal?: AbortSignal
  ) =>
    post<GenerateResult>(
      "/api/generate",
      {
        profile,
        platformIds,
        provider,
        facts,
        successContract,
      },
      signal
    ),
  regenerate: (
    profile: ProductProfile,
    platformId: string,
    provider: Provider,
    facts: Fact[],
    successContract?: SuccessContract,
    signal?: AbortSignal
  ) =>
    post<{ posts: PlatformPost[]; playbook?: PlatformPlaybook; meta?: GenerationMeta }>(
      "/api/regenerate",
      { profile, platformId, provider, facts, successContract },
      signal
    ),
  copilot: (body: CopilotRequest, signal?: AbortSignal) =>
    post<CopilotReplyV2>("/api/copilot", boundedCopilotRequest(body), signal),
  opportunities: (
    body: {
      provider: "openai" | "deepseek";
      productUrl: string;
      profile: ProductProfile;
      facts: Fact[];
      successContract: SuccessContract;
      input: TrialResearchInput;
      bannedClaims?: string[];
    },
    signal?: AbortSignal
  ) => post<OpportunityResearch>("/api/opportunities", body, signal),
  /** One explicit weekly-task proposal. Owner-bound: a changed session stops it. */
  weeklyTask: (
    body: {
      provider: "openai";
      profile: ProductProfile;
      facts: Fact[];
      successContract?: SuccessContract;
      intake: WeeklyTaskIntake;
      bannedClaims?: string[];
    },
    expectedUserId: string,
    signal?: AbortSignal
  ) => post<WeeklyTaskProposalResponse>("/api/weekly-task", body, signal, expectedUserId),
  /** One explicit request that drafts messages for the people on the list. */
  outreach: (
    body: {
      provider: "openai";
      profile: ProductProfile;
      facts: Fact[];
      productUrl?: string;
      people: { alias: string; need: string }[];
      bannedClaims?: string[];
    },
    expectedUserId: string,
    signal?: AbortSignal
  ) => post<OutreachDraftResponse>("/api/outreach", body, signal, expectedUserId),
  /** One explicit request that writes one invitation for the open round. */
  round: (
    body: {
      provider: "openai";
      profile: ProductProfile;
      facts: Fact[];
      productUrl?: string;
      round: RoundInputs;
      bannedClaims?: string[];
    },
    expectedUserId: string,
    signal?: AbortSignal
  ) => post<RoundDraftResponse>("/api/round", body, signal, expectedUserId),
  usage: async (): Promise<UsageInfo> => {
    const res = await fetch("/api/usage", { headers: { ...(await authHeader()) } });
    return res.json();
  },
  checkout: () => post<{ url: string }>("/api/billing/checkout", {}),
  // ---- data rights (M17) ----
  /** Everything the signed-in user owns, as a pretty-printed JSON string. */
  exportAccount: async (expectedUserId: string, signal?: AbortSignal): Promise<string> => {
    const authorization = await authHeader(expectedUserId);
    signal?.throwIfAborted();
    const res = await fetch("/api/account/export", {
      headers: authorization,
      signal,
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error || "Export failed.");
    }
    return res.text();
  },
  deleteAccount: (expectedUserId: string, signal?: AbortSignal) =>
    post<{ ok: boolean }>(
      "/api/account/delete",
      { confirm: "delete my account" },
      signal,
      expectedUserId
    ),
};
