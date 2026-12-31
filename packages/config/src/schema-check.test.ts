import { expect, it } from "vitest";
import { pruneToSchema, type SchemaIssue } from "./schema-check.js";

it("keeps a pattern it cannot read and says so, because without it the entry would match everything", () => {
  const issues: SchemaIssue[] = [], schema = { type: "string", format: "regex" } as const;
  expect(pruneToSchema(schema, "Bash(", "hooks.PreToolUse[0].matcher", issues)).toEqual({ ok: true, value: "Bash(" });
  expect(issues).toEqual([{ at: "hooks.PreToolUse[0].matcher", message: "is not a valid pattern, so it matches nothing", severity: "error" }]);
  expect(pruneToSchema(schema, "Edit|Write", "x", [])).toEqual({ ok: true, value: "Edit|Write" });
});
