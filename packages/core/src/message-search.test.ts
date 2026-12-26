import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { CapsuleEngine } from "./engine.js";

async function withEngine(check: (engine: CapsuleEngine, thread: (title: string, projectId?: string) => Promise<{ id: string; projectId: string; say: (content: string) => void }>) => Promise<void> | void) {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-search-"));
  const engine = new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
  await engine.start();
  let clock = Date.parse("2026-11-14T10:00:00.000Z");
  try {
    const home = engine.createProject({ name: "Search", defaultMode: "chat" });
    await check(engine, async (title, projectId = home.id) => {
      const session = await engine.createSession({ projectId, title, mode: "chat", agentId: "general" });
      return { id: session.id, projectId, say: (content) => {
        const createdAt = new Date(clock += 1000).toISOString();
        engine.repos.insertMessage({ id: `m-${clock}`, sessionId: session.id, role: "user", content, createdAt });
      } };
    });
  } finally {
    await engine.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}

it("finds words in any order, folds case and accents, and keeps a quoted phrase together", () => withEngine(async (engine, thread) => {
  const one = await thread("One");
  one.say("The login page sends people to a redirect — twice.");
  one.say("Visite de l'École demain");
  const found = (query: string) => engine.search(query).messages.map((hit) => hit.match);
  expect(found("redirect login")).toEqual(["redirect"]);
  expect(found("école")).toEqual(["École"]);
  expect(found("ECOLE visite")).toHaveLength(1);
  expect(found('"login page"')).toEqual(["login page"]);
  expect(found('"redirect login"')).toEqual([]);
  expect(found("login missing")).toEqual([]);
}));

it("does not let one conversation fill the results, and looks only in the projects asked for", () => withEngine(async (engine, thread) => {
  const quiet = await thread("Quiet");
  quiet.say("a marmalade note");
  const other = await thread("Elsewhere", engine.createProject({ name: "Other", defaultMode: "chat" }).id);
  other.say("marmalade in another project");
  const busy = await thread("Busy");
  for (let index = 0; index < 40; index += 1) busy.say(`marmalade ${index}`);
  const counts = (projectIds?: string[]) => {
    const hits = engine.search("marmalade", projectIds).messages;
    return [busy, quiet, other].map((item) => hits.filter((hit) => hit.sessionId === item.id).length);
  };
  expect(counts()).toEqual([3, 1, 1]);
  expect(engine.search("marmalade").messages[0]?.excerpt).toBe("marmalade 39");
  expect(counts([other.projectId])).toEqual([0, 0, 1]);
  expect(counts([])).toEqual([3, 1, 1]);
}));

it("starts an excerpt at a word", () => withEngine(async (engine, thread) => {
  (await thread("One")).say("Find where the hourly forecast drops marmalade and fix it");
  (await thread("Two")).say(`${"字".repeat(40)}marmalade`);
  const excerpts = engine.search("marmalade").messages.map((hit) => hit.excerpt);
  expect(excerpts).toContain("…hourly forecast drops marmalade and fix it");
  expect(excerpts).toContain(`…${"字".repeat(24)}marmalade`);
}));

it("searches without loading every run", () => withEngine(async (engine, thread) => {
  (await thread("One")).say("marmalade");
  const runs = vi.spyOn(engine.repos, "listRuns");
  expect(engine.search("marmalade")).toMatchObject({ runs: [], messages: [{ excerpt: "marmalade" }] });
  expect(runs).not.toHaveBeenCalled();
}));

it("leaves an archived conversation's messages out of search until it is restored", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "capsule-search-"));
  const engine = new CapsuleEngine({ databasePath: path.join(dir, "capsule.sqlite"), userDataDir: dir, autoConnect: false });
  await engine.start();
  try {
    const project = engine.createProject({ name: "Search", defaultMode: "chat" });
    const session = await engine.createSession({ projectId: project.id, title: "Thread", mode: "chat", agentId: "general" });
    await engine.sendMessage({ sessionId: session.id, content: "a findable marmalade", agentId: "general", mode: "chat" });
    const hits = () => engine.search("marmalade").messages.filter((message) => message.sessionId === session.id).length;
    await expect.poll(() => engine.listRuns(session.id).every((run) => run.status === "completed"), { timeout: 8_000 }).toBe(true);
    expect(hits()).toBeGreaterThan(0);
    await engine.archiveSession(session.id);
    expect(hits()).toBe(0);
    await engine.restoreSession(session.id);
    expect(hits()).toBeGreaterThan(0);
  } finally {
    await engine.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}, 15_000);
