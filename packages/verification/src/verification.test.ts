import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildContract } from "@capsule/contracts";
import { ranNoTests, verifyContract } from "./index.js";
import type { VerificationEvidence, WorkspaceRevision } from "@capsule/shared";

describe("evidence identity", () => {
  const revision: WorkspaceRevision = { cwd: "/repo", head: "head", tree: "tree" };
  const evidence: VerificationEvidence = { runId: "r", actionId: "test", command: "pnpm test", revision, after: revision, exitCode: 0, output: "", startedAt: "start", completedAt: "end" };
  const contract = buildContract({ mode: "code", runId: "r" });
  it("rejects another run's evidence", () => {
    expect(verifyContract({ contract, output: "all tests pass", revision, evidence: { ...evidence, runId: "another" } }).status).toBe("unverified");
  });
  it("rejects identical trees in a different directory or HEAD", () => {
    for (const changed of [{ ...revision, cwd: "/other" }, { ...revision, head: "other" }]) {
      expect(verifyContract({ contract, output: "done", revision: changed, evidence }).status).toBe("unverified");
    }
  });
  it("does not award a pass to empty or human-only requirements", () => {
    expect(verifyContract({ contract: { ...contract, required: [] }, output: "done", revision, evidence }).status).toBe("unverified");
    expect(verifyContract({ contract: buildContract({ mode: "chat" }), output: "done" }).status).toBe("unverified");
  });
});

describe("verifyContract", () => {
  it("does not certify a reply that says tests were not run", () => {
    const contract = buildContract({
      mode: "code",
      runId: "run_1",
    });
    const result = verifyContract({
      contract,
      output: "Changed files: src/router.ts. Tests were not run.",
    });
    expect(result.status).toBe("unverified");
    expect(result.passed).toBe(false);
  });

  it("fails when forced", () => {
    const contract = buildContract({ mode: "chat", runId: "run_2" });
    const result = verifyContract({
      contract,
      output: "Hello",
      forceFail: true,
    });
    expect(result.passed).toBe(false);
  });
});

describe("advisory checks do not fail a run", () => {
  it("leaves a code-mode run unverified rather than failing on prose", () => {
    const contract = buildContract({ mode: "code", runId: "run_1" });
    const result = verifyContract({
      contract,
      // A genuinely useful answer that never says the word "files".
      output: "The README is templated and consistent with the other folders.",
    });
    expect(result.status).toBe("unverified");
    expect(result.passed).toBe(false);
    const advisory = result.checks.find((c) => c.requirementId === "describe-changes");
    expect(advisory?.advisory).toBe(true);
    expect(advisory?.passed).toBe(false);
  });

  /** Matching evidence and revision, so the path itself decides. */
  function checkFile(workingDirectory: string, value: string) {
    const revision: WorkspaceRevision = { cwd: workingDirectory, head: "head", tree: "tree" };
    return verifyContract({
      contract: {
        id: "c1",
        runId: "run_1",
        humanSummary: "",
        required: [{ id: "f", description: "file exists", kind: "files_exist", value }],
        forbidden: [],
      },
      output: "done",
      workingDirectory,
      revision,
      evidence: { runId: "run_1", actionId: "test", command: "pnpm test", revision, after: revision, exitCode: 0, output: "", startedAt: "start", completedAt: "end" },
    });
  }

  it("still fails on an objective check", () => {
    const result = checkFile(process.cwd(), "does-not-exist.txt");
    expect(result.status).toBe("failed");
    expect(result.passed).toBe(false);
  });

  it("does not treat a sibling directory as inside the working directory", () => {
    const parent = mkdtempSync(path.join(tmpdir(), "capsule-verification-"));
    try {
      const cwd = path.join(parent, "repo");
      mkdirSync(cwd);
      writeFileSync(path.join(cwd, "package.json"), "{}");
      writeFileSync(path.join(parent, "package.json"), "{}");
      expect(checkFile(cwd, "package.json").status).toBe("passed");
      const result = checkFile(cwd, "../package.json");
      expect(result.status).toBe("failed");
      expect(result.passed).toBe(false);
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  });
});

describe("a run without a test", () => {
  // Printed by Vitest 4, node --test, Cargo, unittest and pytest on this project's own computer; the rest is from each tool's documentation.
  it.each([
    "No test files found, exiting with code 0", " Test Files  1 passed (1)\n      Tests  no tests", "\u001b[2m Test Files \u001b[22m 1 passed (1)\n\u001b[2m      Tests \u001b[22m no tests",
    "No tests found, exiting with code 0", "\u2139 tests 0\n\u2139 suites 0\n\u2139 pass 0", "running 0 tests\n\ntest result: ok. 0 passed; 0 failed; 0 ignored", "Ran 0 tests in 0.000s\n\nNO TESTS RAN",
    "=== no tests ran in 0.01s ===", "?   \texample.com/a\t[no test files]\nok  \texample.com/b\t0.1s [no tests to run]", "  0 passing (1ms)", "0 examples, 0 failures", "Test run with 0 tests in 0 suites passed", "Executed 0 tests, with 0 failures",
  ])("is seen in %j", (output) => expect(ranNoTests(output)).toBe(true));

  it.each([
    "", "Build finished", " Test Files  1 passed (1)\n      Tests  4 passed (4)", "running 0 tests\nok. 0 passed\nrunning 3 tests\nok. 3 passed", "?   \texample.com/a\t[no test files]\nok  \texample.com/b\t0.1s",
    "ok  \texample.com/b\t(cached)\n?   \texample.com/a\t[no test files]", "\u2139 tests 10\n\u2139 pass 10", "  10 passing (1s)", "Executed 0 tests\nTest run with 5 tests in 1 suite passed", "No test files found\n Tests  12 passed (12)",
  ])("is not seen in %j", (output) => expect(ranNoTests(output)).toBe(false));
});
