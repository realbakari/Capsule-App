import { expect, it } from "vitest";
import type { ApprovalRequest, LogNote, Run, UpdateCheck } from "@capsule/shared";
import { ActivityLog } from "./activity-log";

function log() {
  const notes: LogNote[] = [];
  return { notes, said: () => notes.map(({ text, detail }) => detail ? `${text} (${detail})` : text), activity: new ActivityLog((note) => notes.push(note), (id) => id === "codex" ? "Codex" : "The agent") };
}
const run = (patch: Partial<Run>) => ({ id: "r1", sessionId: "s1", projectId: "p1", agentId: "codex", prompt: "my private words", status: "running",
  createdAt: "2026-12-31T08:00:00.000Z", updatedAt: "2026-12-31T08:02:05.000Z", ...patch }) as Run;

it("tells a turn once when it starts and once when it ends, with how long and why, and never what was asked", () => {
  const { activity, notes, said } = log();
  for (const status of ["running", "running", "approval_required", "running", "failed", "failed"] as const) activity.turn(run({ status, error: status === "failed" ? "Usage limit reached." : undefined, result: "private answer" }));
  expect(said()).toEqual(["Codex started a turn", "Codex failed after 2m 5s (Usage limit reached.)"]);
  expect(notes.map((note) => [note.level, note.sessionId])).toEqual([[undefined, "s1"], ["error", "s1"]]);
  // A turn that ended before this launch is not news.
  activity.turn(run({ id: "old", status: "completed" }));
  expect(notes).toHaveLength(2);
  expect(JSON.stringify(notes)).not.toContain("private");
});

it("tells what was asked for in kind and how it was answered, not the command", () => {
  const { activity, said } = log();
  const approval = { id: "a", runId: "r1", agentId: "codex", agentName: "Codex", action: "Run a command", target: "curl -H 'key: abc'", reason: "because", status: "pending", createdAt: "" } as ApprovalRequest;
  activity.approval(approval, "s1"); activity.approval(approval, "s1"); activity.approval({ ...approval, status: "denied" }, "s1");
  expect(said()).toEqual(["Codex asked for approval (Run a command)", "Denied: Codex’s request"]);
});

it("follows an update from found to restarted, without its progress", () => {
  const { activity, said } = log();
  const at = (patch: Partial<UpdateCheck>) => activity.update({ state: "unknown", current: "0.25.1", latest: "0.26.0", ...patch });
  at({ state: "checking" }); at({ state: "update-available" });
  for (const percent of [1, 50, 99]) at({ state: "downloading", percent });
  at({ state: "ready-to-install" }); at({ state: "ready-to-install", waiting: "your agents finish" }); at({ state: "installing" });
  at({ state: "ready-to-install", retry: "install", detail: "The disk is full." });
  expect(said()).toEqual(["Capsule 0.26.0 is available", "Downloading Capsule 0.26.0", "Capsule 0.26.0 is ready to install",
    "Capsule 0.26.0 installs when your agents finish", "Restarting to install Capsule 0.26.0", "Could not restart to install Capsule 0.26.0 (The disk is full.)"]);
});

it("tells when a device is paired or removed, and names what did not work in words", () => {
  const { activity, said } = log();
  const phone = { id: "d1", label: "iPhone" };
  activity.devices({ reach: "off" }); activity.devices({ reach: "network", devices: [] });
  activity.devices({ reach: "network", devices: [phone] }); activity.devices({ reach: "network", devices: [phone] }); activity.devices({ reach: "off", devices: [] });
  activity.refused("capsule:gitCreatePullRequest", new Error("No remote."));
  expect(said()).toEqual(["Remote access turned on (This network)", "iPhone was paired", "Remote access turned off", "iPhone was removed", "Did not work: git create pull request (No remote.)"]);
});

it("keeps a paired device through a quit, and says nothing of it on the next start", () => {
  const phone = { id: "d1", label: "iPhone" };
  const { activity, said } = log();
  activity.devices({ reach: "off" });
  activity.devices({ reach: "network", devices: [phone] });
  activity.devices({ reach: "off" });
  activity.devices({ reach: "network", devices: [phone] });
  expect(said()).toEqual(["Remote access turned on (This network)", "Remote access turned off", "Remote access turned on (This network)"]);
});
