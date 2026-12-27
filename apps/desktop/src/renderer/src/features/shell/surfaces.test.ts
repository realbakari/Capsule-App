import { describe, expect, it } from "vitest";
import { SURFACES, applies, looksLikeMobileApp, offered, surfaceFact, type SurfaceFacts, type SurfaceState } from "./surfaces.js";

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

  it("finds every key in its own name, where the launcher underlines it", () => {
    for (const surface of SURFACES) expect(surface.label.toLowerCase(), surface.tool).toContain(surface.key);
  });

  const fact = (tool: string, facts: SurfaceFacts = {}) => surfaceFact(SURFACES.find((s) => s.tool === tool)!, facts);

  it("says what is in each panel now", () => {
    const dirty = { isRepo: true, available: true, branch: "main", branches: [], dirty: true, changed: 3, summary: "", files: [] };
    expect(fact("review", { git: dirty })).toBe("3 files changed");
    expect(fact("review", { git: { ...dirty, dirty: false, changed: 0 } })).toBe("No changes");
    expect(fact("review", { git: { ...dirty, dirty: false, changed: 0, upstream: "origin/main", ahead: 2, behind: 0 } })).toBe("No changes, 2 to push");
    expect(fact("review", { git: dirty, gitError: "Not readable" })).toBe("Git status could not be read");
    expect(fact("browser", { browserUrl: "http://localhost:5173/cart?step=2" })).toBe("localhost:5173/cart");
    expect(fact("browser", { browserUrl: "https://example.com/" })).toBe("example.com");
    expect(fact("simulator", { simulatorAttached: true })).toBe("Attached to this conversation");
    expect(fact("files", { lastFile: "src/cart.ts" })).toBe("src/cart.ts");
    expect(fact("side", { side: { working: true, questions: 1 } })).toBe("Answering");
    expect(fact("side", { side: { working: false, questions: 2 } })).toBe("2 questions so far");
    expect(fact("agents", { agentsWorking: 2 })).toBe("2 working");
    expect(fact("compare", { compared: 3 })).toBe("3 agents on one prompt");
    expect(fact("team", { teamMembers: 1 })).toBe("1 member");
  });

  it("says what a panel is for while there is nothing in it", () => {
    for (const surface of SURFACES) expect(surfaceFact(surface, {}), surface.tool).toBe(surface.detail.slice(0, -1));
    expect(fact("browser", { browserUrl: "not an address" })).toBe("Open a local app or URL");
    expect(fact("side", { side: { working: false, questions: 0 } })).toBe("Ask a quick question while the agent works");
  });
});
