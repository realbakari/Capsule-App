import { describe, expect, it } from "vitest";
import { parseUnifiedDiff } from "@capsule/shared";
import { hunkPlace, hunkSection } from "./hunk-place";

const hunks = (body: string) => parseUnifiedDiff(`diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n${body}`)[0]!.hunks;

describe("where a hunk is", () => {
  it("names the new file's lines", () => {
    expect(hunkPlace(hunks("@@ -20,3 +22,4 @@ function read() {\n twenty\n-gone\n+here\n+too\n last\n")[0]!)).toBe("Lines 22–25");
  });

  it("names the old file's lines when all of them were removed", () => {
    expect(hunkPlace(hunks("@@ -4,2 +3,0 @@\n-one\n-two\n")[0]!)).toBe("Lines 4–5");
  });

  it("does not count a range of one", () => {
    expect(hunkPlace(hunks("@@ -0,0 +1 @@\n+only\n")[0]!)).toBe("Line 1");
  });

  it("keeps the function Git found, and nothing when it found none", () => {
    expect(hunkSection(hunks("@@ -20,2 +20,2 @@ function read() {\n-a\n+b\n c\n")[0]!)).toBe("function read() {");
    expect(hunkSection(hunks("@@ -1 +1 @@\n-a\n+b\n")[0]!)).toBe("");
  });

  it("says nothing of a hunk with no lines", () => {
    expect(hunkPlace({ header: "@@", oldStart: 0, newStart: 0, lines: [] })).toBe("");
  });
});
