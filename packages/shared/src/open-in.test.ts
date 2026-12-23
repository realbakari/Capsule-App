import { describe, expect, it } from "vitest";
import { favoriteOpenInApp, mergeOpenInApps, onePerApp, orderOpenInApps } from "./open-in.js";

describe("Open in list", () => {
  const system = [{ id: "/A.app", name: "A" }, { id: "/B.app", name: "B" }];

  it("drops removed system apps and does not repeat an added one the system reports", () => {
    const apps = mergeOpenInApps(system, [{ id: "/B.app", name: "B" }, { id: "/C.app", name: "C" }], ["/A.app"]);
    expect(apps.map((app) => [app.id, app.added])).toEqual([["/B.app", false], ["/C.app", true]]);
  });

  it("puts the favourite first and ignores a favourite that is gone", () => {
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
  it("keeps the first of several builds, and every app it cannot identify", () => {
    const builds = [app("/Users/me/a/Editor.app", "com.example.editor"), app("/Users/me/b/Editor.app", "com.example.editor")];
    const unknown = [app("/opt/One.app"), app("/opt/Two.app")];
    expect(onePerApp([...builds, ...unknown])).toEqual([builds[0], ...unknown]);
  });
});
