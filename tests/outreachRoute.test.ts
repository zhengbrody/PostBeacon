import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { DEMO_PROJECT } from "@/lib/demo";

const seams = vi.hoisted(() => ({ guard: vi.fn(), llm: vi.fn() }));
vi.mock("@/lib/usage", () => ({ guardRoute: seams.guard }));
vi.mock("@/lib/llm", () => ({ generateJsonOnce: seams.llm }));
import { POST } from "@/app/api/outreach/route";
import { trialProductFacts } from "@/lib/opportunityResearch";
import { OUTREACH_BUDGET } from "@/lib/outreachServer";

const body = (extra: Record<string, unknown> = {}) => ({
  provider: "openai",
  profile: DEMO_PROJECT.profile,
  facts: DEMO_PROJECT.facts,
  productUrl: "https://example.com",
  people: [
    { alias: "c1", need: "Cannot tell which channel to try first" },
    { alias: "c2", need: "Spends hours writing launch posts" },
  ],
  ...extra,
});
function request(payload: unknown, origin = "https://postbeacon.app") {
  return new NextRequest("https://postbeacon.app/api/outreach", {
    method: "POST",
    headers: { "Content-Type": "application/json", origin },
    body: JSON.stringify(payload),
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  seams.guard.mockResolvedValue({ userId: "owner" });
  seams.llm.mockResolvedValue({
    data: {
      messages: [
        {
          id: "c1",
          message: "You said picking a channel is hard. I built this.",
          factIds: [],
        },
        { id: "c5", message: "Nobody asked for this one", factIds: [] },
      ],
    },
    meta: { provider: "openai", model: "test-model" },
  });
});

describe("outreach route: spend, identity and privacy boundary", () => {
  it("drafts the whole batch with exactly one bounded model request", async () => {
    const response = await POST(request(body()));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const data = await response.json();
    // A message for someone who was not in the request is dropped.
    expect(data.drafts.map((d: { alias: string }) => d.alias)).toEqual(["c1"]);
    expect(seams.llm).toHaveBeenCalledTimes(1);
    const call = seams.llm.mock.calls[0][0];
    expect(call.provider).toBe("openai");
    expect(call.maxTokens).toBe(OUTREACH_BUDGET.maxTokens);
    const sent = JSON.parse(call.user);
    expect(Object.keys(sent).sort()).toEqual(
      ["claimsNeverToUse", "people", "product", "productUrl", "verifiedFacts"].sort()
    );
    expect(sent.people).toEqual([
      { id: "c1", need: "Cannot tell which channel to try first" },
      { id: "c2", need: "Spends hours writing launch posts" },
    ]);
    const verified = trialProductFacts(DEMO_PROJECT.facts).map((f) => f.id);
    expect(sent.verifiedFacts.map((f: { id: string }) => f.id)).toEqual(
      verified.slice(0, OUTREACH_BUDGET.facts)
    );
    expect(call.user.length).toBeLessThan(6000);
  });

  it("gives the model no sentence to copy and forbids promising to fix their problem", async () => {
    await POST(request(body()));
    const system: string = seams.llm.mock.calls[0][0].system;
    // The first prompt carried an example question; a real draft returned it word for word.
    expect(system).not.toMatch(/for example|e\.g\.|would you try/i);
    expect(system).not.toContain("?");
    expect(system).toContain("no two messages in the batch may end with the same question");
    expect(system).toMatch(/Never claim or imply that the product fixes, prevents, solves/);
    expect(system).toContain("unless one verifiedFact states exactly that");
    expect(system.length).toBeLessThan(2600);
  });

  it("tells the model the sender only knows what the person said, and to keep the product to one sentence", async () => {
    await POST(request(body()));
    const system: string = seams.llm.mock.calls[0][0].system;
    // A real draft opened "I see your Reddit post was removed" and listed features for three sentences.
    expect(system).toContain("told back as something they said");
    expect(system).toContain("The sender knows only their words.");
    expect(system).toContain(
      "Never claim that the sender saw, noticed, read, watched, found or came across their post or their situation"
    );
    // Three literal openers ("You mentioned", ...) were a template every draft would copy.
    expect(system).not.toMatch(/"(?:You|I) [^"]*"/);
    expect(system).toContain("no two messages in the batch may open with the same words");
    expect(system).toContain("AT MOST ONE sentence about what it does");
    expect(system).toContain("never a list of features");
    // The earlier rules are still there.
    expect(system).toContain("using ONLY verifiedFacts");
    expect(system).toContain("Never make a fact stronger than its words");
    expect(system).toContain('Always "I", never "we" or "our"');
    expect(system).toContain("can be answered in one line");
  });

  it("asks for a sentence about what the product does and a person-specific question last", async () => {
    await POST(request(body()));
    const system: string = seams.llm.mock.calls[0][0].system;
    // Production, 2026-12-12: the product sentence was a count and the link followed a generic question.
    expect(system).toContain(
      "the fact that states something the product DOES for its user"
    );
    expect(system).toContain(
      "A count of platforms, categories or features says nothing about what it does"
    );
    expect(system).toContain("The LAST sentence is ONE question");
    expect(system).toContain("nothing comes after it");
    expect(system).toContain("It repeats a specific thing from their need");
    // Production, 2026-12-14: "before the question" lost the link, and both product
    // sentences grew a clause about what the product ensures or streamlines.
    expect(system).toContain(
      "it appears exactly once, in parentheses right after the product's name"
    );
    expect(system).toContain("end that sentence there");
    expect(system).toContain(
      "no added clause about what that ensures, streamlines, simplifies or improves"
    );
  });

  it("puts the product link back when the model leaves it out", async () => {
    seams.llm.mockResolvedValueOnce({
      data: {
        messages: [
          {
            id: "c1",
            message: `You said you cannot tell which channel to try first. I built ${DEMO_PROJECT.profile.name}. Which channel did you try last?`,
            factIds: [],
          },
        ],
      },
      meta: { provider: "openai", model: "gpt-4o" },
    });
    const res = await POST(request(body({ productUrl: "https://example.com" })));
    const data = await res.json();
    expect(data.drafts[0].message).toBe(
      `You said you cannot tell which channel to try first. I built ${DEMO_PROJECT.profile.name} (https://example.com). Which channel did you try last?`
    );
  });

  it("asks about the person's own words, and never sends the goal, its signal or its target", async () => {
    await POST(
      request(
        body({
          successContract: {
            primaryGoal: "Get replies from founders",
            primarySignal: "replies",
            minimumResult: 7,
            evaluationWindow: "72h",
          },
        })
      )
    );
    const call = seams.llm.mock.calls[0][0];
    expect(call.user).not.toContain("Get replies from founders");
    expect(call.user).not.toMatch(/goal|signal|successContract|minimumResult/i);
    expect(call.system).not.toMatch(/signal|goal/i);
    expect(call.system).toContain("asks about what they said and not about the product");
  });

  it("requires a signed-in owner and spends nothing otherwise", async () => {
    seams.guard.mockResolvedValue({ userId: null });
    expect((await POST(request(body()))).status).toBe(503);
    seams.guard.mockResolvedValue({
      response: NextResponse.json({ error: "limit" }, { status: 429 }),
    });
    expect((await POST(request(body()))).status).toBe(429);
    expect(seams.llm).not.toHaveBeenCalled();
  });

  it("refuses another origin before checking the account", async () => {
    expect((await POST(request(body(), "https://evil.example"))).status).toBe(403);
    expect(seams.guard).not.toHaveBeenCalled();
  });

  it("refuses a body that carries more than a need per person, or another provider", async () => {
    for (const bad of [
      body({ provider: "deepseek" }),
      body({ people: [] }),
      body({ people: [{ alias: "real-id", need: "Cannot tell which channel" }] }),
      body({
        people: Array.from({ length: 6 }, () => ({ alias: "c1", need: "long enough" })),
      }),
    ])
      expect((await POST(request(bad))).status).toBe(400);
    expect(seams.llm).not.toHaveBeenCalled();
  });

  it("spends nothing when no product fact is verified", async () => {
    const response = await POST(
      request(
        body({ facts: DEMO_PROJECT.facts.map((f) => ({ ...f, status: "inferred" })) })
      )
    );
    expect(response.status).toBe(400);
    expect(seams.llm).not.toHaveBeenCalled();
  });

  it("says so when nothing usable comes back", async () => {
    seams.llm.mockResolvedValue({
      data: { messages: [{ id: "c1", message: "Hi [Name]" }] },
      meta: { provider: "openai", model: "test-model" },
    });
    const response = await POST(request(body()));
    expect(response.status).toBe(502);
    expect((await response.json()).error).toContain("unchanged");
  });
});
