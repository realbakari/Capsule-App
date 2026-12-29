import { expect, it } from "vitest";
import { fenceFile } from "./fence-file";

it.each([
  ['ts title="src/app.ts"', "src/app.ts", "ts"],
  ["ts title='docs/Release notes.md' {1,3}", "docs/Release notes.md", "ts"],
  ["js filename=next.config.mjs", "next.config.mjs", "js"],
  ["python scripts/build.py", "scripts/build.py", "python"],
  ["diff src/app.ts:12", "src/app.ts:12", "diff"],
  ["ts:src/app.ts", "src/app.ts", "ts"],
  ["12:20:src/app.ts", "src/app.ts", "ts"],
  ["src/app.tsx", "src/app.tsx", "tsx"],
  ["package.json", "package.json", "json"],
  ["src/Makefile", "src/Makefile", undefined],
])("reads the file from %s", (info, file, language) => {
  expect(fenceFile(info)).toEqual({ file, language });
});

it.each(["", "ts", "c++", "Makefile", "objective-c", "js {1,3} showLineNumbers", 'sh title="Install it"', "text 1.2.3", "html mockup height=300", "ts title=\"src/\u202Eppa.ts\""])("finds none in %j", (info) => {
  expect(fenceFile(info)).toBeUndefined();
});
