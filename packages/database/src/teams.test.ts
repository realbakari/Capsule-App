import type { Team } from "@capsule/shared";
import { afterEach, describe, expect, it } from "vitest";
import { CapsuleDatabase } from "./database.js";
import { CapsuleRepositories } from "./repositories.js";

const open: CapsuleDatabase[] = [];
afterEach(() => { for (const db of open.splice(0)) db.close(); });

const at = "2026-01-01T00:00:00.000Z";
function connect() {
  const db = new CapsuleDatabase(":memory:");
  open.push(db);
  db.sqlite.exec(`INSERT INTO workspaces (id, name, created_at, updated_at) VALUES ('w', 'Local', 'x', 'x');
    INSERT INTO projects (id, workspace_id, name, created_at, updated_at) VALUES ('p', 'w', 'One', 'x', 'x'), ('q', 'w', 'Two', 'x', 'x');`);
  return { db, repos: new CapsuleRepositories(db) };
}
const team = (id: string, projectId: string): Team => ({ id, projectId, goal: "Go", members: [], wakes: 0, createdAt: at });
const say = (teamId: string, text: string) => ({ teamId, from: "you", text, mentions: ["codex"], createdAt: at });

describe("notes and teams", () => {
  it("keeps a note's author through an edit", () => {
    const { repos } = connect();
    const note = { id: "n", projectId: "p", text: "Use tabs", state: "suggested" as const, from: { sessionId: "s", harnessId: "codex" as const }, createdAt: at, updatedAt: at };
    repos.saveProjectNote(note);
    repos.saveProjectNote({ ...note, state: "kept", text: "Use tabs here" });
    expect(repos.listProjectNotes("p")).toEqual([{ ...note, state: "kept", text: "Use tabs here" }]);
    expect(repos.listProjectNotes("q")).toEqual([]);
  });

  it("numbers messages across teams and reads the newest after a place, oldest first", () => {
    const { repos } = connect();
    repos.saveTeam(team("t", "p"));
    const first = repos.appendTeamMessage(say("t", "one"));
    repos.appendTeamMessage(say("other", "elsewhere"));
    const third = repos.appendTeamMessage(say("t", "three"));
    expect(third.seq).toBeGreaterThan(first.seq);
    expect(repos.listTeamMessages("t").map((message) => message.text)).toEqual(["one", "three"]);
    expect(repos.listTeamMessages("t", first.seq)).toEqual([third]);
    expect(repos.listTeamMessages("t", 0, 1).map((message) => message.text)).toEqual(["three"]);
  });

  it("pages a channel by the posts that begin a thread, and keeps tasks and threads apart", () => {
    const { repos } = connect();
    repos.saveTeam({ ...team("c", ""), name: "launch" });
    const [first, task] = [repos.appendTeamMessage(say("c", "one")), repos.appendTeamMessage({ ...say("c", "do it"), task: { state: "open", owner: "codex" } })];
    const reply = repos.appendTeamMessage({ ...say("c", "on it"), from: "codex", thread: task.seq, mentions: ["you"], runId: "run-1" });
    repos.appendTeamMessage({ ...say("d", "elsewhere"), thread: task.seq });
    expect(repos.listTeamPosts("c", 9)).toEqual([{ ...first, replies: 0 }, { ...task, replies: 1, lastReply: { seq: reply.seq, at, from: "codex", text: "on it", runId: "run-1" } }]);
    expect(repos.listTeamPosts("c", 1).map((post) => post.text)).toEqual(["do it"]);
    expect(repos.listTeamThread("c", task.seq)).toEqual([task, reply]);
    expect(repos.getTeamMessage("d", task.seq)).toBeUndefined();
    expect([0, reply.seq].map((after) => repos.countTeamUnread("c", after))).toEqual([{ unread: 1, asked: 1 }, { unread: 0, asked: 0 }]);
    repos.saveTeamTask("c", task.seq, { state: "done", owner: "codex", result: "Done" });
    const next = repos.appendTeamMessage({ ...say("c", "next"), task: { state: "open" } });
    expect(repos.listTeamTasks("c").map((item) => [item.seq, item.task!.state])).toEqual([[next.seq, "open"], [task.seq, "done"]]);
    repos.deleteProject("p");
    expect(repos.listTeams()).toHaveLength(1);
    repos.deleteTeam("c");
    expect([repos.listTeams(), repos.listTeamMessages("c")]).toEqual([[], []]);
    expect(repos.listTeamMessages("d")).toHaveLength(1);
  });

  it("deletes a project's notes, teams and boards with it, and no other's", () => {
    const { repos } = connect();
    for (const [id, projectId] of [["t", "p"], ["u", "q"]] as const) {
      repos.saveTeam(team(id, projectId));
      repos.appendTeamMessage(say(id, "hello"));
      repos.saveProjectNote({ id: `n-${id}`, projectId, text: "Use tabs", state: "kept", createdAt: at, updatedAt: at });
    }
    repos.deleteProject("p");
    expect(repos.listTeams().map((item) => item.id)).toEqual(["u"]);
    expect(repos.listTeamMessages("t")).toEqual([]);
    expect(repos.listTeamMessages("u")).toHaveLength(1);
    expect([repos.listProjectNotes("p").length, repos.listProjectNotes("q").length]).toEqual([0, 1]);
  });
});
