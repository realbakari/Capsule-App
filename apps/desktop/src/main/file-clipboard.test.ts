import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { copyFileToClipboard } from "./file-clipboard";

let folder = "";
beforeEach(() => { folder = mkdtempSync(path.join(tmpdir(), "capsule-copy-file-")); });
afterEach(() => rmSync(folder, { recursive: true, force: true }));

function made(name: string): string {
  const file = path.join(folder, name);
  writeFileSync(file, "x");
  return file;
}
const system = (platform: string) => ({ platform, writeBuffer: vi.fn<(format: string, value: Buffer) => void>(), run: vi.fn(async () => undefined) });

it("puts a file address on the macOS pasteboard, with its name escaped", async () => {
  const mac = system("darwin");
  await copyFileToClipboard(made("a b#1é.txt"), mac);
  const [format, value] = mac.writeBuffer.mock.calls[0]!;
  expect(format).toBe("public.file-url");
  expect(value.toString("utf8")).toMatch(/^file:\/\/\/.*\/a%20b%231(%C3%A9|e%CC%81)\.txt$/);
  expect(mac.run).not.toHaveBeenCalled();
});

it("hands Windows the path as a value, never as part of the command", async () => {
  const windows = system("win32");
  const file = made("it's $(here).txt");
  await copyFileToClipboard(file, windows);
  const [command, args, options] = windows.run.mock.calls[0] as unknown as [string, string[], { env: Record<string, string> }];
  expect(command).toMatch(/powershell\.exe$/);
  expect(args.join(" ")).toContain("Set-Clipboard -LiteralPath $env:CAPSULE_COPY_FILE");
  expect(args.join(" ")).not.toContain("here");
  expect(options.env.CAPSULE_COPY_FILE).toBe(file);
  expect(windows.writeBuffer).not.toHaveBeenCalled();
});

it("refuses a folder, a file that has gone, and a system it cannot copy on", async () => {
  mkdirSync(path.join(folder, "inner"));
  const mac = system("darwin");
  await expect(copyFileToClipboard(path.join(folder, "inner"), mac)).rejects.toThrow("Only a file can be copied.");
  await expect(copyFileToClipboard(path.join(folder, "gone.txt"), mac)).rejects.toThrow("That file is no longer there.");
  await expect(copyFileToClipboard(made("a.txt"), system("linux"))).rejects.toThrow("Files can be copied on macOS and Windows.");
  expect(mac.writeBuffer).not.toHaveBeenCalled();
});
