import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { discoverGlobalSkills } from "./local.js";

const directory = fileURLToPath(new URL("../../../apps/desktop/skills", import.meta.url));

it("lists every skill that comes with Capsule under its folder's name, with something to choose by", () => {
  const skills = discoverGlobalSkills([{ id: "capsule", label: "Capsule", directory }]);
  expect(skills.map((skill) => skill.name)).toEqual(readdirSync(directory).filter((name) => !name.startsWith(".")).sort());
  for (const skill of skills) {
    expect(skill.id).toBe(`global:capsule:${skill.name}`);
    expect(skill.description.length, skill.name).toBeGreaterThan(40);
    // Only SKILL.md is sent, so an agent on another machine could not open anything it points to.
    expect(skill.content, skill.name).not.toMatch(/\]\((?!https?:)|references\//u);
  }
});
