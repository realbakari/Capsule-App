import { afterEach, describe, expect, it, vi } from "vitest";
import type { Run } from "@capsule/shared";
import {
  changeStatus,
  chooseReview,
  fileIsStaged,
  ignoreWhitespaceFor,
  isLockFile,
  isTestPath,
  parseScopeValue,
  promptExcerpt,
  rememberIgnoreWhitespace,
  rememberScope,
  rememberedScope,
  reviewPlace,
  reviewScope,
  reviewSelection,
  reviewTurns,
  selectionValue,
  setReviewBase,
} from "./review-scope";

const run = (id: string, createdAt: string, prompt: string, checkpointRef?: string): Run =>
  ({ id, createdAt, updatedAt: createdAt, prompt, checkpointRef, sessionId: "s", projectId: "p", agentId: "a", status: "completed" }) as Run;

describe("review turns", () => {
  it("numbers every turn from the first and lists checkpointed ones newest first", () => {
    const turns = reviewTurns([
      run("c", "2026-01-03", "third", "refs/x/c"),
      run("a", "2026-01-01", "first  prompt\nwith lines", "refs/x/a"),
      run("b", "2026-01-02", "second, no checkpoint"),
    ]);
    expect(turns.map((turn) => turn.label)).toEqual(["Turn 3 · third", "Turn 1 · first prompt with lines"]);
  });

  it("shortens long prompts and names empty ones", () => {
    expect(promptExcerpt("x".repeat(80))).toHaveLength(48);
    expect(promptExcerpt("   ")).toBe("Untitled turn");
  });

  it("reads a scope from the select value", () => {
    expect(parseScopeValue("turn:r1")).toEqual({ kind: "turn", runId: "r1" });
    expect(parseScopeValue("uncommitted")).toEqual({ kind: "uncommitted" });
    expect(parseScopeValue("turn:")).toEqual({ kind: "uncommitted" });
  });

  it("remembers the scope and whitespace choice per thread", () => {
    rememberScope("t1", { kind: "turn", runId: "r1" });
    expect(rememberedScope("t1")).toEqual({ kind: "turn", runId: "r1" });
    expect(rememberedScope("t2")).toEqual({ kind: "uncommitted" });
    rememberScope("t1", { kind: "uncommitted" });
    expect(rememberedScope("t1")).toEqual({ kind: "uncommitted" });
    rememberIgnoreWhitespace("t1", true, false);
    expect(ignoreWhitespaceFor("t1", false)).toBe(true);
    expect(ignoreWhitespaceFor("t2", false)).toBe(false);
    // Matching the setting again drops the override, so a later setting change applies.
    rememberIgnoreWhitespace("t1", false, false);
    expect(ignoreWhitespaceFor("t1", true)).toBe(true);
  });
});

it("offers Unstage only where part of a file is staged", () => {
  expect(["M ", "MM", "A ", "D ", "R ", "AM"].every(fileIsStaged)).toBe(true);
  expect(["??", " M", " D", "UU", "AA", "DD", "AU", "DU"].some(fileIsStaged)).toBe(false);
});

describe("changeStatus", () => {
  it("names a porcelain code in words a reader can act on", () => {
    expect(changeStatus("??")).toEqual({ letter: "U", title: "Untracked: new and not added to Git yet" });
    expect(changeStatus(" M")).toEqual({ letter: "M", title: "Modified, not staged" });
    expect(changeStatus("M ")).toEqual({ letter: "M", title: "Modified, staged" });
    expect(changeStatus("MM")).toEqual({ letter: "M", title: "Modified, partly staged" });
    expect(changeStatus("A ").title).toBe("Added, staged");
    expect(changeStatus("UU").letter).toBe("!");
    expect(changeStatus("R ").title).toBe("Renamed, staged");
  });
});

describe("review targets", () => {
  it("round-trips a commit pick and keeps it only while the commit is listed", () => {
    const commits = [{ oid: "b".repeat(40), subject: "newest", author: "a", date: "2026-01-02" }, { oid: "a".repeat(40), subject: "older", author: "a", date: "2026-01-01" }];
    chooseReview("p-commit", "t-commit", `commit:${"a".repeat(40)}`);
    expect(reviewScope("p-commit")).toBe("commit");
    const picked = reviewSelection("commit", "t-commit", [], false, "p-commit", { commits, loading: false });
    expect(picked).toEqual({ kind: "commit", oid: "a".repeat(40) });
    expect(selectionValue(picked)).toBe(`commit:${"a".repeat(40)}`);
    expect(reviewSelection("commit", "t-commit", [], false, "p-commit", { commits: commits.slice(0, 1), loading: false })).toEqual({ kind: "commit", oid: "b".repeat(40) });
    expect(reviewSelection("commit", "t-commit", [], false, "p-commit", { commits: [], loading: true })).toEqual({ kind: "commit", oid: "a".repeat(40) });
  });

  it("remembers the Branch base per project and forgets it when cleared", () => {
    setReviewBase("p-base", "origin/release");
    expect(reviewSelection("branch", "t", [], false, "p-base")).toEqual({ kind: "branch", base: "origin/release" });
    expect(reviewSelection("branch", "t", [], false, "other")).toEqual({ kind: "branch", base: undefined });
    setReviewBase("p-base", undefined);
    expect(reviewSelection("branch", "t", [], false, "p-base")).toEqual({ kind: "branch", base: undefined });
  });

  it("knows a lock file by its name", () => {
    for (const path of ["package-lock.json", "web/pnpm-lock.yaml", "yarn.lock", "bun.lockb", "Cargo.lock", ".terraform.lock.hcl", "go.sum", "App.xcworkspace/xcshareddata/swiftpm/Package.resolved"]) expect(isLockFile(path), path).toBe(true);
    for (const path of ["src/lock.ts", "src/file-lock.ts", "docs/locks.md", "package.json", "src/block.json"]) expect(isLockFile(path), path).toBe(false);
  });

  it("tells test files from source by common conventions", () => {
    for (const path of ["src/a.test.ts", "src/a.spec.tsx", "pkg/__tests__/x.ts", "tests/test_db.py", "db_test.go", "spec/models/user_spec.rb", "App/LoginTests.swift", "e2e/flow.ts"]) expect(isTestPath(path), path).toBe(true);
    for (const path of ["src/testing-library.ts", "src/contest.ts", "src/latest.ts", "docs/testing.md", "src/attest.ts"]) expect(isTestPath(path), path).toBe(false);
  });

  it.each([
    "src/__screenshots__/home.png", "src/__image_snapshots__/a-snap.png", "src/__snapshots__/a.test.ts.snap", "ui/home.spec.ts-snapshots/home-darwin.png",
    "integration_test/app_test.dart", "integration_tests/run.rs", "integration-test/a.ts", "app/integration-tests/a.ts", "e2e-tests/login.ts",
    "t/basic.t", "lib/Thing/t/00-load.t", "xt/author/pod.t", "src/setupTests.ts", "jest.setup.js", "vitest.setup.mts", "src/testFixtures.ts",
    "service/src/test/java/com/shop/OrderSpec.java", "spec/support/helpers.rb", "app/src/androidTest/java/com/shop/LoginSpec.kt", "src/test/resources/spec/order.md",
  ])("hides %s", (path) => expect(isTestPath(path)).toBe(true));

  it.each([
    "src/main/java/com/shop/KeySpec.java", "app/src/main/kotlin/com/shop/spec/Order.kt", "core/src/main/java/com/shop/test/Probe.java", "spec/protocol.md", "docs/specs/login.mdx", "specs/001-login/plan.markdown",
    "t/notes.md", "src/t/index.ts", "src/client.ts", "src/setup.ts", "src/screenshots/a.png",
  ])("keeps showing %s", (path) => expect(isTestPath(path)).toBe(false));
});

it("gives each comparison, and each commit of a pull request, a place of its own", () => {
  const pull = (url: string, commit = "") => reviewPlace("t", { kind: "uncommitted" }, { url, commit });
  const places = [
    reviewPlace("t", { kind: "uncommitted" }), reviewPlace("other", { kind: "uncommitted" }), reviewPlace("t", { kind: "staged" }),
    reviewPlace("t", { kind: "branch" }), reviewPlace("t", { kind: "branch", base: "main" }),
    reviewPlace("t", { kind: "commit", oid: "a" }), reviewPlace("t", { kind: "commit", oid: "b" }), reviewPlace("t", { kind: "turn", runId: "a" }),
    pull("https://github.com/a/b/pull/1"), pull("https://github.com/a/c/pull/1"), pull("https://github.com/a/b/pull/1", "a"),
  ];
  expect(new Set(places).size).toBe(places.length);
  // What Review was showing before does not matter while a pull request is open.
  expect(reviewPlace("t", { kind: "staged" }, { url: "u", commit: "" })).toBe(pull("u"));
});

describe("choices saved for each project", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  const tab = async () => { vi.resetModules(); return import("./review-scope"); };

  it("keeps what another tab chose or cleared while this one was open", async () => {
    const store = new Map<string, string>([["capsule.reviewBase.v1", JSON.stringify({ old: "origin/next" })]]);
    vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } });
    const first = await tab(), second = await tab();
    expect([first.reviewScope("a"), first.reviewBase("old")]).toEqual(["uncommitted", "origin/next"]);
    second.setReviewScope("b", "branch");
    second.setReviewBase("b", "origin/main");
    second.setReviewBase("old", undefined);
    first.setReviewScope("a", "staged");
    first.setReviewBase("a", "origin/dev");
    expect(JSON.parse(store.get("capsule.reviewScope.v1")!)).toEqual({ a: "staged", b: "branch" });
    expect(JSON.parse(store.get("capsule.reviewBase.v1")!)).toEqual({ a: "origin/dev", b: "origin/main" });
  });
});
