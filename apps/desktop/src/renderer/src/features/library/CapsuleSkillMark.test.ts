import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { CAPSULE_MARKS } from "./CapsuleSkillMark";

it("draws an icon for every skill that comes with Capsule, and for no other", () => {
  const skills = readdirSync(fileURLToPath(new URL("../../../../../skills", import.meta.url)), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  expect(Object.keys(CAPSULE_MARKS).sort()).toEqual(skills.sort());
});
