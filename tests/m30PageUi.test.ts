// @vitest-environment jsdom
// M30.0 — the real /app page against a stand-in Supabase client and fetch:
// what may be written, when a model route may be called, and for which project.
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppPage from "@/app/app/page";
import { DEMO_PROJECT } from "@/lib/demo";
import { readOpenProject, rememberOpenProject } from "@/lib/openProject";
import { NEWER_SCHEMA_MESSAGE } from "@/lib/schemaVersion";
import { deferred } from "./helpers/reactHook";

type Session = { user: { id: string; email: string; user_metadata: object } } | null;
type Listener = (event: string, session: Session) => void;
interface Call {
  table: string;
  op: string;
  payload?: { id?: string; url?: string; meta?: { schemaVersion?: number } };
  id?: string;
}

const backend = vi.hoisted(() => ({
  listeners: new Set<(event: string, session: unknown) => void>(),
  session: null as unknown,
  announced: false,
  rows: {} as Record<string, unknown[]>,
  calls: [] as unknown[],
  gates: {} as Record<string, Promise<unknown> | undefined>,
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) =>
    createElement("a", { href }, children),
}));

vi.mock("@/lib/supabase/client", () => {
  function query(table: string) {
    const call = { table, op: "" } as {
      table: string;
      op: string;
      payload?: unknown;
      id?: string;
    };
    let owner = "";
    const chain = {
      select: () => step("select"),
      upsert: (payload: unknown) => {
        call.payload = payload;
        return step("upsert");
      },
      delete: () => step("delete"),
      eq: (column: string, value: string) => {
        if (column === "user_id") owner = value;
        if (column === "id") call.id = value;
        return chain;
      },
      order: () => chain,
      limit: () => chain,
      in: () => chain,
      abortSignal: () => chain,
      then: (done: (value: unknown) => unknown, fail?: (error: unknown) => unknown) => {
        backend.calls.push(call);
        const listing = table === "projects" && call.op === "select";
        if (table === "projects" && call.op === "delete")
          backend.rows[owner] = (backend.rows[owner] ?? []).filter(
            (row) => (row as { id: string }).id !== call.id
          );
        return Promise.resolve(backend.gates[`${table}.${call.op}`])
          .then(() => ({ data: listing ? (backend.rows[owner] ?? []) : [], error: null }))
          .then(done, fail);
      },
    };
    function step(next: string) {
      call.op ||= next;
      return chain;
    }
    return chain;
  }
  const client = {
    auth: {
      onAuthStateChange(listener: (event: string, session: unknown) => void) {
        backend.listeners.add(listener);
        if (backend.announced)
          queueMicrotask(() => {
            if (backend.listeners.has(listener))
              listener("INITIAL_SESSION", backend.session);
          });
        return {
          data: { subscription: { unsubscribe: () => backend.listeners.delete(listener) } },
        };
      },
      getUser: async () => ({
        data: { user: (backend.session as Session)?.user ?? null },
      }),
      getSession: async () => ({ data: { session: backend.session } }),
      signOut: async () => ({ error: null }),
    },
    from: query,
  };
  return { supabaseConfigured: () => true, getSupabase: () => client };
});

const ALPHA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BETA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PLAN = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const receipt = (url: string) => ({
  completedAt: "2026-12-01T00:00:00.000Z",
  sources: [{ kind: "primary", requestedUrl: url, status: "fetched" }],
  checks: {},
  provider: { provider: "openai", model: "test", generatedAt: "2026-12-01T00:00:00.000Z" },
});
const contract = {
  primaryGoal: "Signups",
  primarySignal: "signups",
  minimumResult: 3,
  evaluationWindow: "72h",
};
/** Analysed, nothing built yet. */
const saved = (id: string, name: string, meta: object = {}) => {
  const url = `https://${name.toLowerCase()}.example`;
  return {
    id,
    name,
    url,
    profile: { ...DEMO_PROJECT.profile, name },
    strategy: null,
    result: null,
    posted: {},
    updated_at: "2026-12-01T00:00:00.000Z",
    meta: {
      schemaVersion: 14,
      facts: [],
      selected: [],
      analysisReceipt: receipt(url),
      workspace: { experiments: [], taskLog: [], successContract: contract },
      ...meta,
    },
  };
};
/** A strategy and no drafts: the state in which the agent's next step is a paid generate. */
const withStrategy = (id: string, name: string) => ({
  ...saved(id, name),
  strategy: DEMO_PROJECT.strategy,
});
const withPlan = (id: string, name: string) => ({
  ...withStrategy(id, name),
  result: DEMO_PROJECT.result,
  meta: { ...saved(id, name).meta, facts: DEMO_PROJECT.facts },
});

const stored = new Map<string, string>();
let container: HTMLDivElement;
let root: Root;
let fetched: string[];
let answers: Record<string, () => Promise<unknown>>;

const settle = (ms = 20) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const signIn = async (id: string | null) => {
  backend.session = id
    ? { user: { id, email: `${id}@example.com`, user_metadata: {} }, access_token: "t" }
    : null;
  backend.announced = true;
  await act(async () => {
    for (const listener of [...backend.listeners] as Listener[])
      listener("SIGNED_IN", backend.session as Session);
  });
  await settle();
};
const mount = async () => {
  await act(async () => root.render(createElement(AppPage)));
  await settle();
};
const text = () => container.textContent ?? "";
const urlField = () => container.querySelector<HTMLInputElement>("#url");
const button = (label: string, exact = false) => {
  const found = [...container.querySelectorAll("button")].find((item) =>
    exact
      ? (item.textContent ?? "").trim() === label
      : (item.textContent ?? "").includes(label) ||
        (item.getAttribute("aria-label") ?? "").includes(label)
  );
  if (!found) throw new Error(`No button: ${label}`);
  return found;
};
const click = async (label: string, exact = false) => {
  await act(async () => button(label, exact).click());
  await settle();
};
const typeUrl = async (value: string) => {
  const field = urlField();
  if (!field) throw new Error("No URL field");
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  await act(async () => {
    setValue?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const navButton = (label: string) => {
  const found = [
    ...container.querySelectorAll<HTMLButtonElement>('nav[aria-label="Workspace"] button'),
  ].find((item) => item.textContent === label);
  if (!found) throw new Error(`No nav item: ${label}`);
  return found;
};
const calls = () => backend.calls as Call[];
const upserts = () => calls().filter((c) => c.table === "projects" && c.op === "upsert");
const writes = () => calls().filter((c) => c.op !== "select");
const posts = (path: string) => fetched.filter((item) => item === path);
const analysis = (name: string) => ({
  profile: {
    name,
    tagline: "t",
    valueProp: "v",
    audience: "a",
    differentiators: [],
    features: [],
    tone: "",
    category: "tool",
    conversionGoal: "Start a trial",
  },
  facts: [],
  questions: [],
  meta: { provider: "openai", model: "test" },
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fetched = [];
  answers = {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input).split("?")[0];
      fetched.push(path);
      // Switched-off tools answer as they do in production with no setup.
      if (/^\/api\/(buffer|agent-missions)/.test(path))
        return { ok: false, status: 503, json: async () => ({ error: "off" }) };
      const body = answers[path]
        ? await answers[path]()
        : path === "/api/providers"
          ? { providers: ["openai"] }
          : path === "/api/agent-runs"
            ? { runs: [], enabled: false }
            : {};
      return { ok: true, status: 200, json: async () => body };
    })
  );
  backend.listeners.clear();
  backend.session = null;
  backend.announced = false;
  backend.rows = { A: [saved(ALPHA, "Alpha"), withStrategy(BETA, "Beta")], B: [] };
  backend.calls = [];
  backend.gates = {};
  stored.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  window.history.replaceState({}, "", "/app");
  vi.stubGlobal("scrollTo", vi.fn());
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("/app: the example never becomes a saved project (P1-1)", () => {
  it("analysing your own URL inside the example saves a new project under a real id", async () => {
    answers["/api/analyze"] = async () => analysis("Mine");
    await mount();
    await signIn("A");
    await click("fictional 3-minute walkthrough");
    expect(text()).toContain("Fictional example");
    await act(async () => navButton("Setup").click());
    await click("Analyze");
    await typeUrl("https://mine.example");
    await click("Analyze product");
    await settle(5000);
    expect(posts("/api/analyze")).toHaveLength(1);
    expect(text()).toContain("Mine");
    expect(text()).not.toContain("Fictional example");
    expect(upserts().length).toBeGreaterThan(0);
    for (const call of upserts()) {
      expect(call.payload?.id).toMatch(UUID);
      expect(JSON.stringify(call.payload)).not.toContain("Cronwise");
    }
    expect(readOpenProject()?.projectId).toMatch(UUID);
    expect(stored.get("postbeacon:open-project")).not.toContain("demo");
  });
});

describe("/app: deleting the open project closes it (P2-3)", () => {
  it("writes nothing after the delete, even with an edit waiting to be saved", async () => {
    rememberOpenProject("A", ALPHA);
    await mount();
    await signIn("A");
    expect(text()).toContain("Alpha");
    await click("Analyze");
    await typeUrl("https://alpha.example/changed"); // an edit now waits in the debounce
    await click("Delete Alpha");
    await click("delete?");
    await settle(10_000);
    const order = writes().map((c) => `${c.table}.${c.op}`);
    expect(order).toEqual(["projects.delete"]);
    expect(calls().find((c) => c.op === "delete")?.id).toBe(ALPHA);
    expect(urlField()?.value).toBe("");
    expect(readOpenProject()).toBeNull();
    // The closed page is a blank one: typing starts a different project.
    await typeUrl("https://next.example");
    await settle(5000);
    expect(upserts()).toHaveLength(1);
    expect(upserts()[0].payload?.id).not.toBe(ALPHA);
  });

  it("deleting another project leaves the open one open and saving", async () => {
    rememberOpenProject("A", ALPHA);
    await mount();
    await signIn("A");
    await click("Delete Beta");
    await click("delete?");
    await settle(5000);
    expect(text()).toContain("Alpha");
    await click("Analyze");
    await typeUrl("https://alpha.example/changed");
    await settle(5000);
    expect(upserts().map((c) => c.payload?.id)).toEqual([ALPHA]);
  });
});

describe("/app: another site inside a saved project is asked first (P2-5)", () => {
  const openAlpha = async () => {
    answers["/api/analyze"] = async () => analysis("Other");
    rememberOpenProject("A", ALPHA);
    await mount();
    await signIn("A");
    await click("Analyze");
  };

  it("asks, and keeping the project sends nothing and restores its address", async () => {
    await openAlpha();
    await typeUrl("other.example");
    await click("Analyze product");
    expect(container.querySelector('[role="alertdialog"]')?.textContent).toContain(
      "Analyze other.example inside this project?"
    );
    expect(text()).toContain("was analysed from alpha.example");
    expect(posts("/api/analyze")).toHaveLength(0);
    await click("Keep this project");
    expect(container.querySelector('[role="alertdialog"]')).toBeNull();
    expect(posts("/api/analyze")).toHaveLength(0);
    expect(urlField()?.value).toBe("https://alpha.example");
  });

  it("replaces only after the founder says so", async () => {
    await openAlpha();
    await typeUrl("https://www.other.example/pricing");
    await click("Analyze product");
    await click("Replace with other.example");
    await settle(5000);
    expect(posts("/api/analyze")).toHaveLength(1);
    expect(text()).toContain("Other");
  });

  it("does not ask for another page of the same site", async () => {
    await openAlpha();
    await typeUrl("https://www.alpha.example/pricing");
    await click("Analyze product");
    expect(container.querySelector('[role="alertdialog"]')).toBeNull();
    expect(posts("/api/analyze")).toHaveLength(1);
  });
});

describe("/app: looking around is not editing", () => {
  it("changing surface and opening rows writes nothing", async () => {
    backend.rows.A = [withPlan(PLAN, "Planned")];
    rememberOpenProject("A", PLAN);
    await mount();
    await signIn("A");
    await settle(5000);
    expect(writes()).toEqual([]);
    for (const surface of ["Agent", "Library", "Progress", "Review", "Today"]) {
      await act(async () => navButton(surface).click());
      await settle(3000);
    }
    // Every closed row and disclosure on Today and Agent, opened.
    for (const surface of ["Today", "Agent"]) {
      await act(async () => navButton(surface).click());
      const closed = [
        ...container.querySelectorAll<HTMLElement>('[aria-expanded="false"], summary'),
      ];
      expect(closed.length).toBeGreaterThan(0);
      for (const item of closed) await act(async () => item.click());
      await settle(3000);
    }
    await act(async () => navButton("Setup").click());
    await settle(5000);
    expect(writes()).toEqual([]);
    expect(
      fetched.filter((path) => /analyze|strategy|generate|copilot/.test(path))
    ).toEqual([]);
  });
});

describe("/app: a project saved by a newer version (P2-10)", () => {
  it("opens read-only and is never written back", async () => {
    backend.rows.A = [saved(ALPHA, "Alpha", { schemaVersion: 99, futureTop: { a: 1 } })];
    rememberOpenProject("A", ALPHA);
    await mount();
    await signIn("A");
    expect(text()).toContain("Alpha");
    expect(text()).toContain(NEWER_SCHEMA_MESSAGE);
    await click("Analyze");
    await typeUrl("https://alpha.example/changed");
    await settle(5000);
    expect(writes()).toEqual([]);
    await click("Save now");
    await settle(5000);
    expect(writes()).toEqual([]);
  });

  it("says nothing about versions for a project of this version", async () => {
    rememberOpenProject("A", ALPHA);
    await mount();
    await signIn("A");
    expect(text()).not.toContain(NEWER_SCHEMA_MESSAGE);
  });
});

describe("/app: an agent run stays in its project (P1-2)", () => {
  it("opening another project mid-run starts no request there", async () => {
    const gate = deferred<unknown>();
    answers["/api/strategy"] = () => gate.promise;
    rememberOpenProject("A", ALPHA);
    await mount();
    await signIn("A");
    expect(text()).toContain("Alpha");
    await click("Run through to drafts");
    expect(posts("/api/strategy")).toHaveLength(1);
    // Beta has a strategy and no drafts: its next agent step is a paid generate.
    await click("Load Beta");
    await settle(5000);
    expect(text()).toContain("Beta");
    await act(async () => gate.resolve(DEMO_PROJECT.strategy));
    await settle(5000);
    expect(posts("/api/generate")).toEqual([]);
    expect(posts("/api/strategy")).toHaveLength(1);
    expect(text()).not.toContain("The run stopped");
  });
});
