import { pbkdf2 } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigWatcher } from "./watcher.js";

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

function fixture(exists: boolean) {
  const root = mkdtempSync(path.join(tmpdir(), "capsule-watcher-"));
  const dir = path.join(root, ".capsule");
  const file = path.join(dir, "settings.json");
  if (exists) mkdirSync(dir);
  const seen: string[] = [];
  const watcher = new ConfigWatcher(() => {
    try { seen.push(readFileSync(file, "utf8")); } catch { seen.push("missing"); }
  }, { debounceMs: 20, pollMs: 200 });
  cleanups.push(() => rmSync(root, { recursive: true, force: true }), () => watcher.close());
  const edit = (text: string) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, text);
  };
  return { dir, watcher, seen, edit };
}

/** Fill the threads Node looks at files with, as a loaded machine does. */
function occupyFileThreads(): Promise<unknown> {
  return Promise.all(Array.from({ length: 8 }, () =>
    new Promise<void>((resolve) => pbkdf2("a", "b", 200_000, 32, "sha256", () => resolve()))));
}

describe("changes made as a watch starts", () => {
  it("finds a folder created before the first look at it, on a busy machine", async () => {
    const { dir, watcher, seen, edit } = fixture(false);
    const busy = occupyFileThreads();
    watcher.add(dir, "dir");
    edit("first");
    await busy;
    await vi.waitFor(() => expect(seen.at(-1)).toBe("first"), { timeout: 5_000 });
  }, 15_000);

  it("reads an edit made before the system reports changes", async () => {
    const all = Array.from({ length: 10 }, () => fixture(true));
    for (const { dir, watcher, edit } of all) {
      watcher.add(dir, "dir");
      edit("first");
    }
    await vi.waitFor(() => expect(all.map(({ seen }) => seen.at(-1))).toEqual(all.map(() => "first")), { timeout: 5_000 });
  }, 15_000);
});

it("follows a folder that is removed and made again", async () => {
  const { dir, watcher, seen, edit } = fixture(true);
  watcher.add(dir, "dir");
  edit("first");
  await vi.waitFor(() => expect(seen.at(-1)).toBe("first"), { timeout: 5_000 });
  rmSync(dir, { recursive: true });
  await vi.waitFor(() => expect(seen.at(-1)).toBe("missing"), { timeout: 5_000 });
  edit("second");
  await vi.waitFor(() => expect(seen.at(-1)).toBe("second"), { timeout: 5_000 });
}, 20_000);

it("goes quiet once started, and says nothing after it is closed", async () => {
  const { dir, watcher, seen, edit } = fixture(true);
  watcher.add(dir, "dir");
  watcher.add(path.join(dir, "absent"), "dir");
  await new Promise((resolve) => setTimeout(resolve, 700));
  const settled = seen.length;
  expect(settled).toBeLessThanOrEqual(2);
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(seen).toHaveLength(settled);
  watcher.close();
  edit("late");
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(seen).toHaveLength(settled);
});
