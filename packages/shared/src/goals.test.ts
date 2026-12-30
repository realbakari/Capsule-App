import { expect, it } from "vitest";
import { GOAL_LIMIT, goalCommand, goalRefusal, goalStatusLabel, goalUnavailable } from "./goals.js";

it("reads /goal, its actions and what to reach, and nothing that only starts like it", () => {
  expect(goalCommand("/goal the tests pass\nand lint is clean")).toEqual({ type: "set", objective: "the tests pass\nand lint is clean" });
  expect(goalCommand("  /GOAL Clear ")).toEqual({ type: "clear" });
  expect(goalCommand("/goal")).toEqual({ type: "show" });
  expect(goalCommand("/goal resume")).toEqual({ type: "resume" });
  expect(goalCommand("/goal resume\n\n> Round last")).toEqual({ type: "resume" });
  expect(goalCommand("/goal\n\n> Round last")).toEqual({ type: "set", objective: "> Round last" });
  expect(goalCommand("/goal stop")).toEqual({ type: "pause" });
  // An action word that opens a sentence is part of the goal.
  expect(goalCommand("/goal clear the backlog")).toEqual({ type: "set", objective: "clear the backlog" });
  expect(goalCommand("/goals")).toBeUndefined();
  expect(goalCommand("set a /goal")).toBeUndefined();
});

it("says why an agent or a message can't take a goal", () => {
  expect(goalUnavailable({ harnessId: "codex", harnessName: "Codex", runtime: "direct" })).toBeUndefined();
  expect(goalUnavailable({ harnessId: "codex", harnessName: "Codex", runtime: "gateway" })).toContain("not through the Gateway");
  expect(goalUnavailable({ harnessId: "opencode", harnessName: "OpenCode", runtime: "direct" })).toContain("OpenCode doesn't keep goals");
  expect(goalUnavailable({ runtime: "gateway" })).toContain("This agent");
  const fine = { objective: "the tests pass", attachments: 0, skill: false };
  expect(goalRefusal(fine)).toBeUndefined();
  expect(goalRefusal({ ...fine, turnMode: "plan" })).toContain("Act");
  expect(goalRefusal({ ...fine, attachments: 1 })).toContain("text only");
  expect(goalRefusal({ ...fine, skill: true })).toContain("skill");
  expect(goalRefusal({ ...fine, objective: "x".repeat(GOAL_LIMIT + 1) })).toContain("4,001");
});

it("never calls an interrupted goal working", () => {
  expect(goalStatusLabel({ status: "active" }, true)).toBe("Working toward");
  expect(goalStatusLabel({ status: "active" }, false)).toBe("Paused");
});
