import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { configFixture } from "./test-fixture.js";

function fixture() {
  const f = configFixture();
  return { ...f, service: f.open() };
}

const TEAM = { id: "nightly", name: "Nightly", schedule: "RRULE:FREQ=DAILY;BYHOUR=2", command: "flaky-tests", workspace: "worktree" };

it("pauses a project team automation with a copy in your local file, and resuming drops the copy", () => {
  const { service, write, project, projectFile: teamFile, localFile } = fixture();
  write(teamFile, `// team file\n${JSON.stringify({ automations: [TEAM] }, null, 2)}\n`);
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
  const { service, write, project, projectFile: teamFile, localFile } = fixture();
  service.addAutomation({ automation: { id: "mine", name: "Mine", schedule: "RRULE:FREQ=DAILY;BYHOUR=9", prompt: "Go.", profile: "reviewer" }, scope: "user" });
  const mine = service.extended().automations[0]!;
  service.updateAutomation({ automation: mine.value, source: mine.source, change: { schedule: "RRULE:FREQ=DAILY;BYHOUR=10", prompt: undefined, command: "triage" } });
  expect(service.extended().automations[0]!.value).toMatchObject({ id: "mine", schedule: "RRULE:FREQ=DAILY;BYHOUR=10", command: "triage", profile: "reviewer" });
  expect(service.extended().automations[0]!.value.prompt).toBeUndefined();
  service.removeAutomation({ automation: mine.value, source: mine.source });
  expect(service.extended().automations).toEqual([]);

  write(teamFile, `// team file\n${JSON.stringify({ automations: [TEAM] }, null, 2)}\n`);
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
