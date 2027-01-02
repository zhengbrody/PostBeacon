// @vitest-environment jsdom
// The real /app page against a stand-in Supabase client: what a reload reopens,
// what it must never reopen, and what merely opening a project may write.
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppPage from "@/app/app/page";
import { useLaunchFlow } from "@/hooks/useLaunchFlow";
import { DEMO_PROJECT } from "@/lib/demo";
import { readOpenProject, rememberOpenProject } from "@/lib/openProject";
import { deferred, mountHook } from "./helpers/reactHook";

interface Row {
  id: string;
  name: string;
  url: string;
  updated_at: string;
  [key: string]: unknown;
}
type Session = { user: { id: string; email: string; user_metadata: object } } | null;
type Listener = (event: string, session: Session) => void;

const backend = vi.hoisted(() => ({
  listeners: new Set<(event: string, session: unknown) => void>(),
  session: null as unknown,
  announced: false,
  rows: {} as Record<string, unknown[]>,
  calls: [] as string[],
  listGate: null as Promise<unknown> | null,
  loads: new Set<object>(),
}));

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) =>
    createElement("a", { href }, children),
}));

// Count real project loads (not the example) by action identity, so a reducer
// React happens to run twice still counts once.
vi.mock("@/hooks/launchFlowReducer", async (original) => {
  const actual = await original<typeof import("@/hooks/launchFlowReducer")>();
  const flowReducer: typeof actual.flowReducer = (state, action) => {
    if (action.type === "PROJECT_LOADED" && !action.demo) backend.loads.add(action);
    return actual.flowReducer(state, action);
  };
  return { ...actual, flowReducer };
});

vi.mock("@/lib/supabase/client", () => {
  function query(table: string) {
    let op = "";
    let owner = "";
    const chain = {
      select: () => step("select"),
      upsert: () => step("upsert"),
      delete: () => step("delete"),
      eq: (column: string, value: string) => {
        if (column === "user_id") owner = value;
        return chain;
      },
      order: () => chain,
      limit: () => chain,
      in: () => chain,
      abortSignal: () => chain,
      then: (done: (value: unknown) => unknown, fail?: (error: unknown) => unknown) => {
        backend.calls.push(`${table}.${op}`);
        const result = {
          data: table === "projects" && op === "select" ? (backend.rows[owner] ?? []) : [],
          error: null,
        };
        const gate = table === "projects" && op === "select" ? backend.listGate : null;
        return Promise.resolve(gate)
          .then(() => result)
          .then(done, fail);
      },
    };
    function step(next: string) {
      op ||= next;
      return chain;
    }
    return chain;
  }
  const client = {
    auth: {
      // Like the real client: every subscriber is told the session it joins.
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

const saved = (id: string, name: string): Row => ({
  id,
  name,
  url: `https://${name.toLowerCase()}.example`,
  profile: { ...DEMO_PROJECT.profile, name },
  strategy: null,
  result: null,
  posted: {},
  updated_at: "2026-12-01T00:00:00.000Z",
  meta: { facts: [], selected: [] },
});

const stored = new Map<string, string>();
let container: HTMLDivElement;
let root: Root;
let providersGate: Promise<unknown> | null;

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
const planCards = () => container.querySelectorAll('ol[aria-label="Agent plan"]');
const button = (label: string) => {
  const found = [...container.querySelectorAll("button")].find((item) =>
    (item.textContent ?? "").includes(label)
  );
  if (!found) throw new Error(`No button: ${label}`);
  return found;
};
const click = async (label: string) => {
  await act(async () => button(label).click());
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
const scrollTo = vi.fn();
const navButton = (label: string) => {
  const found = [
    ...container.querySelectorAll<HTMLButtonElement>('nav[aria-label="Workspace"] button'),
  ].find((item) => item.textContent === label);
  if (!found) throw new Error(`No nav item: ${label}`);
  return found;
};
const currentNav = () =>
  container.querySelector('nav[aria-label="Workspace"] [aria-current="page"]')?.textContent;
const writes = () => backend.calls.filter((call) => !call.endsWith(".select"));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  providersGate = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input);
      if (path.startsWith("/api/providers")) await providersGate;
      const body = path.startsWith("/api/providers") ? { providers: ["openai"] } : {};
      return { ok: true, status: 200, json: async () => body };
    })
  );
  backend.listeners.clear();
  backend.session = null;
  backend.announced = false;
  backend.rows = { A: [saved("p1", "Alpha"), saved("p2", "Beta")], B: [] };
  backend.calls = [];
  backend.listGate = null;
  backend.loads.clear();
  stored.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  window.history.replaceState({}, "", "/app");
  scrollTo.mockClear();
  vi.stubGlobal("scrollTo", scrollTo);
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

describe("/app: a reload returns to the open project", () => {
  it("reopens the remembered project exactly once", async () => {
    rememberOpenProject("A", "p1");
    await mount();
    await signIn("A");
    expect(backend.loads.size).toBe(1);
    expect(text()).toContain("Alpha");
    expect(urlField()).toBeNull(); // Diagnose, not a blank Analyze step
    await settle(5000);
    expect(backend.loads.size).toBe(1);
    expect(readOpenProject()).toEqual({ userId: "A", projectId: "p1" });
  });

  it("never opens one account's remembered project for another, and removes the note", async () => {
    rememberOpenProject("A", "p1");
    backend.rows.B = [saved("p1", "Alpha")]; // even if the id were somehow listed
    await mount();
    await signIn("B");
    expect(backend.loads.size).toBe(0);
    expect(urlField()?.value).toBe("");
    expect(stored.has("postbeacon:open-project")).toBe(false);
  });

  it("stays blank after the walkthrough is left, instead of reopening a second time", async () => {
    rememberOpenProject("A", "p1");
    await mount();
    await signIn("A");
    await click("Analyze");
    await click("fictional 3-minute walkthrough");
    expect(text()).toContain("Fictional example");
    await click("Try your own URL");
    await settle(5000);
    expect(backend.loads.size).toBe(1);
    expect(urlField()?.value).toBe("");
    expect(planCards()).toHaveLength(1);
  });

  it("does not reopen when the walkthrough was opened before the project list arrived", async () => {
    rememberOpenProject("A", "p1");
    const gate = deferred<void>();
    backend.listGate = gate.promise;
    await mount();
    await signIn("A");
    await click("fictional 3-minute walkthrough");
    await click("Try your own URL");
    await act(async () => gate.resolve());
    await settle(5000);
    expect(backend.loads.size).toBe(0);
    expect(urlField()?.value).toBe("");
  });

  it("treats typing and deleting before the list arrives as a page already in use", async () => {
    rememberOpenProject("A", "p1");
    const gate = deferred<void>();
    backend.listGate = gate.promise;
    await mount();
    await signIn("A");
    await typeUrl("a");
    await typeUrl("");
    await act(async () => gate.resolve());
    await settle();
    expect(backend.loads.size).toBe(0);
    expect(urlField()?.value).toBe("");
  });

  it("always shows the example for ?demo=1 and never reopens over it", async () => {
    window.history.replaceState({}, "", "/app?demo=1");
    rememberOpenProject("A", "p1");
    await mount();
    await signIn("A");
    await settle(5000);
    expect(text()).toContain("Fictional example");
    expect(text()).toContain(DEMO_PROJECT.profile.name);
    expect(backend.loads.size).toBe(0);
    expect(writes()).toEqual([]);
  });
});

describe("/app: opening a project is not editing it", () => {
  it("writes nothing after a reopen with no input, then saves the first real edit", async () => {
    rememberOpenProject("A", "p1");
    await mount();
    await signIn("A");
    await settle(5000);
    expect(backend.loads.size).toBe(1);
    expect(writes()).toEqual([]);
    expect(backend.calls.filter((call) => call === "projects.select")).toHaveLength(1);

    await click("Analyze");
    await typeUrl("https://alpha.example/pricing");
    await settle(5000);
    expect(writes().filter((call) => call === "projects.upsert")).toHaveLength(1);
  });

  it("writes nothing when a project is opened from its chip", async () => {
    await mount();
    await signIn("A");
    await click("Beta");
    await settle(5000);
    expect(backend.loads.size).toBe(1);
    expect(text()).toContain("Beta");
    expect(writes()).toEqual([]);
  });

  it("still saves a brand-new project that was never loaded", async () => {
    await mount();
    await signIn("A");
    await typeUrl("https://new.example");
    await settle(5000);
    expect(writes().filter((call) => call === "projects.upsert")).toHaveLength(1);
  });
});

describe("/app: layout and the account boundary", () => {
  it("puts the URL field before the plan on Analyze, and shows the plan once per step", async () => {
    rememberOpenProject("A", "p1");
    await mount();
    await signIn("A");
    expect(planCards()).toHaveLength(1); // Diagnose
    await click("Analyze");
    const field = urlField();
    expect(planCards()).toHaveLength(1);
    expect(
      field &&
        field.compareDocumentPosition(planCards()[0]) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("leaves the auth spinner when sign-in arrives after everything else has settled", async () => {
    await mount(); // providers already answered: nothing else will re-render
    expect(urlField()).toBeNull();
    await signIn("A");
    expect(urlField()).not.toBeNull();
    expect(text()).toContain("Sign out");
  });

  it("never shows account A's open plan to account B", async () => {
    rememberOpenProject("A", "p1");
    await mount();
    await signIn("A");
    expect(text()).toContain("Alpha");
    await signIn("B");
    expect(text()).not.toContain("Alpha");
    expect(urlField()?.value).toBe("");
    expect(backend.loads.size).toBe(1);
    expect(readOpenProject()).toBeNull();
  });
});

describe("discarding a browser draft", () => {
  it("leaves the note of which saved project is open untouched", async () => {
    rememberOpenProject("A", "p1");
    const hook = await mountHook(useLaunchFlow, "A");
    try {
      await act(async () => hook.current.clearLocalDraft());
      expect(readOpenProject()).toEqual({ userId: "A", projectId: "p1" });
    } finally {
      await hook.unmount();
    }
  });
});

describe("/app: the one navigation", () => {
  it("opens each surface at the top of the page", async () => {
    window.history.replaceState({}, "", "/app?demo=1");
    await mount();
    await settle(5000);
    expect(currentNav()).toBe("Today");
    scrollTo.mockClear();
    await act(async () => navButton("Library").click());
    expect(currentNav()).toBe("Library");
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "instant" });
    await act(async () => navButton("Library").click());
    expect(scrollTo).toHaveBeenCalledTimes(1);
    await act(async () => navButton("Setup").click());
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it("opens the example on Today for the next account", async () => {
    window.history.replaceState({}, "", "/app?demo=1");
    await mount();
    await signIn("A");
    await settle(5000);
    await act(async () => navButton("Review").click());
    expect(currentNav()).toBe("Review");
    await signIn("B");
    await settle(5000);
    expect(text()).toContain(DEMO_PROJECT.profile.name);
    expect(currentNav()).toBe("Today");
  });

  it("keeps Diagnose to one primary button and closed rows, and builds the example without a request", async () => {
    window.history.replaceState({}, "", "/app?demo=1");
    await mount();
    await settle(5000);
    await act(async () => navButton("Setup").click());
    const primary = [...container.querySelectorAll("button")].filter((item) =>
      item.className.includes("bg-accent-600 text-white")
    );
    // Closed rows keep their tools mounted; only what is not hidden counts.
    expect(
      primary.filter((item) => !item.closest("[hidden]")).map((item) => item.textContent)
    ).toEqual(["Build focused strategy →"]);
    for (const row of [
      "Edit the diagnosis",
      "Review all evidence",
      "This week's task",
      "Update to invitation",
      "People to contact",
    ]) {
      const toggle = button(row);
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(
        document.getElementById(toggle.getAttribute("aria-controls") ?? "")?.hidden
      ).toBe(true);
    }
    const requests = vi.mocked(fetch).mock.calls.length;
    await click("Build focused strategy");
    expect(container.querySelector('[aria-current="step"]')?.textContent).toContain(
      "Strategy"
    );
    expect(vi.mocked(fetch).mock.calls.length).toBe(requests);
  });

  it("lands a plan link to the weekly task on its opened row on Diagnose", async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    window.history.replaceState({}, "", "/app?demo=1");
    await mount();
    await settle(5000);
    await act(async () => navButton("Agent").click());
    const step = [...container.querySelectorAll('ol[aria-label="Agent plan"] li')].find(
      (item) => (item.textContent ?? "").includes("Pick one product task for this week")
    );
    const link = [...(step?.querySelectorAll("button") ?? [])].find(
      (item) => item.textContent === "Open this week's task"
    );
    if (!link) throw new Error("No link on the weekly-task step");
    await act(async () => link.click());
    await settle(50);
    expect(container.querySelector('[aria-current="step"]')?.textContent).toContain(
      "Diagnose"
    );
    const row = container.querySelector<HTMLElement>('[aria-label="This week\'s task"]');
    const toggle = row?.querySelector("button");
    expect(toggle?.getAttribute("aria-expanded")).toBe("true");
    expect(
      document.getElementById(toggle?.getAttribute("aria-controls") ?? "")?.hidden
    ).toBe(false);
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(scrolled.mock.contexts[0]).toBe(row);
    expect(document.activeElement).toBe(row);
    // The other rows stay closed, and coming back later does not jump again.
    expect(button("Update to invitation").getAttribute("aria-expanded")).toBe("false");
    await click("Analyze");
    await click("Diagnose");
    await settle(50);
    expect(scrolled).toHaveBeenCalledTimes(1);
  });

  it("says on the example's Strategy when the goal was changed, and only then", async () => {
    window.history.replaceState({}, "", "/app?demo=1");
    await mount();
    await settle(5000);
    await act(async () => navButton("Setup").click());
    await click("Build focused strategy");
    expect(container.querySelector('[role="note"]')).toBeNull();
    await click("Back");
    await click("Paying customers");
    const requests = vi.mocked(fetch).mock.calls.length;
    await click("Build focused strategy");
    expect(container.querySelector('[role="note"]')?.textContent).toContain(
      "prepared for the example's original goal"
    );
    expect(vi.mocked(fetch).mock.calls.length).toBe(requests);
  });
});
