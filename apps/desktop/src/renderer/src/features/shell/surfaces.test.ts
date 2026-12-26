import { describe, expect, it } from "vitest";
import { SURFACES, applies, looksLikeMobileApp, offered, type SurfaceState } from "./surfaces.js";

const reasons = (state: { projectId?: string; git?: { isRepo?: boolean }; groupId?: string; team?: boolean; started?: boolean }) =>
  Object.fromEntries(SURFACES.map((s) => [s.tool, s.blockedBy(state)]));

describe("inspector surfaces", () => {
  it("blocks what needs a project, naming why", () => {
    const blocked = reasons({});
    expect(blocked.files).toBe("Open a project first.");
  });

  const list = (state: SurfaceState) => SURFACES.filter((s) => applies(s, state)).map((s) => s.tool);
  const mac = { desktop: true, platform: "darwin" };

  it("lists the panel surfaces in order", () => {
    expect(list({ ...mac, folderNames: ["App.xcodeproj"] })).toEqual(["review", "browser", "simulator", "files", "agents"]);
    // The terminal is the real dock, toggled from the titlebar, not a panel surface.
    expect(SURFACES.some((s) => (s.tool as string) === "terminal")).toBe(false);
  });

  it("offers the side chat once the conversation has begun", () => {
    expect(list({ ...mac, started: true })).toEqual(["review", "browser", "files", "side", "agents"]);
    expect(list(mac)).not.toContain("side");
    expect(reasons({}).side).toBe("Send a message first.");
  });

  it("blocks review outside a Git repository", () => {
    expect(reasons({ projectId: "p1", git: { isRepo: false } }).review).toBe(
      "Available for Git repositories.",
    );
  });

  it("does not block review while the repository status is still loading", () => {
    expect(reasons({ projectId: "p1" }).review).toBeUndefined();
  });

  it("opens everything once there is a project, a repository, a comparison and a team", () => {
    const blocked = reasons({ projectId: "p1", git: { isRepo: true }, groupId: "g1", team: true, started: true });
    expect(Object.values(blocked).every((reason) => reason === undefined)).toBe(true);
  });

  it("keeps the surfaces that need neither always available", () => {
    const blocked = reasons({});
    // A browser does not depend on a folder being open.
    expect(blocked.browser).toBeUndefined();
  });

  it("keeps the simulator on the desktop, on a Mac", () => {
    const state = { projectId: "p1", git: { isRepo: true } };
    const simulator = SURFACES.find((s) => s.tool === "simulator")!;
    expect(simulator.blockedBy({ ...state, desktop: false })).toBe("Available in the desktop app.");
    expect(simulator.blockedBy({ ...state, desktop: true, platform: "win32" })).toBe("Available on macOS with Xcode.");
    expect(simulator.blockedBy({ ...state, desktop: true, platform: "darwin" })).toBeUndefined();
    // No project is needed: the simulator belongs to the Mac, not a folder.
    expect(simulator.blockedBy({ desktop: true, platform: "darwin" })).toBeUndefined();
  });

  it("lists the simulator only for a project it can run or an attached simulator, and names it in the title menu", () => {
    const web = { ...mac, git: { isRepo: true }, folderNames: ["package.json", "src", "README.md"] };
    expect(list(web)).toEqual(["review", "browser", "files", "agents"]);
    expect(list({ ...web, simulatorAttached: true })).toContain("simulator");
    // The title menu offers it on any Mac, so it is never out of reach.
    expect(SURFACES.filter((s) => offered(s, web)).map((s) => s.tool)).toEqual(["review", "browser", "simulator", "files", "side", "agents"]);
    expect(SURFACES.filter((s) => offered(s, { ...web, desktop: false })).map((s) => s.tool)).not.toContain("simulator");
    for (const marker of ["Weather.xcodeproj", "Weather.xcworkspace", "Package.swift", "ios", "eas.json", "Podfile", "project.yml"]) {
      expect(looksLikeMobileApp([...web.folderNames, marker]), marker).toBe(true);
    }
    expect(looksLikeMobileApp(["iosevka.css", "app.config.ts", "Package.swift.bak"])).toBe(false);
  });

  it("leaves Review off the list in a folder known not to be a repository", () => {
    expect(list({ git: { isRepo: false } })).not.toContain("review");
    // Still loading: Review stays where it will be.
    expect(list({})).toContain("review");
  });

  it("offers in the launcher only the surfaces that apply to this folder and thread", () => {
    expect(list({ ...mac, git: { isRepo: true }, folderNames: ["package.json"] })).toEqual(["review", "browser", "files", "agents"]);
    expect(list({ ...mac, git: { isRepo: false }, folderNames: ["App.xcodeproj"], groupId: "g1" })).toEqual(["browser", "simulator", "files", "agents", "compare"]);
    expect(list({ desktop: false, folderNames: ["App.xcodeproj"] })).not.toContain("simulator");
  });

  it("gives every surface a label and a description", () => {
    for (const surface of SURFACES) {
      expect(surface.label.length, surface.tool).toBeGreaterThan(0);
      expect(surface.detail.endsWith("."), surface.tool).toBe(true);
    }
  });

  it("names each surface once", () => {
    expect(new Set(SURFACES.map((s) => s.tool)).size).toBe(SURFACES.length);
  });
});
