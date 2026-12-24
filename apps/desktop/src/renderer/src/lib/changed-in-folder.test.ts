import { expect, it } from "vitest";
import { filesInFolder, relativeFolder } from "./changed-in-folder";

it("names changed files from the folder and leaves out what is gone or elsewhere", () => {
  const files = [{ path: "app/a.ts", code: "M" }, { path: "app/old.ts", code: "D" }, { path: "lib/b.ts", code: "??" }, { path: "app/new/", code: "??" }];
  expect(filesInFolder({ files, prefix: "app/" })).toEqual(["a.ts"]);
  expect(filesInFolder({ files })).toEqual(["app/a.ts", "lib/b.ts"]);
  expect(filesInFolder(undefined)).toEqual([]);
});
it("mentions only folders inside the project", () => {
  expect(relativeFolder("/work/site/src/ui", "/work/site/")).toBe("src/ui/");
  expect(relativeFolder("C:\\work\\site\\src", "C:\\work\\site")).toBe("src/");
  expect(relativeFolder("/work/site-old/src", "/work/site")).toBeUndefined();
  expect(relativeFolder("/work/site", "/work/site")).toBeUndefined();
});
