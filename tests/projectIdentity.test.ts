import { describe, expect, it } from "vitest";
import { projectIdentity, retentionDaysLeft, retentionNotice } from "@/lib/projectIdentity";

describe("projectIdentity", () => {
  it("distinguishes duplicate names with domain and updated date", () => {
    const first = projectIdentity(
      "MindMarket",
      "https://mindmarket.app/path",
      "2026-07-14T12:00:00Z"
    );
    const second = projectIdentity(
      "MindMarket",
      "https://preview.mindmarket.app",
      "2026-07-15T12:00:00Z"
    );

    expect(first.detail).toContain("mindmarket.app");
    expect(first.detail).toContain("Jul 14");
    expect(second.detail).toContain("preview.mindmarket.app");
    expect(second.label).not.toBe(first.label);
  });

  it("has bounded fallbacks for malformed historical rows", () => {
    expect(projectIdentity("", "not a url", "not a date")).toEqual({
      name: "Untitled project",
      detail: "saved project · date unknown",
      label: "Untitled project — saved project · date unknown",
    });
  });
});

describe("retention notice", () => {
  const now = new Date("2026-12-19T12:00:00.000Z");
  const daysAgo = (days: number) =>
    new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();

  it("says nothing when the operator sweeps nothing", () => {
    expect(retentionNotice(null)).toBeNull();
    expect(retentionNotice(undefined)).toBeNull();
    expect(retentionNotice(0)).toBeNull();
    expect(retentionDaysLeft(daysAgo(400), null, now)).toBeNull();
  });

  it("states the period and that opening is not an edit", () => {
    const notice = retentionNotice(30);
    expect(notice).toContain("deleted 30 days after its last edit");
    expect(notice).toContain("Opening it does not count as an edit");
  });

  it("warns only in the last week, and never with a negative number", () => {
    expect(retentionDaysLeft(daysAgo(1), 30, now)).toBeNull();
    expect(retentionDaysLeft(daysAgo(22), 30, now)).toBeNull();
    expect(retentionDaysLeft(daysAgo(23), 30, now)).toBe(7);
    expect(retentionDaysLeft(daysAgo(29.5), 30, now)).toBe(0);
    expect(retentionDaysLeft(daysAgo(45), 30, now)).toBe(0);
    expect(retentionDaysLeft("not a date", 30, now)).toBeNull();
  });
});
