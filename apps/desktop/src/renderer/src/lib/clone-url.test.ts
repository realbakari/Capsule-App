import { describe, expect, it } from "vitest";

import { cloneAddress, cloneFolderName, cloneTargetName, normalizeCloneUrl } from "./clone-url";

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

  it.each([
    ["git clone https://github.com/owner/repo.git", "https://github.com/owner/repo.git"],
    ["  git  clone\thttps://gitlab.com/group/project  ", "https://gitlab.com/group/project"],
    ["git clone git@github.com:owner/repo.git", "git@github.com:owner/repo.git"],
    ["git clone 'https://github.com/owner/repo.git'", "https://github.com/owner/repo.git"],
    ["gh repo clone owner/repo", "https://github.com/owner/repo.git"],
    ["gh repo clone https://github.com/owner/repo", "https://github.com/owner/repo"],
  ])("reads the address out of a pasted command: %s", (command, address) => {
    expect(normalizeCloneUrl(command)).toBe(address);
  });

  it.each([
    "git clone",
    "git clone --depth 1 https://github.com/owner/repo.git",
    "git clone --upload-pack=x",
    "git clone https://github.com/owner/repo.git target",
    "gh repo clone owner/repo -- --depth=1",
    "gh repo clone owner/repo target",
    "git clone https://github.com/owner/repo.git && make",
    "git clone https://github.com/owner/repo.git;make",
    "git clone https://github.com/owner/repo.git\nmake",
    "git clone https://github.com/owner/$(whoami).git",
    "git clone 'https://github.com/owner/repo.git",
    // Git reads this one as a folder on this computer.
    "git clone owner/repo",
    "git pull https://github.com/owner/repo.git",
    "sudo git clone https://github.com/owner/repo.git",
  ])("refuses a command that says more than one address: %s", (command) => {
    expect(normalizeCloneUrl(command)).toBeUndefined();
  });
});

describe("cloneAddress", () => {
  it("is what was typed, without the command around it", () => {
    expect(cloneAddress(" owner/repo ")).toBe("owner/repo");
    expect(cloneAddress("gh repo clone owner/repo")).toBe("owner/repo");
    expect(cloneAddress("git clone https://github.com/owner/repo.git")).toBe("https://github.com/owner/repo.git");
    expect(cloneAddress("some words")).toBeUndefined();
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
