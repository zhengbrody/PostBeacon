// @vitest-environment jsdom
import { act } from "react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { useAutosave } from "@/hooks/useAutosave";
import { DEMO_PROJECT } from "@/lib/demo";
import type { SupabaseClient } from "@supabase/supabase-js";
import { deferred, mountHook } from "./helpers/reactHook";
import { SAVE_STEP_TIMEOUT_MS, SAVE_TIMEOUT_MESSAGE } from "@/lib/projectSaveError";
const storage = vi.hoisted(() => ({ clear: vi.fn(), save: vi.fn(), mirror: vi.fn() }));
vi.mock("@/lib/storage", () => ({
  DRAFT_SCHEMA_VERSION: 11,
  clearDraft: storage.clear,
  saveDraft: storage.save,
}));
vi.mock("@/lib/workspace", () => ({ syncWorkspaceTables: storage.mirror }));
const signals: AbortSignal[] = [];
type Flow = Parameters<typeof useAutosave>[0];
type Auth = Parameters<typeof useAutosave>[1];
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  signals.length = 0;
  storage.mirror.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllGlobals());
const flow = (name = "Original", id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"): Flow => ({
  projectId: id,
  setProjectId: vi.fn(),
  launchDate: "",
  demo: false,
  snapshot: {
    url: "https://example.org",
    profile: { ...DEMO_PROJECT.profile, name },
    strategy: DEMO_PROJECT.strategy,
    result: DEMO_PROJECT.result,
    facts: [],
    analysisReceipt: null,
    posted: {},
    selected: ["twitter"],
    workspace: { experiments: [], taskLog: [] },
    memory: { bannedClaims: [], angles: [], rewriteFeedback: [], userEditedFields: [] },
  },
});
function client(getUser: ReturnType<typeof vi.fn>, upsert: ReturnType<typeof vi.fn>) {
  // The real builder is awaitable and takes an abort signal; the fake keeps both.
  const builder = (...args: unknown[]) => {
    const pending = (upsert as (...a: unknown[]) => Promise<unknown>)(...args);
    return Object.assign(pending, {
      abortSignal: (signal: AbortSignal) => {
        signals.push(signal);
        return pending;
      },
    });
  };
  return {
    auth: { getUser },
    from: () => ({ upsert: builder }),
  } as unknown as SupabaseClient;
}
/** The page before any project is opened: nothing to save. */
const unopened: Flow = {
  ...flow("", ""),
  snapshot: { ...flow().snapshot, url: "", profile: null },
};
const useRenderedAutosave = (props: { flow: Flow; auth: Auth }) =>
  useAutosave(props.flow, props.auth);

describe("real autosave Hook under delayed requests", () => {
  it("serializes older and newer saves so the old response cannot overwrite the latest", async () => {
    const gate = deferred<{ error: null }>();
    const upsert = vi
      .fn()
      .mockReturnValueOnce(gate.promise)
      .mockResolvedValue({ error: null });
    const sb = client(vi.fn().mockResolvedValue({ data: { user: { id: "A" } } }), upsert);
    const hook = await mountHook(useRenderedAutosave, {
      flow: flow("Old"),
      auth: { userId: "A", supabase: sb },
    });
    let old!: Promise<boolean>, next!: Promise<boolean>;
    try {
      await act(async () => {
        old = hook.current.saveNow();
      });
      expect(upsert).toHaveBeenCalledTimes(1);
      await hook.render({ flow: flow("New"), auth: { userId: "A", supabase: sb } });
      await act(async () => {
        next = hook.current.saveNow();
      });
      expect(upsert).toHaveBeenCalledTimes(1);
      await act(async () => {
        gate.resolve({ error: null });
        await Promise.all([old, next]);
      });
      expect(await old).toBe(true);
      expect(await next).toBe(true);
      expect(upsert.mock.calls.map(([row]) => row.profile.name)).toEqual(["Old", "New"]);
      expect(hook.current.lastSaved).not.toBe("");
    } finally {
      await hook.unmount();
    }
  });
  it("drops an old account save if identity changes while getUser is pending", async () => {
    const gate = deferred<{ data: { user: { id: string } } }>();
    const upsert = vi.fn();
    const sb = client(vi.fn().mockReturnValue(gate.promise), upsert);
    const hook = await mountHook(useRenderedAutosave, {
      flow: flow(),
      auth: { userId: "A", supabase: sb },
    });
    let pending!: Promise<boolean>;
    try {
      await act(async () => {
        pending = hook.current.saveNow();
      });
      await hook.render({
        flow: flow("B", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"),
        auth: { userId: "B", supabase: sb },
      });
      await act(async () => {
        gate.resolve({ data: { user: { id: "A" } } });
        await pending;
      });
      expect(await pending).toBe(false);
      expect(upsert).not.toHaveBeenCalled();
      expect(storage.clear).not.toHaveBeenCalled();
      expect(hook.current.lastSaved).toBe("");
    } finally {
      await hook.unmount();
    }
  });
  it("a completed old-account upsert cannot clear storage or update the new account's UI", async () => {
    const gate = deferred<{ error: null }>();
    const upsert = vi.fn().mockReturnValue(gate.promise);
    const sb = client(vi.fn().mockResolvedValue({ data: { user: { id: "A" } } }), upsert);
    const hook = await mountHook(useRenderedAutosave, {
      flow: flow(),
      auth: { userId: "A", supabase: sb },
    });
    let pending!: Promise<boolean>;
    try {
      await act(async () => {
        pending = hook.current.saveNow();
      });
      expect(upsert).toHaveBeenCalledTimes(1);
      await hook.render({
        flow: flow("B", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"),
        auth: { userId: "B", supabase: sb },
      });
      await act(async () => {
        gate.resolve({ error: null });
        await pending;
      });
      expect(await pending).toBe(false);
      expect(storage.clear).not.toHaveBeenCalled();
      expect(storage.mirror).not.toHaveBeenCalled();
      expect(hook.current.lastSaved).toBe("");
    } finally {
      await hook.unmount();
    }
  });
  it("does not save a project that was only opened, and saves once it is edited", async () => {
    vi.useFakeTimers();
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const sb = client(vi.fn().mockResolvedValue({ data: { user: { id: "A" } } }), upsert);
    const auth = { userId: "A", supabase: sb };
    const wait = () => act(async () => void (await vi.advanceTimersByTimeAsync(2000)));
    const names = () => upsert.mock.calls.map(([row]) => row.profile.name);
    const blank: Flow = {
      ...flow("", ""),
      snapshot: { ...flow().snapshot, url: "", profile: null },
    };
    const hook = await mountHook<{ flow: Flow; auth: Auth }, unknown>(useRenderedAutosave, {
      flow: blank,
      auth,
    });
    try {
      // The load arrives: same content as the saved row, new load revision.
      await hook.render({ flow: { ...flow("Loaded"), loadRevision: 1 }, auth });
      await wait();
      // A re-created but equal snapshot is still not an edit.
      await hook.render({ flow: { ...flow("Loaded"), loadRevision: 1 }, auth });
      await wait();
      expect(upsert).not.toHaveBeenCalled();

      await hook.render({ flow: { ...flow("Edited"), loadRevision: 1 }, auth });
      await wait();
      expect(names()).toEqual(["Edited"]);

      // Editing back to the loaded text changes the saved row, so it saves.
      await hook.render({ flow: { ...flow("Loaded"), loadRevision: 1 }, auth });
      await wait();
      expect(names()).toEqual(["Edited", "Loaded"]);
    } finally {
      await hook.unmount();
      vi.useRealTimers();
    }
  });
  it("flush writes an edit still waiting in the debounce, once, and nothing otherwise", async () => {
    vi.useFakeTimers();
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const sb = client(vi.fn().mockResolvedValue({ data: { user: { id: "A" } } }), upsert);
    const auth = { userId: "A", supabase: sb };
    const names = () => upsert.mock.calls.map(([row]) => row.profile.name);
    const flush = () => hook.current.flush();
    const hook = await mountHook(useRenderedAutosave, { flow: unopened, auth });
    try {
      await hook.render({ flow: { ...flow("Loaded"), loadRevision: 1 }, auth });
      // Opened, not edited: leaving writes nothing.
      let saved = false;
      await act(async () => void (saved = await flush()));
      expect(saved).toBe(true);
      expect(upsert).not.toHaveBeenCalled();

      // Edited 0 ms ago: leaving writes it now, and the debounce does not repeat it.
      await hook.render({ flow: { ...flow("Edited"), loadRevision: 1 }, auth });
      await act(async () => void (saved = await flush()));
      expect(saved).toBe(true);
      expect(names()).toEqual(["Edited"]);
      await act(async () => void (await vi.advanceTimersByTimeAsync(3000)));
      expect(names()).toEqual(["Edited"]);
    } finally {
      await hook.unmount();
      vi.useRealTimers();
    }
  });
  it("flush reports a failed save so the caller can stay on the project", async () => {
    vi.useFakeTimers();
    const upsert = vi.fn().mockResolvedValue({ error: { code: "500", message: "down" } });
    const sb = client(vi.fn().mockResolvedValue({ data: { user: { id: "A" } } }), upsert);
    const auth = { userId: "A", supabase: sb };
    const hook = await mountHook(useRenderedAutosave, { flow: unopened, auth });
    try {
      await hook.render({ flow: { ...flow("Loaded"), loadRevision: 1 }, auth });
      await hook.render({ flow: { ...flow("Edited"), loadRevision: 1 }, auth });
      let saved = true;
      await act(async () => void (saved = await hook.current.flush()));
      expect(saved).toBe(false);
      expect(hook.current.saveError).not.toBe("");
      // The edit is still unsaved: a second attempt to leave is refused too,
      // and it retries the save instead of waving the founder through.
      await act(async () => void (saved = await hook.current.flush()));
      expect(saved).toBe(false);
      expect(upsert).toHaveBeenCalledTimes(2);
      // Once storage is back, leaving saves the edit and is allowed.
      upsert.mockResolvedValue({ error: null });
      await act(async () => void (saved = await hook.current.flush()));
      expect(saved).toBe(true);
      expect(upsert).toHaveBeenCalledTimes(3);
      await act(async () => void (saved = await hook.current.flush()));
      expect(upsert).toHaveBeenCalledTimes(3);
    } finally {
      await hook.unmount();
      vi.useRealTimers();
    }
  });
  it("gives up a save that stalls, aborts the request and keeps the edit unsaved", async () => {
    vi.useFakeTimers();
    const stalled = new Promise<{ error: null }>(() => {});
    const upsert = vi.fn().mockReturnValueOnce(stalled).mockResolvedValue({ error: null });
    const sb = client(vi.fn().mockResolvedValue({ data: { user: { id: "A" } } }), upsert);
    const auth = { userId: "A", supabase: sb };
    const hook = await mountHook(useRenderedAutosave, { flow: unopened, auth });
    try {
      await hook.render({ flow: { ...flow("Loaded"), loadRevision: 1 }, auth });
      await hook.render({ flow: { ...flow("Edited"), loadRevision: 1 }, auth });
      let saved: boolean | null = null;
      let leave!: Promise<void>;
      await act(async () => {
        leave = hook.current.flush().then((ok) => void (saved = ok));
        await vi.advanceTimersByTimeAsync(SAVE_STEP_TIMEOUT_MS - 1);
      });
      // Still waiting: the page can say why the click has not taken effect.
      expect(saved).toBe(null);
      expect(hook.current.saving).toBe(true);
      expect(hook.current.leaving).toBe(true);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
        await leave;
      });
      expect(saved).toBe(false);
      expect(hook.current.saving).toBe(false);
      expect(hook.current.leaving).toBe(false);
      expect(hook.current.saveError).toBe(SAVE_TIMEOUT_MESSAGE);
      expect(signals[0].aborted).toBe(true);
      // The edit is still owed: the next attempt to leave saves it.
      await act(async () => void (saved = await hook.current.flush()));
      expect(saved).toBe(true);
      expect(upsert).toHaveBeenCalledTimes(2);
      expect(hook.current.saveError).toBe("");
    } finally {
      await hook.unmount();
      vi.useRealTimers();
    }
  });
  it("gives up when the session check stalls, before anything is written", async () => {
    vi.useFakeTimers();
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const sb = client(vi.fn().mockReturnValue(new Promise(() => {})), upsert);
    const auth = { userId: "A", supabase: sb };
    const hook = await mountHook(useRenderedAutosave, { flow: unopened, auth });
    try {
      await hook.render({ flow: { ...flow("Loaded"), loadRevision: 1 }, auth });
      await hook.render({ flow: { ...flow("Edited"), loadRevision: 1 }, auth });
      let saved = true;
      await act(async () => {
        const leave = hook.current.flush().then((ok) => void (saved = ok));
        await vi.advanceTimersByTimeAsync(SAVE_STEP_TIMEOUT_MS);
        await leave;
      });
      expect(saved).toBe(false);
      expect(upsert).not.toHaveBeenCalled();
      expect(hook.current.saveError).toBe(SAVE_TIMEOUT_MESSAGE);
    } finally {
      await hook.unmount();
      vi.useRealTimers();
    }
  });
  it("a stalled mirror does not hold or fail a project that was saved", async () => {
    vi.useFakeTimers();
    storage.mirror.mockReturnValue(new Promise(() => {}));
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const sb = client(vi.fn().mockResolvedValue({ data: { user: { id: "A" } } }), upsert);
    const auth = { userId: "A", supabase: sb };
    const hook = await mountHook(useRenderedAutosave, { flow: unopened, auth });
    try {
      await hook.render({ flow: { ...flow("Loaded"), loadRevision: 1 }, auth });
      await hook.render({ flow: { ...flow("Edited"), loadRevision: 1 }, auth });
      let saved = false;
      await act(async () => {
        const leave = hook.current.flush().then((ok) => void (saved = ok));
        await vi.advanceTimersByTimeAsync(SAVE_STEP_TIMEOUT_MS);
        await leave;
      });
      expect(saved).toBe(true);
      expect(hook.current.saveError).toBe("");
      expect(hook.current.saving).toBe(false);
      // The abandoned mirror is told to stop, so it cannot write over the
      // rows of a later save's mirror.
      const stillCurrent = storage.mirror.mock.calls[0][4] as () => boolean;
      expect(stillCurrent()).toBe(false);
    } finally {
      await hook.unmount();
      vi.useRealTimers();
    }
  });
  it("hiding the page saves a waiting edit and never rewrites an unchanged project", async () => {
    vi.useFakeTimers();
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const sb = client(vi.fn().mockResolvedValue({ data: { user: { id: "A" } } }), upsert);
    const auth = { userId: "A", supabase: sb };
    const hide = () =>
      act(async () => {
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          get: () => "hidden",
        });
        document.dispatchEvent(new Event("visibilitychange"));
        await vi.advanceTimersByTimeAsync(0);
      });
    const hook = await mountHook(useRenderedAutosave, { flow: unopened, auth });
    try {
      await hook.render({ flow: { ...flow("Loaded"), loadRevision: 1 }, auth });
      await hide();
      expect(upsert).not.toHaveBeenCalled();
      await hook.render({ flow: { ...flow("Edited"), loadRevision: 1 }, auth });
      await hide();
      expect(upsert.mock.calls.map(([row]) => row.profile.name)).toEqual(["Edited"]);
    } finally {
      Reflect.deleteProperty(document, "visibilityState");
      await hook.unmount();
      vi.useRealTimers();
    }
  });
  it("saves a project that was never loaded, and Save now writes an opened one", async () => {
    vi.useFakeTimers();
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const sb = client(vi.fn().mockResolvedValue({ data: { user: { id: "A" } } }), upsert);
    const auth = { userId: "A", supabase: sb };
    const hook = await mountHook(useRenderedAutosave, { flow: flow("Fresh"), auth });
    try {
      await act(async () => void (await vi.advanceTimersByTimeAsync(2000)));
      expect(upsert).toHaveBeenCalledTimes(1);
      await hook.render({
        flow: {
          ...flow("Opened", "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"),
          loadRevision: 1,
        },
        auth,
      });
      await act(async () => void (await hook.current.saveNow()));
      expect(upsert.mock.calls.map(([row]) => row.profile.name)).toEqual([
        "Fresh",
        "Opened",
      ]);
    } finally {
      await hook.unmount();
      vi.useRealTimers();
    }
  });
  it.each(["demo", "not-a-uuid", "1"])(
    "an id no saved project can have (%s) is replaced by a new uuid before any write",
    async (bad) => {
      const upsert = vi.fn().mockResolvedValue({ error: null });
      const sb = client(vi.fn().mockResolvedValue({ data: { user: { id: "A" } } }), upsert);
      const shown = flow("Carried over", bad);
      const hook = await mountHook(useRenderedAutosave, {
        flow: shown,
        auth: { userId: "A", supabase: sb },
      });
      try {
        await act(async () => void (await hook.current.saveNow()));
        expect(upsert).toHaveBeenCalledTimes(1);
        const id = upsert.mock.calls[0][0].id as string;
        expect(id).not.toBe(bad);
        expect(id).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
        );
        expect(shown.setProjectId).toHaveBeenCalledWith(id);
        // The mirror tables are written under the same id, never the bad one.
        expect(JSON.stringify(storage.mirror.mock.calls)).not.toContain(`"${bad}"`);
      } finally {
        await hook.unmount();
      }
    }
  );

  it("never writes a browser draft while authentication is unresolved", async () => {
    const hook = await mountHook(useRenderedAutosave, {
      flow: flow(),
      auth: { userId: null, supabase: null, loading: true },
    });
    try {
      expect(await hook.current.saveNow()).toBe(false);
      expect(storage.save).not.toHaveBeenCalled();
    } finally {
      await hook.unmount();
    }
  });
});
