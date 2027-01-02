/**
 * M30.3 what the agent may do, as one list the Agent surface prints.
 *
 * Three groups: what it does on its own inside something the founder started,
 * what waits for the founder's yes, and what it never does. Every row names
 * the code that enforces it (`files`), so the list cannot promise a boundary
 * that is only a sentence. A "never" row also says which command names must
 * not exist; `tests/agentPermissions.test.ts` checks the Copilot tool list and
 * the API routes against them.
 */
export type PermissionGroup = "on-its-own" | "needs-you" | "never";

export interface PermissionRow {
  id: string;
  group: PermissionGroup;
  /** What it is, in the founder's words. */
  capability: string;
  /** How the boundary holds, in one plain sentence. */
  enforcedBy: string;
  /** Where the enforcement lives. */
  files: string[];
  /**
   * For a "never" row: a Copilot tool or an API route whose name matches would
   * be the forbidden command itself.
   */
  forbidden?: { tool?: RegExp; route?: RegExp };
}

export const PERMISSION_GROUPS: ReadonlyArray<{
  id: PermissionGroup;
  title: string;
  lead: string;
}> = [
  {
    id: "on-its-own",
    title: "Does on its own, inside what you started",
    lead: "Only after you start the step, and only within that step.",
  },
  {
    id: "needs-you",
    title: "Needs your yes every time",
    lead: "It prepares; the change happens when you confirm it.",
  },
  {
    id: "never",
    title: "Never does",
    lead: "There is no command for these, so no setting can turn them on.",
  },
];

export const PERMISSIONS: ReadonlyArray<PermissionRow> = [
  {
    id: "read-pages",
    group: "on-its-own",
    capability: "Read the pages you submit and pull facts from them",
    enforcedBy:
      "Only addresses you enter are fetched, through one checked fetch; a fact counts as verified only when its quote is found on the page.",
    files: ["lib/safeFetch.ts", "lib/facts.ts", "app/api/analyze/route.ts"],
  },
  {
    id: "organise",
    group: "on-its-own",
    capability: "Work out your next step, what is due and what waits for you",
    enforcedBy: "Computed in code from what you recorded. No model is asked.",
    files: ["lib/nextMove.ts", "lib/agentInbox.ts", "lib/checkpoints.ts"],
  },
  {
    id: "read-results",
    group: "on-its-own",
    capability: "Read a result against your goal",
    enforcedBy:
      "A fixed rule compares the numbers you typed with the goal you set. A model never judges a result, and a blank is never a zero.",
    files: ["lib/today.ts", "lib/successContract.ts"],
  },
  {
    id: "truth-check",
    group: "on-its-own",
    capability: "Check every draft against your verified facts",
    enforcedBy:
      "A deterministic check runs on each draft; a draft that fails cannot be copied or recorded as posted.",
    files: ["lib/contentSafety.ts"],
  },
  {
    id: "draft-in-scope",
    group: "on-its-own",
    capability: "Write drafts for the step you started",
    enforcedBy:
      "One bounded request per step, with no retry for invitations, contact messages and the product task. The result is a draft, never a change to your plan.",
    files: [
      "lib/generate.ts",
      "lib/roundServer.ts",
      "lib/outreachServer.ts",
      "lib/weeklyTaskServer.ts",
    ],
  },
  {
    id: "standing-research",
    group: "on-its-own",
    capability: "Check the public sources you approved, at most once a day",
    enforcedBy:
      "Only with your standing authorization: the exact queries and sites you listed, both consents, a 30-day expiry and shared daily limits.",
    files: [
      "lib/agentMissions.ts",
      "lib/agentMissionServer.ts",
      "app/api/agent-missions/tick/route.ts",
    ],
  },
  {
    id: "change-facts",
    group: "needs-you",
    capability: "Change a product fact",
    enforcedBy:
      "Facts change only when you confirm, correct or delete one. Copilot has no tool that edits a fact.",
    files: ["hooks/launchFlowReducer.ts", "lib/copilotActions.ts"],
  },
  {
    id: "overwrite-draft",
    group: "needs-you",
    capability: "Replace a draft you already have",
    enforcedBy:
      "A rewrite is a proposal with a before and after; it is applied only when you choose it, and a field you edited by hand asks twice. Regenerate on Campaigns asks first when you edited a draft there, and can be undone once.",
    files: [
      "lib/copilotActions.ts",
      "components/app/results/InlinePostWorkbench.tsx",
      "components/app/results/ChannelBlock.tsx",
    ],
  },
  {
    id: "adopt-strategy",
    group: "needs-you",
    capability: "Replace your strategy or analyse the product again",
    enforcedBy:
      "You are asked first, and posts you recorded are archived instead of deleted.",
    files: ["lib/historyGuard.ts"],
  },
  {
    id: "new-source",
    group: "needs-you",
    capability: "Use a new outside source",
    enforcedBy:
      "Research reads only the sources you name. Changing the standing list needs the current revision and both consents again.",
    files: ["lib/opportunityResearchServer.ts", "lib/agentMissions.ts"],
  },
  {
    id: "spend-request",
    group: "needs-you",
    capability: "Start anything that uses a model request",
    enforcedBy:
      "Every paid request starts from a button you press and is counted against your daily allowance before it is sent. Opening or reloading a page sends none.",
    files: ["lib/usage.ts", "lib/agentIntent.ts"],
  },
  {
    id: "confirm-wording",
    group: "needs-you",
    capability: "Treat wording or a product task as agreed",
    enforcedBy:
      "An invitation and a product task move forward only on your explicit confirmation, tied to the version you saw.",
    files: ["lib/round.ts", "lib/weeklyTask.ts"],
  },
  {
    id: "schedule-post",
    group: "needs-you",
    capability: "Schedule a post through Buffer",
    enforcedBy:
      "Off unless the operator switches it on; its state is shown below. Even then each post needs your approval of the exact text, account and time.",
    files: ["app/api/buffer/deliveries/route.ts", "lib/bufferConfig.ts"],
  },
  {
    id: "record-post",
    group: "needs-you",
    capability: "Record that something was posted or sent",
    enforcedBy:
      "“Posted” and “sent” are your own reports. PostBeacon has no way to post or send, so it cannot set them.",
    files: ["hooks/launchFlowReducer.ts", "lib/round.ts", "lib/outreach.ts"],
  },
  {
    id: "change-authorization",
    group: "needs-you",
    capability: "Change what daily search may check",
    enforcedBy:
      "Saving needs the revision you saw and both consents. Pausing always works, even when research is switched off.",
    files: ["lib/agentMissions.ts", "app/api/agent-missions/route.ts"],
  },
  {
    id: "no-posting",
    group: "never",
    capability: "Post anywhere without your approval",
    enforcedBy:
      "Copilot has no posting tool. The one route that can schedule a post (through Buffer) is off unless this deployment turns it on, and even then it sends one exact draft only after you approve that draft, account and time.",
    files: ["lib/copilotActions.ts"],
    forbidden: {
      tool: /post_to|publish|schedule|tweet|autopost/,
      route: /^(post|posts|publish|tweet|autopost)$/,
    },
  },
  {
    id: "no-messages",
    group: "never",
    capability: "Send messages or mass DMs",
    enforcedBy:
      "Contact messages are drafts you copy and send by hand. There is no send path.",
    files: ["lib/outreach.ts", "lib/outreachServer.ts"],
    forbidden: {
      tool: /send|dm|message|email/,
      route: /^(send|dm|dms|message|messages|mail|email)$/,
    },
  },
  {
    id: "no-auto-reply",
    group: "never",
    capability: "Reply in a community for you",
    enforcedBy: "Suggested replies are text for you to post. Nothing answers on its own.",
    files: ["lib/copilotActions.ts"],
    forbidden: {
      tool: /reply|comment|respond/,
      route: /^(reply|replies|comment|comments)$/,
    },
  },
  {
    id: "no-impersonation",
    group: "never",
    capability: "Pose as an ordinary user or invent who is speaking",
    enforcedBy:
      "The draft check blocks impersonation and invented identities, stories and testimonials.",
    files: ["lib/contentSafety.ts"],
  },
  {
    id: "no-lookup",
    group: "never",
    capability: "Look people up or collect contact details",
    enforcedBy:
      "A contact is someone you typed in, or a source whose quote was really found. Nothing searches for people.",
    files: ["lib/outreach.ts"],
    forbidden: {
      tool: /lookup|find_people|search_people|scrape|enrich/,
      route: /^(people|lookup|scrape|enrich|leads)$/,
    },
  },
  {
    id: "no-private-data",
    group: "never",
    capability: "Send a contact's name or link to a model",
    enforcedBy:
      "A contact request carries only the need they described. Invitations, contacts and the product task are left out of Copilot requests.",
    files: ["lib/outreach.ts", "lib/validate.ts", "lib/privacy.ts"],
  },
  {
    id: "no-repo",
    group: "never",
    capability: "Change your product or your repository",
    enforcedBy:
      "PostBeacon never reads or writes your code. A product task is verified only by you.",
    files: ["lib/weeklyTask.ts"],
    forbidden: {
      tool: /repo|commit|deploy|git|pull_request|code/,
      route: /^(repo|repos|git|github|deploy|commit)$/,
    },
  },
  {
    id: "no-research-to-publish",
    group: "never",
    capability: "Treat permission to research as permission to publish",
    enforcedBy:
      "Research ends at “ready for your review”. Publishing has its own switch, its own approval and its own records.",
    files: ["lib/agentRuns.ts", "lib/bufferConfig.ts"],
  },
];

export interface PermissionSwitch {
  id: "scheduled-publishing" | "daily-research";
  label: string;
  /** The tool's own one-line state, or why it is not known. */
  state: string;
  note: string;
}

const NOT_READ = "Not checked here: it needs a saved project with a goal.";

/**
 * The two switches as their own tools report them (from the server's
 * configuration), never a guess. An absent status reads as not checked.
 */
export function permissionSwitches(status: {
  publishing?: string;
  dailyResearch?: string;
}): PermissionSwitch[] {
  return [
    {
      id: "scheduled-publishing",
      label: "Scheduled posting (Buffer)",
      state: status.publishing ?? NOT_READ,
      note: "Off unless the operator switches it on. Even when on, nothing is scheduled without your approval of the exact post.",
    },
    {
      id: "daily-research",
      label: "Daily search",
      state: status.dailyResearch ?? NOT_READ,
      note: "Reads only the public queries and sites you approve. It is never permission to post or to contact anyone.",
    },
  ];
}
