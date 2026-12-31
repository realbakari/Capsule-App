import fs from "node:fs";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";
import { createId, nowIso, type ExecutionContract, type VerificationEvidence, type VerificationResult, type WorkspaceRevision } from "@capsule/shared";

export function sameRevision(a?: WorkspaceRevision, b?: WorkspaceRevision): boolean {
  return Boolean(a && b && a.cwd === b.cwd && a.head === b.head && a.tree === b.tree);
}

/*
 * What test tools print when they run nothing and still exit 0: Vitest and Jest
 * with --passWithNoTests, node --test, Go, Cargo, unittest, pytest, Mocha,
 * RSpec, Swift and .NET. A command can run several of them, so one that did run
 * a test outweighs those that did not.
 */
const NONE_RAN = /\bno tests? (?:files? )?(?:found|ran|to run|is available|files)\b|\bTests +no tests\b|\bno test files\b|\btests 0\b|\bran 0 tests\b|\brunning 0 tests\b|\bexecuted 0 tests\b|\bwith 0 tests\b|\b0 (?:passing|examples)\b/iu;
const SOME_RAN = /\b[1-9]\d* (?:tests?|specs?|examples?|passed|passing)\b|\b(?:tests|pass) [1-9]|^ok\s+\S+\s+(?:[\d.]+s|\(cached\))(?!.*\[no tests)/imu;
// Vitest counts files apart, and one can pass without a test in it.
const FILE_COUNT = /^\s*Test (?:Files|Suites):?\s.*$/gimu;

/** Whether a command that ended well says itself that it ran no test. `output` must be all of it: the part cut off may be where the tests are. */
export function ranNoTests(output: string): boolean {
  const text = stripVTControlCharacters(output).replace(FILE_COUNT, "");
  return NONE_RAN.test(text) && !SOME_RAN.test(text);
}

/** Agent prose is never evidence that a command ran or that tests passed. */
export function verifyContract(input: {
  contract: ExecutionContract;
  output: string;
  workingDirectory?: string;
  revision?: WorkspaceRevision;
  evidence?: VerificationEvidence;
  forceFail?: boolean;
}): VerificationResult {
  const evidence = input.evidence;
  const belongs = evidence?.runId === input.contract.runId && sameRevision(input.revision, evidence?.revision);
  const stable = belongs && sameRevision(evidence?.revision, evidence?.after);
  const checks: VerificationResult["checks"] = input.contract.required.map((requirement) => {
    const base = { requirementId: requirement.id, description: requirement.description };
    if (input.forceFail) return { ...base, status: "failed", passed: false, detail: "Forced verification failure" };
    if (requirement.kind === "output_contains" && requirement.value) {
      const passed = input.output.toLowerCase().includes(requirement.value.toLowerCase());
      return { ...base, status: "unverified", passed, advisory: true, detail: "Read the reply for this; Capsule does not check it." };
    }
    if (requirement.kind === "tests_pass") {
      if (!evidence || !belongs || (requirement.value && ![evidence.actionId, evidence.command].includes(requirement.value))) {
        return { ...base, status: "unverified", passed: false, detail: "No saved check has run on this turn's files yet." };
      }
      if (!stable) return { ...base, status: "stale", passed: false, detail: "The workspace changed during the check, or its final revision could not be recorded." };
      if (evidence.exitCode === undefined) return { ...base, status: "unverified", passed: false, detail: "The check did not produce an exit code." };
      if (evidence.noTests && evidence.exitCode === 0) return { ...base, status: "unverified", passed: false, detail: `${evidence.command} ran no tests.` };
      return { ...base, status: evidence.exitCode === 0 ? "passed" : "failed", passed: evidence.exitCode === 0, detail: evidence.command + " exited " + evidence.exitCode + "." };
    }
    if (requirement.kind === "files_exist" && requirement.value && input.workingDirectory && stable && input.workingDirectory === evidence?.after?.cwd) {
      let passed = false;
      try {
        const root = fs.realpathSync(input.workingDirectory);
        const target = fs.realpathSync(path.resolve(root, requirement.value));
      const relative = path.relative(root, target);
        passed = !relative.startsWith("..") && !path.isAbsolute(relative);
      } catch { /* Missing files fail; symlinks cannot escape the root. */ }
      return { ...base, passed, status: passed ? "passed" : "failed", detail: passed ? requirement.value : "File not found in workspace: " + requirement.value };
    }
    return { ...base, status: "unverified", passed: false, advisory: requirement.kind === "custom", detail: "Requires human review or recorded evidence; a reply is not proof." };
  });
  const decisive = checks.filter((check) => !check.advisory);
  const status = decisive.some((c) => c.status === "stale") ? "stale"
    : decisive.some((c) => c.status === "failed") ? "failed"
      : decisive.length > 0 && decisive.every((c) => c.status === "passed") ? "passed" : "unverified";
  return {
    id: createId("ver"), runId: input.contract.runId ?? "", passed: status === "passed", status,
    summary: status === "passed" ? "Recorded checks passed" : status === "failed" ? "Checks failed" : status === "stale" ? "Check evidence is stale" : belongs && evidence?.noTests ? "The command finished, but it ran no tests" : "Not verified",
    checks, evidence, createdAt: nowIso(),
  };
}
