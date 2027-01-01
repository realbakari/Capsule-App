import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

let folder;
beforeEach(() => { folder = mkdtempSync(path.join(os.tmpdir(), "capsule-downloads-")); });
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const read = (file) => readFileSync(path.join(folder, file), "utf8");
const today = new Date().toISOString().slice(0, 10);
const release = (version, mac, windows, zip) => ({ assets: [
  [`Capsule-${version}-arm64.dmg`, mac], [`Capsule-${version}-x64-setup.exe`, windows], [`Capsule-${version}-arm64.zip`, zip],
  [`Capsule-${version}-arm64.dmg.blockmap`, 900], ["latest-mac.yml", 900],
].map(([name, download_count]) => ({ name, download_count })) });
const record = (pages) => execFileSync(process.execPath, ["scripts/record-downloads.mjs", folder], { input: JSON.stringify(pages), stdio: ["pipe", "pipe", "pipe"] });

it("adds up installers over every page of releases, and keeps one row a day", () => {
  record([[release("1.1.0", 1, 1, 1)]]);
  record([[release("1.1.0", 5, 7, 2)], [release("1.0.0", 10, 20, 30)]]);
  expect(read("downloads.csv")).toBe(`date,mac,windows,mac_updates\n${today},15,27,32\n`);
  // The first day has no line yet, and still has a picture.
  expect(read("chart.svg")).not.toMatch(/NaN|Infinity|undefined/);
});

it("keeps the days before, and draws them", () => {
  writeFileSync(path.join(folder, "downloads.csv"), "date,mac,windows,mac_updates\n2026-01-01,3,4,5\n");
  record([[release("1.0.0", 10, 20, 30)]]);
  expect(read("downloads.csv")).toBe(`date,mac,windows,mac_updates\n2026-01-01,3,4,5\n${today},10,20,30\n`);
  const chart = read("chart.svg");
  expect(chart.match(/<polyline/g)).toHaveLength(2);
  for (const shown of ["2026-01-01", today, "Mac 10", "Windows 20"]) expect(chart).toContain(`>${shown}<`);
});

it("leaves the record alone when GitHub's answer is cut short", () => {
  const before = "date,mac,windows,mac_updates\n2026-01-01,3,4,5\n";
  writeFileSync(path.join(folder, "downloads.csv"), before);
  expect(() => execFileSync(process.execPath, ["scripts/record-downloads.mjs", folder], { input: "[[", stdio: "pipe" })).toThrow();
  expect(read("downloads.csv")).toBe(before);
});
