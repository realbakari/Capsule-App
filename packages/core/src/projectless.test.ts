import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  allocateThreadFolder,
  defaultProjectlessFolder,
  isInboxProject,
  newProjectFolder,
  slugForTask,
} from "./projectless.js";

describe("projectless task folder", () => {
  it("defaults to Documents/Capsule under the home directory", () => {
    expect(defaultProjectlessFolder("/Users/ada")).toBe("/Users/ada/Documents/Capsule");
  });

  it("treats Inbox as the projectless container", () => {
    expect(isInboxProject({ name: "Inbox" })).toBe(true);
    expect(isInboxProject({ name: "API Workspace" })).toBe(false);
  });

  it("names a new project's folder what the person called it, and never one already there", () => {
    const root = mkdtempSync(path.join(tmpdir(), "capsule-projectless-"));
    expect(newProjectFolder(root, "  Recipe book ")).toBe(path.join(root, "Recipe book"));
    expect(newProjectFolder(root, "Recipe book")).toBe(path.join(root, "Recipe book-2"));
    expect(newProjectFolder(root, "レシピ")).toBe(path.join(root, "レシピ"));
    expect(path.dirname(newProjectFolder(root, "../../etc/passwd"))).toBe(root);
    for (const name of ["", "  ", "..", "/"]) expect(() => newProjectFolder(root, name)).toThrow("Give the project a name first.");
  });

  it("creates a dated thread folder and avoids collisions", () => {
    const root = mkdtempSync(path.join(tmpdir(), "capsule-projectless-"));
    const now = new Date("2026-08-26T12:00:00");
    const first = allocateThreadFolder(root, "Review this repo", now);
    expect(first).toBe(path.join(root, "2026-08-26", "review-this-repo"));
    expect(existsSync(first)).toBe(true);
    const second = allocateThreadFolder(root, "Review this repo", now);
    expect(second).toBe(path.join(root, "2026-08-26", "review-this-repo-2"));
    expect(slugForTask("Don't lose the user\u2019s drafts")).toBe("dont-lose-the-users-drafts");
    expect(slugForTask("What should we work on?")).toBe("what-should-we-work-on");
  });
});
