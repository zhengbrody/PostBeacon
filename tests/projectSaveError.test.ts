import { describe, expect, it } from "vitest";
import { projectSaveErrorMessage, saveStatusLabel } from "@/lib/projectSaveError";

describe("project save error messages", () => {
  it("names the missing PostgREST column without echoing other detail", () => {
    const message = projectSaveErrorMessage({
      code: "PGRST204",
      message:
        "Could not find the 'meta' column of 'projects' in the schema cache\nBearer secret",
    });
    expect(message).toContain("“meta”");
    expect(message).toContain("latest Supabase migration");
    expect(message).not.toContain("Bearer secret");
  });

  it("keeps unknown database failures generic", () => {
    expect(
      projectSaveErrorMessage({ code: "42501", message: "private database detail" })
    ).toBe("Project save failed (42501). Try Save now again.");
  });
});

describe("saveStatusLabel", () => {
  it("says why a click to leave has not taken effect yet", () => {
    const base = { saving: true, leaving: false, lastSaved: "09:00" };
    expect(saveStatusLabel(base)).toBe("Saving…");
    expect(saveStatusLabel({ ...base, leaving: true })).toBe("Saving before you leave…");
  });
  it("shows the last save, or nothing, when no save is running", () => {
    expect(saveStatusLabel({ saving: false, leaving: true, lastSaved: "09:00" })).toBe(
      "Saved ✓ 09:00"
    );
    expect(saveStatusLabel({ saving: false, leaving: false, lastSaved: "" })).toBe("");
  });
});
