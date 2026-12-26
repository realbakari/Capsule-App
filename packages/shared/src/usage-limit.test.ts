import { describe, expect, it } from "vitest";
import { detectUsageLimit, formatResetTime, withResetTime } from "./usage-limit.js";

const now = new Date("2026-10-12T10:00:00");

describe("detectUsageLimit", () => {
  it("ignores failures that are not about allowance", () => {
    expect(detectUsageLimit("ENOENT: claude not found", now)).toEqual({ limited: false });
    expect(detectUsageLimit(undefined, now)).toEqual({ limited: false });
  });

  it("does not read a clock time out of ordinary words", () => {
    // "chat 4" once parsed as "at 4", scheduling a resend at 04:00.
    expect(detectUsageLimit("Usage limit reached for this chat 4 times today.", now)).toEqual({ limited: true });
    expect(detectUsageLimit("Rate limit hit; using fallback 2 of 3.", now)).toEqual({ limited: true });
  });

  it("adds the time the agent reported when its words carry none, in words it can read back", () => {
    const at = new Date("2026-10-15T15:40:00");
    const said = withResetTime("You've hit your weekly limit", at.getTime(), now);
    expect(said).toBe("You've hit your weekly limit. Resets on Oct 15, 2026 at 3:40 PM.");
    expect(detectUsageLimit(said, now)).toEqual({ limited: true, resetsAt: at });
    // Its own words win, and another failure says nothing about a limit.
    expect(withResetTime("Usage limit reached. Resets at 11:00", at.getTime(), now)).toBe("Usage limit reached. Resets at 11:00");
    expect(withResetTime("ENOENT", at.getTime(), now)).toBe("ENOENT");
    expect(withResetTime("Usage limit reached", undefined, now)).toBe("Usage limit reached");
  });

  it("is not fooled by a disk quota", () => {
    expect(detectUsageLimit("EDQUOT: Disk quota exceeded", now)).toEqual({ limited: false });
    expect(detectUsageLimit("You exceeded your current quota.", now).limited).toBe(true);
  });

  it("reads a UTC clock time as UTC", () => {
    const resetsAt = detectUsageLimit("Usage limit reached. Resets at 23:30 UTC.", now).resetsAt!;
    expect(resetsAt.getUTCHours()).toBe(23);
    expect(resetsAt.getUTCMinutes()).toBe(30);
    expect(resetsAt.getTime()).toBeGreaterThan(now.getTime());
  });

  it("recognises a limit without a time", () => {
    expect(detectUsageLimit("Rate limit exceeded for this organisation.", now)).toEqual({ limited: true });
  });

  it("reads relative waits in seconds, minutes, hours and combinations", () => {
    expect(detectUsageLimit("Usage limit reached. Try again in 30 minutes.", now).resetsAt).toEqual(new Date("2026-10-12T10:30:00"));
    expect(detectUsageLimit("rate limit: retry after 90 seconds", now).resetsAt).toEqual(new Date("2026-10-12T10:01:30"));
    expect(detectUsageLimit("Session limit hit; resets in 2 hours and 15 min", now).resetsAt).toEqual(new Date("2026-10-12T12:15:00"));
  });

  it("reads clock times, rolling to tomorrow when the time has passed", () => {
    expect(detectUsageLimit("You've hit your usage limit. Resets at 3pm.", now).resetsAt).toEqual(new Date("2026-10-12T15:00:00"));
    expect(detectUsageLimit("quota exhausted until 9:30am", now).resetsAt).toEqual(new Date("2026-10-13T09:30:00"));
  });

  it("reads an ISO timestamp", () => {
    expect(detectUsageLimit("usage limit; resets 2026-10-12T14:00:00Z", now).resetsAt).toEqual(new Date("2026-10-12T14:00:00Z"));
  });

  it("reads the date, weekday or day word beside a clock time", () => {
    // `now` is Monday 12 October 2026, 10:00.
    const at = (text: string) => detectUsageLimit(`Usage limit reached. ${text}`, now).resetsAt;
    expect(at("Resets Oct 16 at 3pm.")).toEqual(new Date("2026-10-16T15:00:00"));
    expect(at("Resets Oct 16, 3:30 p.m.")).toEqual(new Date("2026-10-16T15:30:00"));
    expect(at("Try again at Oct 16th, 2026 3:05 PM.")).toEqual(new Date("2026-10-16T15:05:00"));
    expect(at("Available again at 15:00 on 16 October.")).toEqual(new Date("2026-10-16T15:00:00"));
    expect(at("Resets Thursday at 9am.")).toEqual(new Date("2026-10-15T09:00:00"));
    expect(at("Resets Monday at 9am.")).toEqual(new Date("2026-10-19T09:00:00"));
    expect(at("Resets tomorrow at 3pm.")).toEqual(new Date("2026-10-13T15:00:00"));
    expect(detectUsageLimit("Usage limit reached. Resets Jan 2 at 9am.", new Date("2026-12-30T10:00:00")).resetsAt).toEqual(new Date("2027-01-02T09:00:00"));
  });

  it("reads a named time zone", () => {
    const at = (text: string, from = "2026-10-12T10:00:00Z") => detectUsageLimit(`Usage limit reached. ${text}`, new Date(from)).resetsAt;
    expect(at("Resets 3pm (America/New_York).")).toEqual(new Date("2026-10-12T19:00:00Z"));
    expect(at("Resets Oct 16 at 9am (Asia/Tokyo).")).toEqual(new Date("2026-10-16T00:00:00Z"));
    // Already Tuesday in Tokyo, so 9am there is the 13th.
    expect(at("Resets 9am (Asia/Tokyo).", "2026-10-12T16:00:00Z")).toEqual(new Date("2026-10-13T00:00:00Z"));
    // The clocks go back in New York on 1 November.
    expect(at("Resets Nov 2 at 9am (America/New_York).", "2026-10-31T10:00:00Z")).toEqual(new Date("2026-11-02T14:00:00Z"));
    expect(at("Resets Oct 16 at 15:00 UTC.")).toEqual(new Date("2026-10-16T15:00:00Z"));
  });

  it("names no reset time rather than a wrong one", () => {
    for (const text of [
      "Resets 3pm PST.",
      "Resets at 3pm Pacific time.",
      "Resets at 3pm UTC+2.",
      "Resets 3pm (Mars/Olympus).",
      "Resets 1/9 at 3pm.",
      "Resets 2026-10-16 at 15:00.",
      "Resets next Monday at 9am.",
      "Resets at 9am UTC on Friday.",
      "Resets on the 16th at 3pm.",
      "Resets Oct 1 at 3pm.",
      "Resets Feb 30 at 3pm.",
      "Resets Oct 16.",
      "Resets at 3.",
      "Resets at 15pm.",
      "Session limit resets at 3pm, weekly limit resets at 5pm.",
      "The request failed at 09:15.",
    ]) expect(detectUsageLimit(`Usage limit reached. ${text}`, now), text).toEqual({ limited: true });
  });

  it("keeps every part of a relative wait", () => {
    expect(detectUsageLimit("Usage limit reached. Try again in 3 days, 2 hours and 5 minutes.", now).resetsAt).toEqual(new Date(now.getTime() + ((3 * 24 + 2) * 60 + 5) * 60_000));
  });

  it("names the date of a reset a week or more away", () => {
    expect(formatResetTime(new Date("2026-10-19T09:00:00"), now)).toMatch(/19/);
  });

  it("formats a reset time for today as a clock, otherwise with the day", () => {
    expect(formatResetTime(new Date("2026-10-12T15:00:00"), now)).toMatch(/3:00/);
    expect(formatResetTime(new Date("2026-10-13T09:30:00"), now)).toMatch(/Tue/);
  });
});

it("does not take a limit of the work itself for the provider's allowance", () => {
  for (const text of ["Context limit reached", "Context window limit exceeded", "Command time limit exceeded", "Memory limit exceeded", "The turn hit your context limit", "File size limit reached"]) expect(detectUsageLimit(text, now), text).toEqual({ limited: false });
  for (const text of ["Limit reached", "5-hour limit reached", "Weekly limit exceeded", "You've reached your weekly limit", "Daily token limit exceeded"]) expect(detectUsageLimit(text, now).limited, text).toBe(true);
});
