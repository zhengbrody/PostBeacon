import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimeoutError, withTimeout } from "@/lib/async";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("withTimeout", () => {
  it("settles with the work when it finishes in time, and never fires the timeout", async () => {
    const onTimeout = vi.fn();
    await expect(withTimeout(Promise.resolve("done"), 1000, onTimeout)).resolves.toBe(
      "done"
    );
    await expect(withTimeout(Promise.reject(new Error("no")), 1000)).rejects.toThrow("no");
    await vi.advanceTimersByTimeAsync(5000);
    expect(onTimeout).not.toHaveBeenCalled();
  });
  it("rejects with TimeoutError and runs the abort hook when the work stalls", async () => {
    const onTimeout = vi.fn();
    const result = withTimeout(new Promise(() => {}), 1000, onTimeout);
    const caught = result.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(999);
    expect(onTimeout).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await caught).toBeInstanceOf(TimeoutError);
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });
  it("still rejects when the abort hook itself throws", async () => {
    const result = withTimeout(new Promise(() => {}), 10, () => {
      throw new Error("abort failed");
    });
    const caught = result.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(10).catch(() => {});
    expect(await caught).toBeInstanceOf(TimeoutError);
  });
});
