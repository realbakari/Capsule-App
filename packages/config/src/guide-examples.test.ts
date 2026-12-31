import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { HOOK_EVENTS, parseCommandFile, parsePermissionRule, parseProfileFile, parseRRule, settingSpec } from "@capsule/shared";
import { parseJsonc } from "./jsonc.js";
import { readPluginFolder } from "./plugins.js";
import { pruneToSchema, type SchemaIssue } from "./schema-check.js";
import { temp, write } from "./test-fixture.js";

/** Every example in the guides for the people who use Capsule: its file's name, language and text. */
const guides = path.resolve(import.meta.dirname, "../../../docs/user");
const examples = readdirSync(guides).filter((name) => name.endsWith(".md")).flatMap((guide) => {
  const text = readFileSync(path.join(guides, guide), "utf8");
  return [...text.matchAll(/^( *)```(\w+)(?: title="([^"]*)")?\n([\s\S]*?)^\1```$/gmu)]
    .map(([, indent, language, title = "", body]) => ({ guide, language, title, body: body!.replace(new RegExp(`^${indent}`, "gmu"), "") }));
});

it("shows settings that Capsule accepts", () => {
  let checked = 0;
  for (const { guide, language, body } of examples.filter((item) => item.language === "json" || item.language === "jsonc")) {
    const whole = parseJsonc(body), read = whole.state === "ok" ? whole : parseJsonc(`{${body}}`);
    expect(read.state, `${guide}: ${body}`).toBe("ok");
    let value = (read as { value: Record<string, unknown> }).value;
    if (HOOK_EVENTS.some((event) => event in value)) value = { hooks: value };
    if (language !== "jsonc") continue;
    for (const [key, chosen] of Object.entries(value)) {
      const spec = settingSpec(key);
      if (!spec) continue;
      const issues: SchemaIssue[] = [];
      pruneToSchema(spec.schema, chosen, key, issues);
      expect(issues, `${guide}: ${body}`).toEqual([]);
      checked += 1;
    }
    for (const rules of Object.values((value.permissions ?? {}) as Record<string, string[]>)) for (const rule of rules) expect(parsePermissionRule(rule), rule).toMatchObject({ ok: true });
  }
  expect(checked).toBeGreaterThan(10);
});

it("shows schedules, commands and profiles that Capsule reads without a complaint", () => {
  const schedules = readFileSync(path.join(guides, "automations.md"), "utf8").match(/RRULE:[\w=;,]+/gu)!;
  expect(schedules.length).toBeGreaterThan(4);
  for (const schedule of schedules) expect(parseRRule(schedule), schedule).toMatchObject({ ok: true });
  const files = examples.filter(({ title }) => /\/(commands|profiles)\//u.test(title));
  expect(files.length).toBeGreaterThan(4);
  for (const { title, body } of files) {
    const name = path.basename(title, ".md");
    expect((title.includes("/commands/") ? parseCommandFile(name, body) : parseProfileFile(name, body)).problems, title).toEqual([]);
  }
});

it("shows a first plugin that installs with its command and its hook", () => {
  const folder = temp();
  for (const { title, body } of examples.filter((item) => item.title.startsWith("team-setup/"))) write(path.join(folder, title), body);
  const { problems, contents } = readPluginFolder(path.join(folder, "team-setup"));
  expect(problems).toEqual([]);
  expect(contents.commands.map(({ name }) => name)).toEqual(["review"]);
  expect(contents.hooks).toEqual([expect.objectContaining({ event: "TurnEnd", run: "pnpm format" })]);
});
