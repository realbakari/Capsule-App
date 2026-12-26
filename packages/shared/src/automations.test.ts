import { describe, expect, it } from "vitest";
import { automationFromDraft, scheduleChoice, scheduleRule } from "./automations.js";
import { describeRRule, parseRRule } from "./rrule.js";

const words = (rule: string) => {
  const parsed = parseRRule(rule);
  if (!parsed.ok) throw new Error(parsed.message);
  return describeRRule(parsed.rule);
};

describe("scheduleRule", () => {
  it("builds rules that read back as the choice made", () => {
    expect(words(scheduleRule({ kind: "weekdays", hour: 9, minute: 30 }))).toBe("Weekdays at 9:30");
    expect(words(scheduleRule({ kind: "weekly", day: "FR", hour: 17, minute: 0 }))).toBe("Every Friday at 17:00");
    expect(words(scheduleRule({ kind: "daily", hour: 2, minute: 0 }))).toBe("Every day at 2:00");
    expect(words(scheduleRule({ kind: "hourly" }))).toBe("Every hour at :00");
    expect(words(scheduleRule({ kind: "minutes", every: 15 }))).toBe("Every 15 minutes");
  });
});

describe("automationFromDraft", () => {
  const schedule = scheduleRule({ kind: "daily", hour: 9, minute: 0 });

  it("turns a draft into an entry that is on, with an id taken from its name", () => {
    expect(automationFromDraft({ name: " Triage new issues! ", schedule, prompt: " Triage them. ", workspace: "worktree" })).toEqual({
      ok: true,
      automation: { id: "triage-new-issues", name: "Triage new issues!", schedule, prompt: "Triage them.", workspace: "worktree", enabled: true },
    });
  });

  it("says what is missing or wrong before anything is written", () => {
    expect(automationFromDraft({ name: "", schedule, prompt: "x" })).toEqual({ ok: false, message: "Give it a name." });
    expect(automationFromDraft({ name: "A", schedule, prompt: "  " })).toEqual({ ok: false, message: "Write what it should send." });
    expect(automationFromDraft({ name: "A", schedule: scheduleRule({ kind: "minutes", every: 1 }), prompt: "x" }).ok).toBe(false);
  });
});

it("reads a schedule back into the form only when the form means exactly the same", () => {
  for (const choice of [{ kind: "minutes", every: 20 }, { kind: "hourly" }, { kind: "daily", hour: 7, minute: 5 }, { kind: "weekdays", hour: 9, minute: 0 }, { kind: "weekly", day: "FR", hour: 17, minute: 30 }] as const) {
    expect(scheduleChoice(scheduleRule(choice))).toEqual(choice);
  }
  expect(scheduleChoice("RRULE:FREQ=WEEKLY;BYDAY=FR,TH,WE,TU,MO;BYHOUR=9;BYMINUTE=0")).toEqual({ kind: "weekdays", hour: 9, minute: 0 });
  for (const other of ["RRULE:FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=9;BYMINUTE=0", "RRULE:FREQ=DAILY;INTERVAL=2;BYHOUR=9;BYMINUTE=0", "RRULE:FREQ=DAILY;BYHOUR=9,17;BYMINUTE=0", "RRULE:FREQ=DAILY;BYHOUR=9;BYMINUTE=0;UNTIL=20301231T000000Z", "nonsense"]) {
    expect(scheduleChoice(other)).toBeUndefined();
  }
});
