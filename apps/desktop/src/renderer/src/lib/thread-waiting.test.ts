import type { ApprovalRequest } from "@capsule/shared";
import { describe, expect, it } from "vitest";
import { requestsFor, threadEnd, waitingBelow, waitingRequest, failureReason, requestOperation } from "./thread-waiting";

const request = (id: string, runId: string, sessionId?: string, status = "pending") => ({ id, runId, sessionId, status }) as ApprovalRequest;

it("shows a request in its conversation even when its turn is not in the loaded page", () => {
  const approvals = [request("old", "run-not-loaded", "here"), request("else", "run-2", "there"), request("done", "run-1", "here", "denied")];
  expect(requestsFor(approvals, [{ id: "run-1", sessionId: "here" }], "here").map((item) => item.id)).toEqual(["old"]);
  expect(requestsFor(approvals, [], "there").map((item) => item.id)).toEqual(["else"]);
  expect(requestsFor(approvals, [], undefined)).toEqual([]);
});

it("falls back to the turn when a host sends no conversation", () => {
  const runs = [{ id: "run-1", sessionId: "here" }, { id: "run-2", sessionId: "there" }];
  expect(requestsFor([request("a", "run-1"), request("b", "run-2"), request("c", "gone")], runs, "here").map((item) => item.id)).toEqual(["a"]);
});

it("names what arrived below since the reader scrolled away", () => {
  const messages = [{ id: "1", role: "user" as const }, { id: "2", role: "assistant" as const }];
  const left = threadEnd(messages, { id: "r1", status: "completed" });
  expect(waitingBelow(left, left)).toBeUndefined();
  expect(waitingBelow(left, threadEnd([...messages, { id: "3", role: "user" }], { id: "r2", status: "running" }))).toBeUndefined();
  expect(waitingBelow(left, threadEnd([...messages, { id: "4", role: "assistant" }], { id: "r2", status: "completed" }))).toBe("New reply");
  expect(waitingBelow(left, threadEnd([...messages, { id: "4", role: "assistant" }], { id: "r2", status: "failed" }))).toBe("Failed");
  const failed = threadEnd(messages, { id: "r2", status: "failed" });
  expect(waitingBelow(failed, failed)).toBeUndefined();
  expect(waitingBelow(undefined, failed)).toBeUndefined();
});

describe("why a conversation wants you", () => {
  const ask = (id: string, second: number, extra: object = {}) => ({ id, runId: "r", agentId: "a", agentName: "Agent", action: "run a command", target: "pnpm test", reason: "",
    status: "pending", createdAt: `2026-01-01T00:00:0${second}Z`, ...extra }) as never;

  it("picks the oldest request and counts the rest", () => {
    expect(waitingRequest([ask("b", 2), ask("a", 1)])).toMatchObject({ request: { id: "a" }, question: undefined, more: 1 });
    expect(waitingRequest([])).toBeUndefined();
  });

  it("prefers the reported command, and falls back to the action without a target", () => {
    expect(requestOperation(ask("a", 1, { details: { subject: { kind: "command", command: "rm -rf build" } } }))).toBe("rm -rf build");
    expect(requestOperation(ask("a", 1, { target: "Target not reported by the agent" }))).toBe("run a command");
  });

  it("shows a question in its own words", () => {
    expect(waitingRequest([ask("a", 1, { details: { questions: [{ id: "q", question: "Which database?" }] } })])?.question).toBe("Which database?");
  });

  it("gives a failure's first line, and nothing when all is well", () => {
    expect(failureReason({ error: "\nRate limit reached\nat line 2" })).toBe("Rate limit reached");
    expect(failureReason({})).toBeUndefined();
    expect(failureReason(undefined)).toBeUndefined();
  });
});
