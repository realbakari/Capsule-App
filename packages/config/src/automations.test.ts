import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { ConfigService, createTrustStore } from "./index.js";

const cleanups: Array<() => void> = [];
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); });

function fixture() {
  const home = mkdtempSync(path.join(tmpdir(), "capsule-automations-"));
  cleanups.push(() => rmSync(home, { recursive: true, force: true }));
  const project = path.join(home, "project");
  mkdirSync(path.join(project, ".capsule"), { recursive: true });
  let trusted: string | undefined;
  const service = new ConfigService({ userDir: path.join(home, ".capsule"), homeDir: home, lastGoodDir: path.join(home, "last-good"), watch: false,
    trust: createTrustStore({ read: () => trusted, write: (value) => { trusted = value; } }) });
  service.load();
  cleanups.push(() => service.close());
  return { service, project, teamFile: path.join(project, ".capsule", "settings.json"), localFile: path.join(project, ".capsule", "settings.local.json") };
}

const TEAM = { id: "nightly", name: "Nightly", schedule: "RRULE:FREQ=DAILY;BYHOUR=2", command: "flaky-tests", workspace: "worktree" };

it("pauses a project team automation with a copy in your local file, and resuming drops the copy", () => {
  const { service, project, teamFile, localFile } = fixture();
  writeFileSync(teamFile, `// team file\n${JSON.stringify({ automations: [TEAM] }, null, 2)}\n`);
  service.trust(project, true);
  service.reload();
  const entry = service.extended(project).automations[0]!;
  expect(entry.source.scope).toBe("project");
  service.setAutomationEnabled({ automation: entry.value, source: entry.source, enabled: false, root: project });
  expect(readFileSync(teamFile, "utf8")).toContain("// team file");
  expect(JSON.parse(readFileSync(localFile, "utf8")).automations).toEqual([{ ...TEAM, enabled: false }]);
  const paused = service.extended(project).automations[0]!;
  expect(paused).toMatchObject({ value: { enabled: false }, source: { scope: "local" } });
  service.setAutomationEnabled({ automation: paused.value, source: paused.source, enabled: true, root: project });
  expect(JSON.parse(readFileSync(localFile, "utf8")).automations).toBeUndefined();
  expect(service.extended(project).automations[0]!.source.scope).toBe("project");
});

it("changes an automation in place, and never the file a team shares", () => {
  const { service, project, teamFile, localFile } = fixture();
  service.addAutomation({ automation: { id: "mine", name: "Mine", schedule: "RRULE:FREQ=DAILY;BYHOUR=9", prompt: "Go.", profile: "reviewer" }, scope: "user" });
  const mine = service.extended().automations[0]!;
  service.updateAutomation({ automation: mine.value, source: mine.source, change: { schedule: "RRULE:FREQ=DAILY;BYHOUR=10", prompt: undefined, command: "triage" } });
  expect(service.extended().automations[0]!.value).toMatchObject({ id: "mine", schedule: "RRULE:FREQ=DAILY;BYHOUR=10", command: "triage", profile: "reviewer" });
  expect(service.extended().automations[0]!.value.prompt).toBeUndefined();
  service.removeAutomation({ automation: mine.value, source: mine.source });
  expect(service.extended().automations).toEqual([]);

  writeFileSync(teamFile, `// team file\n${JSON.stringify({ automations: [TEAM] }, null, 2)}\n`);
  service.trust(project, true);
  service.reload();
  const before = readFileSync(teamFile, "utf8");
  const team = service.extended(project).automations[0]!;
  expect(() => service.removeAutomation({ automation: team.value, source: team.source, root: project })).toThrow(/shared by the project/);
  service.updateAutomation({ automation: team.value, source: team.source, change: { name: "Nightly for me" }, root: project });
  expect(JSON.parse(readFileSync(localFile, "utf8")).automations).toEqual([{ ...TEAM, name: "Nightly for me" }]);
  const copy = service.extended(project).automations[0]!;
  expect(copy.source.scope).toBe("local");
  service.removeAutomation({ automation: copy.value, source: copy.source, root: project });
  expect(service.extended(project).automations[0]).toMatchObject({ value: { name: "Nightly" }, source: { scope: "project" } });
  expect(readFileSync(teamFile, "utf8")).toBe(before);
});
