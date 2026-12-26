import { describe, expect, it } from "vitest";
import { readFileRef } from "./InlineCode";

describe("which code spans are files", () => {
  it.each(["./src/**/*.ts", "src/{a,b}.ts", "src/file?.ts", "*.tsx", "anthropic/claude-3.5-sonnet", "openai/gpt-4.1", "bin/python3.12", "python3.12:4", "v1.2.3", "fix/login"])("leaves %s as text", (value) => {
    expect(readFileRef(value)).toBeUndefined();
  });

  it.each(["v1.2.3.md", "docs/v1.2.3.md", "next.config.mjs", "web/next.config.mjs", "[id].tsx", "app/[id].tsx", "app/[[...slug]]/page.tsx", "notes/plan-1.2-final.md", "src/app.ts", "backup/2024.7z", "{{name}}/setup.py", "/usr/bin/python3.12"])("links %s", (value) => {
    expect(readFileRef(value)?.path).toBe(value);
  });
});
