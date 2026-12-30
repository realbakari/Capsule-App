import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { editInOwnEditor } from "./own-editor";

it("returns what the editor saved, from a private file it then removes", async () => {
  const seen = path.join(tmpdir(), `capsule-editor-test-${process.pid}`);
  try {
    expect(await editInOwnEditor("Fix the login", `f() { stat -f %Lp "$1" 2>/dev/null > '${seen}' || stat -c %a "$1" > '${seen}'; echo "$1" >> '${seen}'; printf ' page\\n' >> "$1"; }; f`)).toBe("Fix the login page");
    const [mode, file] = (await readFile(seen, "utf8")).split("\n");
    expect(mode).toBe("600");
    expect(existsSync(path.dirname(file!))).toBe(false);
  } finally { await rm(seen, { force: true }); }
});

it("says why when there is no editor or it fails", async () => {
  await expect(editInOwnEditor("Keep me", "")).rejects.toThrow("Set VISUAL or EDITOR");
  await expect(editInOwnEditor("Keep me", "false")).rejects.toThrow("your message is as it was");
});
