import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { lineCommand } from "./editor-line";

let root = "";
beforeEach(() => { root = mkdtempSync(path.join(tmpdir(), "capsule-editor-")); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

function app(...files: string[]): string {
  const bundle = path.join(root, "Editor.app");
  for (const file of files) {
    mkdirSync(path.dirname(path.join(bundle, "Contents", file)), { recursive: true });
    writeFileSync(path.join(bundle, "Contents", file), "");
  }
  return bundle;
}

it.each([
  [["Resources/app/bin/code", "Resources/app/bin/code-tunnel"], "Contents/Resources/app/bin/code", ["-g", "/p/a b.ts:12"]],
  [["MacOS/cli"], "Contents/MacOS/cli", ["/p/a b.ts:12"]],
  [["SharedSupport/bin/subl"], "Contents/SharedSupport/bin/subl", ["/p/a b.ts:12"]],
])("uses the command an editor ships in %j", (files, command, args) => {
  const bundle = app(...files);
  expect(lineCommand(bundle, "/p/a b.ts", 12)).toEqual({ command: path.join(bundle, command), args });
});

it("asks an editor that takes its line at launch, and leaves other apps to open the file", () => {
  const bundle = app("Resources/product-info.json");
  expect(lineCommand(bundle, "/p/a.ts", 3)).toEqual({ command: "open", args: ["-na", bundle, "--args", "--line", "3", "/p/a.ts"] });
  expect(lineCommand(path.join(root, "Notes.app"), "/p/a.ts", 3)).toBeUndefined();
});
