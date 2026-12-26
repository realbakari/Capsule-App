import { describe, expect, it } from "vitest";
import { favoriteOpenInApp, mergeOpenInApps, onePerApp, orderOpenInApps } from "./open-in.js";

describe("Open in list", () => {
  const system = [{ id: "/A.app", name: "A" }, { id: "/B.app", name: "B" }];

  it("drops removed system apps and does not repeat an added one the system reports", () => {
    const apps = mergeOpenInApps(system, [{ id: "/B.app", name: "B" }, { id: "/C.app", name: "C" }], ["/A.app"]);
    expect(apps.map((app) => [app.id, app.added])).toEqual([["/B.app", false], ["/C.app", true]]);
  });

  it("puts the favorite first and ignores a favorite that is gone", () => {
    const apps = mergeOpenInApps(system, [], []);
    expect(orderOpenInApps({ apps, favorite: "/B.app" }).map((app) => app.id)).toEqual(["/B.app", "/A.app"]);
    expect(favoriteOpenInApp({ apps, favorite: "/Gone.app" })).toBeUndefined();
  });
});

describe("onePerApp", () => {
  const app = (id: string, bundle?: string) => ({ id, name: "Editor", ...(bundle ? { bundle } : {}) });
  it("lets the installed copy stand for its builds, wherever it is listed", () => {
    const build = app("/Users/me/code/build/Editor.app", "com.example.editor");
    const installed = app("/Applications/Editor.app", "com.example.editor");
    expect(onePerApp([build, installed])).toEqual([installed]);
    expect(onePerApp([build, installed], [build.id])).toEqual([build, installed]);
  });
  it("leaves out an app that was only built, unless it was chosen", () => {
    const build = app("/Users/me/app/DerivedData/Build/Products/Debug/Editor.app", "com.example.editor");
    const hidden = app("/Users/me/app/.worktrees/one/Viewer.app", "com.example.viewer");
    expect(onePerApp([build, hidden])).toEqual([]);
    expect(onePerApp([build, hidden], [build.id])).toEqual([build]);
  });
  it("keeps the first of several builds, and every app it cannot identify", () => {
    const builds = [app("/Users/me/a/Editor.app", "com.example.editor"), app("/Users/me/b/Editor.app", "com.example.editor")];
    const unknown = [app("/opt/One.app"), app("/opt/Two.app")];
    expect(onePerApp([...builds, ...unknown])).toEqual([builds[0], ...unknown]);
  });
});

it("keeps a real copy when a build of the same app is listed first", () => {
  const build = { id: "/Users/me/x/DerivedData/Build/Products/Debug/Editor.app", bundle: "com.example.editor" };
  const copy = { id: "/Users/me/Downloads/Editor.app", bundle: "com.example.editor" };
  expect(onePerApp([build, copy])).toEqual([copy]);
  expect(onePerApp([build, copy], [build.id])).toEqual([build, copy]);
  const exported = { id: "/Users/me/x/build/Release/1.0/export/Editor.app", bundle: "com.example.editor" };
  const archived = { id: "/Users/me/Library/Developer/Xcode/Archives/2026-01-02/Editor.xcarchive/Products/Applications/Editor.app", bundle: "com.example.editor" };
  expect(onePerApp([build, exported, archived])).toEqual([]);
});
