import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PERMISSIONS, PERMISSION_GROUPS, permissionSwitches } from "@/lib/agentPermissions";
import {
  emptyMemory,
  validateProposedActions,
  type ActionContext,
} from "@/lib/copilotActions";

/**
 * M30.3: the permission list the Agent surface prints is checked against the
 * code. A row must point at files that exist, and a "never" row must have no
 * command behind it: no Copilot tool and no API route of that name.
 */
const root = process.cwd();
const source = readFileSync(join(root, "lib/copilotActions.ts"), "utf8");
const block = source.slice(
  source.indexOf("const TOOL_SCHEMAS = {"),
  source.indexOf("} as const;", source.indexOf("const TOOL_SCHEMAS = {"))
);
const tools = [...block.matchAll(/^ {2}([a-z_]+): z\b/gm)].map((match) => match[1]);

function routeSegments(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? [name, ...routeSegments(path)] : [];
  });
}
const routes = routeSegments(join(root, "app/api"));

describe("the permission list", () => {
  it("reads the real Copilot tool list and the real routes", () => {
    expect(tools).toHaveLength(9);
    expect(tools).toContain("create_experiment");
    expect(routes).toContain("copilot");
    expect(routes).toContain("deliveries");
  });

  it("has three groups, unique rows, and every row names files that exist", () => {
    expect(PERMISSION_GROUPS.map((group) => group.id)).toEqual([
      "on-its-own",
      "needs-you",
      "never",
    ]);
    expect(new Set(PERMISSIONS.map((row) => row.id)).size).toBe(PERMISSIONS.length);
    for (const group of PERMISSION_GROUPS)
      expect(PERMISSIONS.some((row) => row.group === group.id)).toBe(true);
    for (const row of PERMISSIONS) {
      expect(row.files.length, row.id).toBeGreaterThan(0);
      for (const file of row.files) expect(existsSync(join(root, file)), file).toBe(true);
    }
  });

  it("has no Copilot tool and no route for anything it says the agent never does", () => {
    const never = PERMISSIONS.filter((row) => row.group === "never");
    expect(never.length).toBeGreaterThanOrEqual(7);
    expect(never.filter((row) => row.forbidden).length).toBeGreaterThanOrEqual(5);
    for (const row of never) {
      if (row.forbidden?.tool)
        expect(
          tools.filter((tool) => row.forbidden!.tool!.test(tool)),
          row.id
        ).toEqual([]);
      if (row.forbidden?.route)
        expect(
          routes.filter((segment) => row.forbidden!.route!.test(segment)),
          row.id
        ).toEqual([]);
    }
  });

  it("drops a proposal that names a forbidden command, whatever it carries", () => {
    const ctx: ActionContext = {
      strategy: null,
      result: null,
      facts: [],
      workspace: { experiments: [], taskLog: [] },
      memory: emptyMemory,
      launchDate: "",
    };
    const forged = [
      "post_to_x",
      "publish_post",
      "schedule_post",
      "send_dm",
      "send_email",
      "reply_to_thread",
      "find_people",
      "commit_to_repo",
    ].map((tool) => ({ tool, rationale: "because", evidence: [], text: "hello" }));
    expect(validateProposedActions(forged, ctx)).toEqual({ actions: [], blocked: 8 });
  });

  it("keeps the switches honest: scheduling is gated by the operator's flag and by an approval", () => {
    const deliveries = readFileSync(
      join(root, "app/api/buffer/deliveries/route.ts"),
      "utf8"
    );
    expect(deliveries).toContain("!bufferPublishingEnabled()");
    expect(deliveries).toContain("command.approvalHash");
    const config = readFileSync(join(root, "lib/bufferConfig.ts"), "utf8");
    expect(config).toContain('process.env.BUFFER_PUBLISHING_ENABLED !== "true"');
  });

  it("prints each switch's own state, and says so when it was not read", () => {
    const read = permissionSwitches({
      publishing: "Not available in this beta",
      dailyResearch: "Paused",
    });
    expect(read.map((item) => item.state)).toEqual([
      "Not available in this beta",
      "Paused",
    ]);
    const unread = permissionSwitches({});
    for (const item of unread) expect(item.state).toContain("Not checked here");
    expect(unread[1].note).toContain("never permission to post");
  });
});
