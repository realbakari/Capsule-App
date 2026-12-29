import { describe, expect, it } from "vitest";

import { cloneFolderName, cloneTargetName, normalizeCloneUrl } from "./clone-url";

describe("normalizeCloneUrl", () => {
  it("expands the way people name a GitHub repository", () => {
    expect(normalizeCloneUrl("example/weather-app")).toBe("https://github.com/example/weather-app.git");
    expect(normalizeCloneUrl("github.com/owner/repo")).toBe("https://github.com/owner/repo.git");
    expect(normalizeCloneUrl("owner/repo.git")).toBe("https://github.com/owner/repo.git");
  });

  it("leaves a real URL alone", () => {
    expect(normalizeCloneUrl("https://gitlab.com/group/project.git")).toBe(
      "https://gitlab.com/group/project.git",
    );
    expect(normalizeCloneUrl("git@github.com:owner/repo.git")).toBe("git@github.com:owner/repo.git");
  });

  it("refuses what is not a repository", () => {
    expect(normalizeCloneUrl("")).toBeUndefined();
    expect(normalizeCloneUrl("just some words")).toBeUndefined();
    expect(normalizeCloneUrl("owner")).toBeUndefined();
  });
});

describe("cloneTargetName", () => {
  it("names the folder the way the clone does, a typed name winning", () => {
    expect(cloneTargetName("https://github.com/owner/hello.world.git")).toBe("hello.world");
    expect(cloneTargetName("https://github.com/owner/repo.git", " my app! ")).toBe("my-app");
    expect(cloneTargetName("https://github.com/owner/repo.git", "!!")).toBeUndefined();
  });
});

describe("cloneFolderName", () => {
  it("names the folder a clone would create", () => {
    expect(cloneFolderName("https://github.com/owner/repo.git")).toBe("repo");
    expect(cloneFolderName("git@github.com:owner/repo.git")).toBe("repo");
    expect(cloneFolderName("https://example.com/group/project/")).toBe("project");
    expect(cloneFolderName("https://github.com/owner/repo.git/")).toBe("repo");
    expect(cloneFolderName("https://example.com/group/project/.git")).toBe("project");
    expect(cloneFolderName("git@example.com:project/.git/")).toBe("project");
  });
});
