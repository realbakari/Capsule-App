import { describe, expect, it } from "vitest";
import { findSecrets, HIDDEN_SECRET, hideSecrets } from "@capsule/shared";
import { secretWarning } from "./composer-secrets";

/* Built at run time, so no fixture in the repository is shaped like a real key. */
const fill = (length: number) => "a1B2c3D4e5".repeat(10).slice(0, length);
const github = `ghp_${fill(36)}`;

describe("findSecrets", () => {
  it.each([
    ["a GitHub token", github],
    ["a GitHub token", `github_pat_${fill(50)}`],
    ["an AWS access key", `AKIA${"ABCD1234".repeat(2)}`],
    ["a Slack token", `xoxb-${fill(24)}`],
    ["a Google API key", `AIza${fill(35)}`],
    ["a Stripe key", `sk_live_${fill(24)}`],
    ["an API key", `sk-proj-${fill(40)}`],
    ["an API key", `sk-${fill(48)}`],
  ])("finds %s", (label, value) => {
    expect(findSecrets(`use ${value} here`)).toEqual([{ start: 4, end: 4 + value.length, label }]);
  });

  it("covers a whole private key, even one cut off", () => {
    const begin = ["-----BEGIN RSA", "PRIVATE KEY-----"].join(" ");
    expect(hideSecrets(`x\n${begin}\n${fill(60)}`)).toBe(`x\n${HIDDEN_SECRET}`);
  });

  it.each([
    "3f2504e04f8941d39a0c0305e82c3301aabbccdd",
    "task-risk-assessment-for-the-quarterly-planning-document-draft",
    "sk-1", "ghp_short", "see src/skeleton/index.ts", "npm_config_registry",
  ])("leaves %s alone", (text) => expect(findSecrets(text)).toEqual([]));

  it("hides every one and keeps the rest", () => {
    expect(hideSecrets(`a ${github} b ${github} c`)).toBe(`a ${HIDDEN_SECRET} b ${HIDDEN_SECRET} c`);
  });

  it("never repeats the value in the warning", () => {
    expect(secretWarning(findSecrets(github))).not.toContain(fill(6));
    expect(secretWarning([])).toBeUndefined();
  });
});
