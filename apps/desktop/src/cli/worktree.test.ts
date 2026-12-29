import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Project, Session } from "@capsule/shared";
import { afterEach, describe, expect, it } from "vitest";
import { homeOf, knownProject, placeNote, relatedProjects } from "./worktree.js";

const made: string[] = [];
afterEach(() => { for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true }); });

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=Example", "-c", "user.email=example@example.com", "-c", "commit.gpgsign=false", ...args], { cwd, stdio: "pipe" });
/** A repository with one linked worktree beside it, made by Git itself. */
function repository(files = ["src/a.ts"]) {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), "capsule-worktree-")); made.push(root);
  const main = path.join(root, "app"), linked = path.join(root, "app-fix");
  for (const file of files) { mkdirSync(path.join(main, path.dirname(file)), { recursive: true }); writeFileSync(path.join(main, file), "x\n"); }
  git(main, "init", "-q", "-b", "main");
  git(main, "add", ".");
  git(main, "commit", "-q", "-m", "first");
  git(main, "worktree", "add", "-q", "-b", "fix", linked);
  return { root, main, linked };
}
const project = (id: string, workingDirectory: string, more: Partial<Project> = {}) => ({ id, name: id, workingDirectory, ...more }) as Project;
const session = (id: string, projectId: string, workingDirectory?: string) => ({ id, projectId, workingDirectory, state: "active" }) as Session;
const ids = (projects: readonly Project[]) => projects.map((item) => item.id);
const never = () => Promise.reject(new Error("It asked"));

describe("a folder outside every project", () => {
  it("belongs to the project it is a linked worktree of, from any folder in it", async () => {
    const { root, main, linked } = repository();
    const app = project("app", main);
    const other = project("other", root + "/elsewhere");
    expect(ids(relatedProjects([other, app], [], linked))).toEqual(["app"]);
    expect(ids(relatedProjects([other, app], [], path.join(linked, "src")))).toEqual(["app"]);
    symlinkSync(linked, path.join(root, "link"));
    expect(ids(relatedProjects([app], [], path.join(root, "link")))).toEqual(["app"]);
    expect(await homeOf([other, app], async () => [], linked, never)).toEqual({ project: app, worktree: true });
  });

  it("belongs to the project that is itself the linked worktree, or a folder in the repository", () => {
    const { main, linked } = repository(["web/src/a.ts"]);
    expect(ids(relatedProjects([project("fix", linked)], [], main))).toEqual(["fix"]);
    expect(ids(relatedProjects([project("web", path.join(main, "web"))], [], linked))).toEqual(["web"]);
  });

  it("belongs to the project whose conversation works there, before Git is asked", () => {
    const { root, main, linked } = repository();
    const projects = [project("app", main), project("tools", path.join(root, "tools"))];
    expect(ids(relatedProjects(projects, [session("s", "tools", linked)], path.join(linked, "src")))).toEqual(["tools"]);
    expect(ids(relatedProjects(projects, [session("s", "gone", linked), session("t", "app")], linked))).toEqual(["app"]);
  });

  it("is not taken for a neighbour in one checkout, another repository, or no repository", () => {
    const { root, main, linked } = repository(["web/a.ts", "api/b.ts"]);
    // One repository around both, as a home folder kept in Git is.
    expect(relatedProjects([project("web", path.join(main, "web"))], [], path.join(main, "api"))).toEqual([]);
    const plain = path.join(root, "plain"); mkdirSync(plain);
    expect(relatedProjects([project("app", main)], [], plain)).toEqual([]);
    const second = path.join(root, "second"); mkdirSync(second); git(second, "init", "-q");
    expect(relatedProjects([project("app", main)], [], second)).toEqual([]);
    expect(relatedProjects([project("none", ""), project("gone", path.join(root, "gone"))], [], linked)).toEqual([]);
  });

  it("asks when several projects fit, and never when one holds the folder", async () => {
    const { main, linked } = repository(["web/a.ts", "api/b.ts"]);
    const web = project("web", path.join(main, "web")), api = project("api", path.join(main, "api"));
    const asked: string[][] = [];
    const choose = async (several: readonly Project[]) => { asked.push(ids(several)); return several[1]!; };
    expect(await homeOf([web, api], async () => [], linked, choose)).toEqual({ project: api, worktree: true });
    expect(asked).toEqual([["web", "api"]]);
    const own = project("own", linked);
    expect(await homeOf([web, api, own], () => never(), path.join(linked, "web"), never)).toEqual({ project: own, worktree: false });
    expect(await homeOf([project("other", "/nowhere")], async () => [], linked, never)).toBeUndefined();
  });

  it("is not added as a second project", async () => {
    const { main, linked } = repository(["web/a.ts", "api/b.ts"]);
    const app = project("app", main);
    expect(await knownProject([app], async () => [], linked)).toBe(app);
    expect(await knownProject([app], async () => [], path.join(main, "web"))).toBeUndefined();
    const several = [project("web", path.join(main, "web")), project("api", path.join(main, "api"))];
    await expect(knownProject(several, async () => [], linked)).rejects.toThrow(/more than one project: web in .*web, api in .*api\. Use one of those folders/u);
  });
});

describe("where a conversation started in a worktree runs", () => {
  const app = project("app", "/work/app");
  it("names the project's folder, or a worktree of its own", () => {
    expect(placeNote(app, "/work/app-fix", undefined, false)).toBe("This folder is a worktree of app. New conversations run in /work/app, not here");
    expect(placeNote(app, "/work/app-fix", undefined, true)).toBe("This folder is a worktree of app. New conversations get a new worktree, not this one");
  });
  it("says nothing about one that works there already, and names the folder of one that does not", () => {
    expect(placeNote(app, "/work/app-fix/src", session("s", "app", "/work/app-fix"), false)).toBeUndefined();
    expect(placeNote(app, "/work/app-fix", session("s", "app"), false)).toBe("This folder is a worktree of app. This conversation runs in /work/app, not here");
  });
});
