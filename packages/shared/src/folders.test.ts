import { describe, expect, it } from "vitest";
import {
  addFolderToProject,
  conversationFolderRoots,
  folderBasename,
  makePrimaryFolder,
  projectFolderList,
  removeFolderFromProject,
} from "./folders.js";

describe("project folders", () => {
  it("lists the primary folder first and drops duplicate extras", () => {
    expect(
      projectFolderList({
        workingDirectory: "/Users/me/app/",
        extraFolders: ["/Users/me/docs", "/Users/me/app", "/Users/me/docs/"],
      }),
    ).toEqual(["/Users/me/app", "/Users/me/docs"]);
  });

  it("treats an attached folder as the primary when none exists yet", () => {
    expect(addFolderToProject({}, "/Users/me/site")).toEqual({
      workingDirectory: "/Users/me/site",
      extraFolders: [],
    });
  });

  it("keeps git/cwd on the primary when adding another folder", () => {
    expect(
      addFolderToProject({ workingDirectory: "/Users/me/app" }, "/Users/me/docs"),
    ).toEqual({
      workingDirectory: "/Users/me/app",
      extraFolders: ["/Users/me/docs"],
    });
  });

  it("promotes the next extra folder when the primary is removed", () => {
    expect(
      removeFolderFromProject(
        { workingDirectory: "/Users/me/app", extraFolders: ["/Users/me/docs"] },
        "/Users/me/app/",
      ),
    ).toEqual({
      workingDirectory: "/Users/me/docs",
      extraFolders: [],
    });
  });

  it("makes an extra folder the primary and demotes the previous one", () => {
    expect(
      makePrimaryFolder(
        { workingDirectory: "/Users/me/app", extraFolders: ["/Users/me/docs"] },
        "/Users/me/docs",
      ),
    ).toEqual({
      workingDirectory: "/Users/me/docs",
      extraFolders: ["/Users/me/app"],
    });
  });

  it("names a folder", () => {
    expect(folderBasename("/Users/me/Open Source/Capsule")).toBe("Capsule");
    expect(folderBasename("/Users/me/Downloads/site/")).toBe("site");
    expect(folderBasename(undefined)).toBeUndefined();
  });
});

describe("conversationFolderRoots", () => {
  it("puts a worktree in place of the primary folder and keeps the extras", () => {
    const project = { workingDirectory: "/code/app", extraFolders: ["/code/docs"] };
    expect(conversationFolderRoots(project)).toEqual(["/code/app", "/code/docs"]);
    expect(conversationFolderRoots(project, "/code/app")).toEqual(["/code/app", "/code/docs"]);
    expect(conversationFolderRoots(project, "/trees/app-fix")).toEqual(["/trees/app-fix", "/code/docs"]);
  });
});

it("replaces the main folder for a worktree however its path was stored", () => {
  expect(conversationFolderRoots({ workingDirectory: "C:\\code\\app", extraFolders: ["C:\\docs"] }, "C:\\trees\\fix")).toEqual(["C:\\trees\\fix", "C:/docs"]);
  expect(conversationFolderRoots({ workingDirectory: "/code/app/" }, "/trees/fix")).toEqual(["/trees/fix"]);
  expect(conversationFolderRoots({ workingDirectory: "/code/app/" }, "/code/app")).toEqual(["/code/app"]);
});
