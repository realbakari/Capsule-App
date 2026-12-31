import { expect, it } from "vitest";
import { formatLogEntry, logEntry, logRows, parseLogEntry } from "./log-entry.js";

const at = "2026-12-31T08:06:17.872Z";

it("writes a line people can read and reads it back whole", () => {
  const entry = logEntry({ text: "Codex failed after 3s", detail: "Usage limit | resets  at 5pm", level: "error", area: "turn", sessionId: "0f5c-22" }, at);
  const line = formatLogEntry(entry);
  expect(line).toBe(`${at}  error  turn      Codex failed after 3s  [0f5c-22]  | Usage limit | resets at 5pm`);
  expect(parseLogEntry(line)).toEqual(entry);
  expect(parseLogEntry(formatLogEntry(logEntry({ text: "Capsule started" }, at)))).toEqual({ at, level: "info", area: "app", text: "Capsule started" });
});

it("splits what could not be done from why, and calls it a warning", () => {
  expect(logEntry({ text: "Could not save a turn's output so far: Error: disk is full" }, at))
    .toMatchObject({ level: "warn", text: "Could not save a turn's output so far", detail: "disk is full" });
});

it("still reads lines written before there were columns, and skips what is not a line", () => {
  expect(parseLogEntry(`${at} Doctor Codex: ready`)).toEqual({ at, level: "info", area: "app", text: "Doctor Codex: ready" });
  expect(parseLogEntry("    at open (index.js:1)")).toBeUndefined();
});

it("lists the newest first and counts repeats", () => {
  const entries = ["a", "b", "b", "b"].map((text) => logEntry({ text }, at));
  expect(logRows(entries).map(({ text, times }) => [text, times])).toEqual([["b", 3], ["a", 1]]);
});
