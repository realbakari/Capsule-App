import { describe, expect, it } from "vitest";
import { automationText, cleanReply, holdMarker, onlyDirectives, readReplyAutomation } from "./reply-codes.js";

const marker = (name: string, payload?: string) => `\ue200${name}${payload === undefined ? "" : `\ue202${payload}`}\ue201`;
const show = marker("genui", "{\"display_automation\":{\"automation_id\":\"Automation_1\"}}");

describe("cleanReply", () => {
  it("never shows a marker written for the agent's own app", () => {
    expect(cleanReply(`Rain is likely.${marker("cite", "turn0search1")} Take a coat.`)).toBe("Rain is likely. Take a coat.");
    for (const code of [show, marker("genui", "{\"list_automations\":{}}"), marker("genui", "{\"weather\":{}}")]) {
      const clean = cleanReply(`Done.\n\n${code}`);
      expect(clean).toMatch(/^Done\.\n\n> .*Ask it to describe/su);
      expect(clean).not.toMatch(/[\ue200-\ue202{}]|genui|Automation_1/u);
    }
  });

  it("keeps every word around a marker that never ends", () => {
    expect(cleanReply("Before \ue200genui\ue202{\"display")).toBe("Before ");
    expect(cleanReply("Before \ue200genui\ue202{\"display\nAfter it.")).toContain("After it.");
  });

  it("puts a line for the agent's own app into words", () => {
    expect(cleanReply("::browser-complete{title=\"Opened the \\\"new\\\" page\"}")).toBe("Opened the \"new\" page");
    expect(cleanReply("Saved.\n::git-commit{cwd=\"/work/app\"}")).toBe("Saved.\n");
    expect(cleanReply("::code-comment{title=\"Off by one\" body=\"The last row is skipped.\" file=\"src/list.ts\" start=12}"))
      .toBe("**Off by one**\n\n`src/list.ts:12`\n\nThe last row is skipped.");
  });

  it("leaves code and ordinary text alone", () => {
    for (const text of [
      "```md\n::note{title=\"Kept\"}\n```", "::after{content:''}", "Use std::vector{1, 2}", "Call `::browser-complete{title=\"x\"}`", "a::b", ":::note\nText\n:::",
    ]) expect(cleanReply(text)).toBe(text);
  });

  it("hides one still arriving only while the reply is being written", () => {
    expect(cleanReply("Text\n::browser-complete{title=\"Op", { live: true })).toBe("Text\n");
    expect(cleanReply("Text\n::browser-complete{title=\"Op")).toBe("Text\n::browser-complete{title=\"Op");
  });

  it("reads a long line of near misses quickly", () => {
    const started = performance.now();
    cleanReply(`::x${"y".repeat(20)}{${"a=b ".repeat(20_000)}!`);
    cleanReply(`\ue200genui\ue202${"\ue202".repeat(50_000)}`);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

it("holds a marker back until all of it has arrived", () => {
  expect(holdMarker(`Hi ${show.slice(0, 1)}`)).toEqual({ ready: "Hi ", held: "\ue200" });
  expect(holdMarker(`Hi ${show.slice(0, 20)}`)).toEqual({ ready: "Hi ", held: show.slice(0, 20) });
  expect(holdMarker(`Hi ${show}`)).toEqual({ ready: `Hi ${show}`, held: "" });
});

it("knows a message that is only a note to the agent's own app", () => {
  expect(onlyDirectives("::browser-complete{title=\"Opened\"}\n")).toBe(true);
  expect(onlyDirectives("Done.\n::browser-complete{title=\"Opened\"}")).toBe(false);
  expect(onlyDirectives("")).toBe(false);
});

describe("automationText", () => {
  const given = { id: "Automation_1", title: "Check *the* benchmarks", is_enabled: true, default_timezone: "UTC",
    schedule: "BEGIN:VEVENT\nDTSTART:20270104T090000Z\nRRULE:FREQ=HOURLY\nEND:VEVENT", next_run_time: "2027-01-04T09:00:00Z" };

  it("says what it is, when it runs and who runs it", () => {
    const words = automationText([readReplyAutomation(given)!], "Codex");
    expect(words).toContain("> **Check \\*the\\* benchmarks**");
    expect(words).toMatch(/Runs every hour\. Next run: .*Jan.*\./u);
    expect(words).toContain("Managed by Codex, not Capsule. Ask Codex to change or stop it.");
    expect(words).not.toContain("Automation_1");
  });

  it("says a paused one is paused, and what it cannot read stays out", () => {
    expect(automationText([readReplyAutomation({ ...given, is_enabled: false })!], "Codex")).toContain("Paused. Set to run every hour.");
    const odd = automationText([readReplyAutomation({ ...given, schedule: "RRULE:FREQ=YEARLY", next_run_time: "soon" })!], "Codex");
    expect(odd).toContain("> On.");
    expect(readReplyAutomation({ id: "x" })).toBeUndefined();
  });

  it("lists several, and says when there are none or more than it shows", () => {
    const many = Array.from({ length: 12 }, (_, index) => readReplyAutomation({ ...given, id: `a${index}`, title: `Job ${index}` })!);
    expect(automationText(many, "Codex")).toContain("And 2 more.");
    expect(automationText(many, "Codex").split("\n").every((line) => line.startsWith(">"))).toBe(true);
    expect(automationText([], "Codex")).toContain("No automations");
  });
});
