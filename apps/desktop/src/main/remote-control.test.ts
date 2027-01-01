import { expect, it } from "vitest";
import { CONTROL_CHANNELS } from "@capsule/shared";
import { RemoteUploads, remoteControlArgs, phoneApprovals, phoneSkillList } from "./remote-control";

it("keeps instructions, images and paths out of the phone picker", () => {
  const skill = { id: "a", name: "Example", description: "Inspect", status: "installed" as const,
    source: "local", content: "instructions", location: "/private/example", requirements: [], permissions: {},
    provider: { name: "Tools", logo: "data" } };
  expect(phoneSkillList([skill, { ...skill, status: "disabled" }])).toEqual([
    { id: "a", name: "Example", description: "Inspect", status: "installed", provider: { name: "Tools" } },
  ]);
});

it("creates supervised local threads, never trusting a requested cwd or elevated permissions", () => {
  expect(remoteControlArgs("createSession", [{ projectId: "p", mode: "code", agentId: "codex", title: "Task", workingDirectory: "/", permissionProfile: "approve-all", workspaceMode: "worktree" }]))
    .toEqual([{ projectId: "p", agentId: "codex", mode: "code", title: "Task", permissionProfile: "strict", workspaceMode: "local" }]);
});
it("allows text and once-only decisions, but rejects file paths and permanent approvals", () => {
  expect(remoteControlArgs("sendMessage", [{ sessionId: "s", content: "Hello", attachments: [], extra: "ignored" }]))
    .toEqual([{ sessionId: "s", content: "Hello", agentId: undefined, mode: undefined, skillId: undefined, outside: true }]);
  // The terminal command is the person at this computer.
  expect(remoteControlArgs("sendMessage", [{ sessionId: "s", content: "Hello", outside: true }], { transport: "terminal" })[0]).not.toHaveProperty("outside");
  expect(() => remoteControlArgs("sendMessage", [{ sessionId: "s", content: "Hello", attachments: [{ path: "/private" }] }])).toThrow("desktop");
  expect(remoteControlArgs("resolveApproval", ["a", "approved_once"])).toEqual(["a", "approved_once"]);
  expect(() => remoteControlArgs("resolveApproval", ["a", "approved_session"])).toThrow("once-only");
});
it("starts a thread from a profile on a paired device, still supervised and local", () => {
  expect(remoteControlArgs("createSession", [{ projectId: "p", profileId: "reviewer", permissionProfile: "approve-all", workspaceMode: "worktree" }]))
    .toEqual([{ projectId: "p", agentId: undefined, mode: undefined, title: undefined, permissionProfile: "strict", workspaceMode: "local", profileId: "reviewer" }]);
});
it("lets a paired device talk in a channel but not change its agents or settings", () => {
  for (const op of [{ type: "post", text: "@codex go on", replyTo: 3 }, { type: "seen" }, { type: "stop" }, { type: "continue" }, { type: "retry" }, { type: "pin", seq: 2, pinned: true }, { type: "task", seq: 2, state: "done" }]) {
    expect(remoteControlArgs("updateChannel", ["c", { ...op, extra: 1 }], { transport: "phone" })).toEqual(["c", op]);
  }
  for (const op of [{ type: "add", member: { projectId: "p", harnessId: "codex" } }, { type: "remove", name: "codex" }, { type: "edit", name: "launch", topic: "", wakeLimit: 200 }, { type: "archive" }, { type: "restore" }]) {
    expect(() => remoteControlArgs("updateChannel", ["c", op], { transport: "phone" })).toThrow("on the computer");
  }
  expect(() => remoteControlArgs("updateChannel", ["c", { type: "post", text: " " }])).toThrow("didn't reach");
});
it("lets a phone post in a channel only the files it uploaded there", () => {
  const photo = { name: "photo.jpg", path: "/profile/attachments/remote/c/1-photo.jpg", mimeType: "image/jpeg", size: 9 };
  const uploads = new RemoteUploads();
  uploads.add("c", photo);
  const post = (path: string, channel = "c") => remoteControlArgs("updateChannel", [channel, { type: "post", text: "", files: [{ name: "x", path }] }], { transport: "phone", uploads });
  expect(post(photo.path)).toEqual(["c", { type: "post", text: "", files: [photo] }]);
  expect(() => post("/Users/me/.ssh/id_rsa")).toThrow("desktop");
  expect(() => post(photo.path, "another")).toThrow("desktop");
  expect(() => remoteControlArgs("updateChannel", ["c", { type: "post", text: "", files: [photo] }])).toThrow("desktop");
});
it("lets a paired device queue text follow-ups but never attach a file or schedule a resume", () => {
  const file = { name: "id_rsa", path: "/Users/me/.ssh/id_rsa", mimeType: "text/plain", size: 1 };
  expect(() => remoteControlArgs("updateFollowUps", ["s", { type: "add", prompt: { content: "read this", attachments: [file] } }])).toThrow("desktop");
  expect(() => remoteControlArgs("updateFollowUps", ["s", { type: "schedule", resume: { runId: "r", prompt: "again", attachments: [file], at: 1 } }])).toThrow("desktop");
  expect(() => remoteControlArgs("updateFollowUps", ["s", { type: "schedule", resume: { runId: "r", prompt: "again", attachments: [], at: 1 } }])).toThrow("desktop");
  expect(remoteControlArgs("updateFollowUps", ["s", { type: "add", prompt: { content: "next", attachments: [], extra: 1 } }]))
    .toEqual(["s", { type: "add", prompt: { content: "next", attachments: [], outside: true } }]);
  expect(remoteControlArgs("updateFollowUps", ["s", { type: "add", prompt: { content: "next" } }]))
    .toEqual(["s", { type: "add", prompt: { content: "next", attachments: [], outside: true } }]);
  // One put back after it could not be sent keeps its place.
  expect(remoteControlArgs("updateFollowUps", ["s", { type: "add", prompt: { content: "next" }, before: "q2" }]))
    .toEqual(["s", { type: "add", prompt: { content: "next", attachments: [], outside: true }, before: "q2" }]);
  expect(remoteControlArgs("updateFollowUps", ["s", { type: "remove", id: "q1" }])).toEqual(["s", { type: "remove", id: "q1" }]);
  expect(() => remoteControlArgs("updateFollowUps", ["s", { type: "add", prompt: { content: "  " } }])).toThrow();
  expect(() => remoteControlArgs("updateFollowUps", ["s", { type: "explode" }])).toThrow();
});
it("lets a pinned phone allow for the thread, and keeps browsers once-only", () => {
  expect(remoteControlArgs("resolveApproval", ["a", "approved_session"], { transport: "phone" })).toEqual(["a", "approved_session"]);
  expect(() => remoteControlArgs("resolveApproval", ["a", "approved_session"], { transport: "browser" })).toThrow("once-only");
  expect(() => remoteControlArgs("resolveApproval", ["a", "approved_always"], { transport: "phone" })).toThrow();
});
it("lets a paired device tidy threads, but not delete them", () => {
  expect(remoteControlArgs("renameSession", ["s", "  New name  "])).toEqual(["s", "New name"]);
  expect(() => remoteControlArgs("renameSession", ["s", "x".repeat(201)])).toThrow("200");
  expect(() => remoteControlArgs("renameSession", ["s", "   "])).toThrow();
  expect(remoteControlArgs("archiveSession", ["s", "extra"])).toEqual(["s"]);
  expect(remoteControlArgs("pinSession", ["s", true])).toEqual(["s", true]);
  expect(() => remoteControlArgs("pinSession", ["s", "yes"])).toThrow();
});
it("accepts phone uploads within limits, and attaches only files it stored for that thread", () => {
  expect(() => remoteControlArgs("uploadAttachment", ["s", "a.png", "image/png", "AAAA"], { transport: "browser" })).toThrow("desktop");
  expect(() => remoteControlArgs("uploadAttachment", ["s", "a.exe", "application/octet-stream", "AAAA"], { transport: "phone" })).toThrow("photos");
  expect(remoteControlArgs("uploadAttachment", ["s", "a.pdf", "application/pdf", "AAAA"], { transport: "phone" })).toEqual(["s", "a.pdf", "application/pdf", "AAAA"]);
  expect(() => remoteControlArgs("uploadAttachment", ["s", "a.png", "image/png", "A".repeat(5_000_000)], { transport: "phone" })).toThrow("3 MB");
  expect(remoteControlArgs("uploadAttachment", ["s", "../../etc/passwd", "text/plain", "aGk="], { transport: "phone" }))
    .toEqual(["s", ".._.._etc_passwd", "text/plain", "aGk="]);

  const uploads = new RemoteUploads();
  uploads.add("s", { name: "shot.png", path: "/cap/attachments/remote/s/1-shot.png", size: 10, mimeType: "image/png" });
  const caller = { transport: "phone" as const, uploads };
  expect(remoteControlArgs("sendMessage", [{ sessionId: "s", content: "see", attachments: [{ path: "/cap/attachments/remote/s/1-shot.png", name: "evil" }] }], caller))
    .toEqual([{ sessionId: "s", content: "see", agentId: undefined, mode: undefined, skillId: undefined,
      attachments: [{ name: "shot.png", path: "/cap/attachments/remote/s/1-shot.png", size: 10, mimeType: "image/png" }], outside: true }]);
  // Another thread's upload, or any other path, is refused.
  expect(() => remoteControlArgs("sendMessage", [{ sessionId: "t", content: "x", attachments: [{ path: "/cap/attachments/remote/s/1-shot.png" }] }], caller)).toThrow("desktop");
  expect(() => remoteControlArgs("sendMessage", [{ sessionId: "s", content: "x", attachments: [{ path: "/Users/me/.ssh/id_rsa" }] }], caller)).toThrow("desktop");
  expect(remoteControlArgs("updateFollowUps", ["s", { type: "add", prompt: { content: "", attachments: [{ name: "x", path: "/cap/attachments/remote/s/1-shot.png", size: 1 }] } }], caller))
    .toEqual(["s", { type: "add", prompt: { content: "", attachments: [{ name: "shot.png", path: "/cap/attachments/remote/s/1-shot.png", size: 10, mimeType: "image/png" }], outside: true } }]);
});
it("lets a paired device answer a question with plain answers only", () => {
  expect(remoteControlArgs("answerAgentQuestion", ["a", { q0: ["Yes"], q1: ["one", "two"] }, "extra"]))
    .toEqual(["a", { q0: ["Yes"], q1: ["one", "two"] }]);
  expect(() => remoteControlArgs("answerAgentQuestion", ["a", { q0: "Yes" }])).toThrow("Answer each question");
  expect(() => remoteControlArgs("answerAgentQuestion", ["a", { q0: [{ path: "/etc" }] }])).toThrow();
  expect(() => remoteControlArgs("answerAgentQuestion", ["a", ["Yes"]])).toThrow();
  expect(() => remoteControlArgs("answerAgentQuestion", ["a", { q0: ["x".repeat(4_001)] }])).toThrow();
  expect(() => remoteControlArgs("answerAgentQuestion", ["", { q0: ["Yes"] }])).toThrow();
});
it("lets a paired device switch between Plan and Act, and nothing else", () => {
  expect(remoteControlArgs("setSessionTurnMode", ["s", "plan", "extra"])).toEqual(["s", "plan"]);
  expect(remoteControlArgs("setSessionTurnMode", ["s", "act"])).toEqual(["s", "act"]);
  expect(() => remoteControlArgs("setSessionTurnMode", ["s", "approve-all"])).toThrow("Plan or Act");
});
it("has argument rules for every channel a paired device may control", () => {
  for (const channel of CONTROL_CHANNELS) {
    let message = "";
    try { remoteControlArgs(channel, [], { transport: "phone" }); } catch (error) { message = (error as Error).message; }
    expect(message, channel).not.toMatch(/available from a paired device/);
  }
});
it("keeps a side chat's requests off a phone that cannot open it", () => {
  const approvals = [{ id: "a", runId: "main" }, { id: "b", runId: "beside" }];
  expect(phoneApprovals(approvals, (runId) => runId === "beside")).toEqual([{ id: "a", runId: "main" }]);
});
it("rebuilds the files a phone puts with an answer from what it uploaded to that conversation", () => {
  const uploads = new RemoteUploads();
  uploads.add("s", { name: "shot.png", path: "/cap/attachments/remote/s/1-shot.png", size: 10, mimeType: "image/png" });
  const caller = { transport: "phone" as const, uploads };
  expect(remoteControlArgs("answerAgentQuestion", ["a", { q0: [] }, { sessionId: "s", files: { q0: [{ path: "/cap/attachments/remote/s/1-shot.png", name: "evil" }] } }], caller))
    .toEqual(["a", { q0: [] }, { sessionId: "s", files: { q0: [{ name: "shot.png", path: "/cap/attachments/remote/s/1-shot.png", size: 10, mimeType: "image/png" }] } }]);
  expect(() => remoteControlArgs("answerAgentQuestion", ["a", { q0: [] }, { sessionId: "s", files: { q0: [{ path: "/Users/me/.ssh/id_rsa" }] } }], caller)).toThrow("desktop");
  expect(() => remoteControlArgs("answerAgentQuestion", ["a", { q0: [] }, { sessionId: "other", files: { q0: [{ path: "/cap/attachments/remote/s/1-shot.png" }] } }], caller)).toThrow("desktop");
});
it("rebuilds triage from the few actions there are", () => {
  expect(remoteControlArgs("triageSession", ["s", { kind: "settle", projectId: "other" }, "extra"])).toEqual(["s", { kind: "settle" }]);
  expect(remoteControlArgs("triageSession", ["s", { kind: "snooze", until: "2030-01-01T09:00:00.000Z" }])).toEqual(["s", { kind: "snooze", until: "2030-01-01T09:00:00.000Z" }]);
  expect(() => remoteControlArgs("triageSession", ["s", { kind: "delete" }])).toThrow();
});
it("lets a paired device name a model, and no other setting", () => {
  expect(remoteControlArgs("setSessionModel", ["s", " model-b "])).toEqual(["s", "model-b", undefined]);
  expect(remoteControlArgs("setSessionModel", ["s", "model-b", "codex", "approve-all"])).toEqual(["s", "model-b", "codex"]);
  expect(() => remoteControlArgs("setSessionModel", ["s", " "])).toThrow("Choose one of the models");
  expect(() => remoteControlArgs("setSessionModel", ["s", { key: "permissions" }])).toThrow();
  expect(remoteControlArgs("discoverHarness", ["p", "codex"])).toEqual(["p", "codex", undefined, undefined]);
  expect(remoteControlArgs("discoverHarness", ["p", "codex", null, "s", "/elsewhere"])).toEqual(["p", "codex", undefined, "s"]);
});
it("steers with words only", () => {
  expect(remoteControlArgs("steerHarness", ["s", "Use the other file", [{ path: "/private" }]])).toEqual(["s", "Use the other file"]);
  expect(() => remoteControlArgs("steerHarness", ["s", "  "])).toThrow("Write a message");
});
it("commits what was named, and pushes to the default branch only when told to", () => {
  expect(remoteControlArgs("gitCommit", ["p", " Fix it ", "s", { paths: ["src/a.ts"] }, "--amend"])).toEqual(["p", "Fix it", "s", { paths: ["src/a.ts"] }]);
  expect(remoteControlArgs("gitCommit", ["p", "Fix it", null, { staged: true }])).toEqual(["p", "Fix it", undefined, { staged: true }]);
  expect(() => remoteControlArgs("gitCommit", ["p", " ", "s", { staged: true }])).toThrow("commit message");
  expect(() => remoteControlArgs("gitCommit", ["p", "Fix it", "s", { paths: "all" }])).toThrow();
  expect(remoteControlArgs("gitPush", ["p", "s", true, "--force"])).toEqual(["p", "s", true]);
  // What was left out arrives as null.
  expect(remoteControlArgs("gitPush", ["p", null, null])).toEqual(["p", undefined, false]);
  expect(remoteControlArgs("gitCommit", ["p", "Fix it", null, null])).toEqual(["p", "Fix it", undefined, { staged: true }]);
  expect(() => remoteControlArgs("gitPush", ["p", "s", "yes"])).toThrow();
});
it("lets this computer's own terminal use the person's defaults, and nothing it was not given a word for", () => {
  const caller = { transport: "terminal" as const };
  expect(remoteControlArgs("resolveApproval", ["a", "approved_session"], caller)).toEqual(["a", "approved_session"]);
  expect(() => remoteControlArgs("resolveApproval", ["a", "approved_always"], caller)).toThrow();
  const input = { projectId: "p", agentId: "claude", title: "New", permissionProfile: "full", workingDirectory: "/", workspaceMode: "worktree" };
  const [made] = remoteControlArgs("createSession", [input], caller) as [Record<string, unknown>];
  // How much an agent may do is set in the app, so asking for more from a terminal is dropped.
  expect(made).toMatchObject({ projectId: "p", agentId: "claude", title: "New", workspaceMode: "worktree" });
  expect(made).not.toHaveProperty("permissionProfile");
  expect(made).not.toHaveProperty("workingDirectory");
  // An agent's own use of the command says so. A paired device has no such word.
  expect(remoteControlArgs("createSession", [{ ...input, startedFrom: "t" }], caller)[0]).toMatchObject({ startedFrom: "t" });
  expect(remoteControlArgs("createSession", [{ ...input, startedFrom: "t" }])[0]).not.toHaveProperty("startedFrom");
  expect(remoteControlArgs("createSession", [{ ...input, workspaceMode: "elsewhere" }], caller)[0]).not.toHaveProperty("workspaceMode");
});
