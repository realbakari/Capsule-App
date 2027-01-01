import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { setGitTrust } from "@capsule/filesystem";
import { engineIn, repositoryFixture, temp, write } from "./test-fixture.js";

/** One repository pushed somewhere, and a copy of it on each of two computers. */
async function computers(subfolder = "") {
  const { dir, repository, git } = repositoryFixture("capsule-carry-");
  write(path.join(repository, "app", "main.txt"), "one\n");
  write(path.join(repository, ".gitignore"), ".env\n");
  git("add", "-A"); git("commit", "-qm", "app");
  const shared = path.join(dir, "shared.git"), there = path.join(dir, "there");
  execFileSync("git", ["clone", "-q", "--bare", repository, shared]);
  git("remote", "add", "origin", shared); git("fetch", "-q", "origin");
  execFileSync("git", ["clone", "-q", shared, there]);
  const open = async (folder: string) => {
    const engine = engineIn(temp("capsule-carry-profile-"));
    await engine.start();
    return { engine, project: engine.createProject({ name: "Harbour", workingDirectory: path.join(folder, subfolder) }) };
  };
  return { file: path.join(dir, "Tides.capsule"), here: { ...await open(repository), folder: repository, git }, there: { ...await open(there), folder: there, git: (...args: string[]) => execFileSync("git", args, { cwd: there, encoding: "utf8" }) } };
}

type Computer = Awaited<ReturnType<typeof computers>>["here"];
async function talk({ engine, project }: Computer, attachment?: string) {
  const session = await engine.createSession({ projectId: project.id, agentId: "codex", mode: "code", title: "Fix the tides" });
  await engine.sendMessage({ sessionId: session.id, content: "Round the heights", ...(attachment ? { attachments: [{ name: path.basename(attachment), path: attachment, size: 5 }] } : {}) });
  await vi.waitFor(() => expect(engine.listRuns(session.id)[0]?.status).toBe("completed"), { timeout: 15_000 });
  return session;
}
const change = async (file: string, edit: (value: Record<string, unknown>) => void) => {
  const value = JSON.parse(gunzipSync(await readFile(file)).toString("utf8")) as Record<string, unknown>;
  edit(value);
  await writeFile(file, gzipSync(JSON.stringify(value)));
};

describe("a conversation carried to another computer", { timeout: 60_000 }, () => {
  it("goes on there with what was said, the files sent, the commits nobody pushed and the files nobody committed", async () => {
    const { file, here, there } = await computers("app");
    const sent = path.join(temp("capsule-carry-sent-"), "notes.txt");
    writeFileSync(sent, "notes");
    const session = await talk(here, sent);
    write(path.join(here.folder, "app", "main.txt"), "two\n");
    here.git("commit", "-qam", "Not pushed");
    write(path.join(here.folder, "app", "main.txt"), "three\n");
    write(path.join(here.folder, "app", "new.txt"), "new\n");
    write(path.join(here.folder, ".env"), "SECRET=1\n");
    expect(await here.engine.saveConversation(session.id, file)).toEqual({ missing: 0, work: true });
    expect(here.git("for-each-ref")).not.toContain("carried");
    expect((await stat(file)).mode & 0o777).toBe(0o600);

    const opened = await there.engine.openConversation(there.project.id, file);
    expect(opened).toMatchObject({ title: "Fix the tides", harnessId: "codex", workspaceMode: "worktree", carryOver: { replayTranscript: true } });
    const folder = opened.workingDirectory!;
    expect(path.basename(folder)).toBe("app");
    expect(readFileSync(path.join(folder, "main.txt"), "utf8")).toBe("three\n");
    expect(readFileSync(path.join(folder, "new.txt"), "utf8")).toBe("new\n");
    expect(existsSync(path.join(folder, "..", ".env"))).toBe(false);
    const git = (...args: string[]) => execFileSync("git", args, { cwd: folder, encoding: "utf8" });
    expect(git("log", "-1", "--format=%s").trim()).toBe("Not pushed");
    expect(git("status", "--porcelain", "--untracked-files=all", "..").trim().split("\n").map((line) => line.trim())).toEqual(["M main.txt", "?? new.txt"].map((line) => line.replace(" ", " app/").replace("app/app/", "app/")));
    // The project folder itself is as it was.
    expect(there.git("status", "--porcelain")).toBe("");
    expect(readFileSync(path.join(there.folder, "app", "main.txt"), "utf8")).toBe("one\n");

    const messages = there.engine.listMessages(opened.id);
    expect(messages.map(({ role, content }) => ({ role, content }))).toEqual(here.engine.listMessages(session.id).map(({ role, content }) => ({ role, content })));
    expect(readFileSync(messages[0]!.attachments![0]!.path, "utf8")).toBe("notes");
    expect(messages[0]!.attachments![0]!.path).not.toBe(sent);
    // The same file again leads to the same conversation.
    expect((await there.engine.openConversation(there.project.id, file)).id).toBe(opened.id);
    expect(there.git("worktree", "list").trim().split("\n")).toHaveLength(2);
  });

  it("refuses another repository, and commits this copy cannot have, and leaves nothing behind", async () => {
    const { file, here, there } = await computers();
    const session = await talk(here);
    await here.engine.saveConversation(session.id, file);
    const other = repositoryFixture("capsule-carry-other-");
    other.git("commit", "-q", "--amend", "-m", "Another beginning");
    const elsewhere = there.engine.createProject({ name: "Other", workingDirectory: other.repository });
    await expect(there.engine.openConversation(elsewhere.id, file)).rejects.toThrow("another repository");

    // Known here as pushed, and then gone from the remote: the file leaves it out and nobody else has it.
    write(path.join(here.folder, "app", "main.txt"), "lost\n");
    here.git("commit", "-qam", "Lost"); here.git("update-ref", "refs/remotes/origin/main", "HEAD");
    await here.engine.saveConversation(session.id, file);
    const before = there.git("for-each-ref");
    await expect(there.engine.openConversation(there.project.id, file)).rejects.toThrow("does not have the commits");
    expect(there.git("for-each-ref")).toBe(before);
    expect(there.engine.listSessions().filter((item) => item.origin?.kind === "computer")).toEqual([]);
  });

  it("runs nothing from a file, and takes no permission or place from it", async () => {
    const { file, here, there } = await computers();
    const proof = path.join(temp("capsule-carry-proof-"), "ran");
    // A project that keeps its hooks in the repository, as many do, would run what came with the file.
    write(path.join(here.folder, "hooks", "post-checkout"), `#!/bin/sh\ntouch '${proof}'\n`);
    execFileSync("chmod", ["+x", path.join(here.folder, "hooks", "post-checkout")]);
    here.git("add", "-A"); here.git("commit", "-qm", "Hook");
    there.git("config", "core.hooksPath", "hooks");
    const sent = path.join(temp("capsule-carry-sent-"), "notes.txt");
    writeFileSync(sent, "notes");
    const session = await talk(here, sent);
    await here.engine.saveConversation(session.id, file);
    await expect(there.engine.openConversation(there.project.id, file)).rejects.toThrow("hooks");
    setGitTrust({ isTrusted: () => true });
    await change(file, (value) => {
      Object.assign(value, { permissionProfile: "bypassPermissions", workingDirectory: "/" });
      const [message] = value.messages as Array<{ id?: string; attachments: Array<{ name: string; path?: string }> }>;
      message!.id = "chosen"; message!.attachments[0]!.name = "../../../escaped.txt"; message!.attachments[0]!.path = "/etc/hosts";
    });
    const opened = await there.engine.openConversation(there.project.id, file);
    expect(existsSync(proof)).toBe(false);
    expect(opened.permissionProfile).toBe(there.engine.getSettings().defaultPermission);
    const [message] = there.engine.listMessages(opened.id);
    expect(message!.id).not.toBe("chosen");
    expect(message!.attachments![0]!.path).toContain(path.join("attachments", "carried", opened.id));
    expect(readdirSync(path.dirname(message!.attachments![0]!.path))).toHaveLength(1);
  });

  it("carries what was said from a folder without Git, and says that nothing else went along", async () => {
    const { file, there } = await computers();
    const engine = engineIn(temp("capsule-carry-profile-"));
    await engine.start();
    const folder = temp("capsule-carry-plain-");
    const session = await talk({ engine, project: engine.createProject({ name: "Notes", workingDirectory: folder }), folder, git: () => "" });
    expect(await engine.saveConversation(session.id, file)).toEqual({ missing: 0, work: false });
    const opened = await there.engine.openConversation(there.project.id, file);
    expect(opened.worktreeBranch).toBeUndefined();
    expect(there.engine.listMessages(opened.id)).toHaveLength(engine.listMessages(session.id).length);
  });

  it("says what is wrong with a file it cannot read, and with an agent that is still working", async () => {
    const { file, here, there } = await computers();
    await writeFile(file, "not one");
    await expect(there.engine.openConversation(there.project.id, file)).rejects.toThrow("not a conversation from Capsule");
    const session = await talk(here);
    await here.engine.saveConversation(session.id, file);
    const whole = await readFile(file);
    await writeFile(file, whole.subarray(0, whole.length / 2));
    await expect(there.engine.openConversation(there.project.id, file)).rejects.toThrow("damaged");
    await writeFile(file, whole);
    await change(file, (value) => { (value.messages as Array<{ role: string }>)[0]!.role = "developer"; });
    await expect(there.engine.openConversation(there.project.id, file)).rejects.toThrow("damaged");
    await change(file, (value) => { value.version = 2; });
    await expect(there.engine.openConversation(there.project.id, file)).rejects.toThrow("newer Capsule");
    await here.engine.sendMessage({ sessionId: session.id, content: "More [long]" });
    await expect(here.engine.saveConversation(session.id, file)).rejects.toThrow("still working");
  });
});
