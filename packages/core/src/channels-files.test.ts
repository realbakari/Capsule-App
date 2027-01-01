import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { ChannelOp, MessageAttachment } from "@capsule/shared";
import { CapsuleEngine } from "./engine.js";

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { for (const dispose of cleanup.splice(0)) await dispose(); });

/** A channel with one agent, and a folder where Capsule keeps what was pasted. */
async function open() {
  const profile = mkdtempSync(path.join(tmpdir(), "capsule-channel-files-"));
  const saved = path.join(profile, "attachments");
  mkdirSync(saved);
  const engine = new CapsuleEngine({ databasePath: path.join(profile, "state.sqlite"), userDataDir: profile, autoConnect: false, attachments: { directory: saved, usedByDraft: async () => false } });
  cleanup.push(async () => { await engine.stop(); rmSync(profile, { recursive: true, force: true }); });
  await engine.start();
  // Not the profile: the mock agent's answer names files it finds in the project.
  const site = path.join(profile, "site");
  mkdirSync(site);
  const project = engine.createProject({ name: "Site", workingDirectory: site });
  const { channel } = await engine.createChannel({ name: "launch", topic: "", members: [{ projectId: project.id, harnessId: "claude" }] });
  const claude = channel.members[0]!.sessionId;
  const file = (name: string, size = 3, directory = saved): MessageAttachment => {
    const target = path.join(directory, `${randomUUID()}-${name}`);
    writeFileSync(target, Buffer.alloc(size));
    return { name, path: target, size, mimeType: "image/png", thumbnail: "data:image/png;base64,AA==" };
  };
  return {
    engine, channel, claude, file, profile,
    say: (text: string, more: Partial<Extract<ChannelOp, { type: "post" }>> = {}) => engine.updateChannel(channel.id, { type: "post", text, ...more }),
    posts: () => engine.readChannel(channel.id).posts,
    sent: () => engine.repos.listMessages(claude).filter((message) => message.role === "user"),
    done: (turns: number) => vi.waitFor(() => expect(engine.listRuns(claude).filter((run) => run.status === "completed")).toHaveLength(turns), { timeout: 15_000 }),
  };
}

it("gives the agent a message names its picture, and keeps it with the message", async () => {
  const f = await open();
  const shot = f.file("shot.png");
  await f.say("@claude this looks wrong", { files: [shot] });
  const post = f.posts()[0]!;
  // The preview was only for the window that attached it.
  expect(post.files).toEqual([{ name: "shot.png", path: shot.path, size: 3, mimeType: "image/png" }]);
  await f.done(1);
  expect(f.sent()[0]).toMatchObject({ content: expect.stringContaining("> @claude this looks wrong\n> Attached: shot.png"), attachments: [{ name: "shot.png", path: shot.path }] });
  expect(f.engine.channelPicturePath(f.channel.id, post.seq, 0)).toBe(shot.path);
  expect([f.engine.channelPicturePath(f.channel.id, post.seq, 1), f.engine.channelPicturePath("other", post.seq, 0)]).toEqual([undefined, undefined]);
  // Anyone else here reads where it is.
  expect(await f.engine.callTeamTool(f.claude, "channel_read", { thread: post.seq })).toMatchObject({ data: [{ files: [{ name: "shot.png", path: shot.path }] }, {}] });
});

it("sends files without words, named by the file wherever the message is shortened", async () => {
  const f = await open();
  await f.say("@claude look at the header");
  const root = f.posts()[0]!.seq;
  await f.done(1);
  const { last } = await f.say("", { replyTo: root, files: [f.file("header.png")] });
  expect(last).toMatchObject({ from: "you", text: "header.png" });
  await f.done(2);
  expect(f.sent()[1]!.content).toContain(":\n> Attached: header.png");
});

it("hands over the files of every message that waited, without one deleted since", async () => {
  const f = await open();
  await f.say("@claude [long] draft the page");
  const [first, second, gone] = [f.file("first.png"), f.file("second.png"), f.file("gone.png")];
  await f.say("@claude use this", { files: [first] });
  await f.say("@claude not this", { files: [gone] });
  rmSync(gone.path);
  await f.say("@claude and this", { files: [second] });
  expect(f.engine.getFollowUps(f.claude).queue.map((item) => item.attachments.map((file) => file.name))).toEqual([["first.png", "second.png"]]);
});

it("refuses a file that is gone or too large, before anything is written", async () => {
  const f = await open();
  await expect(f.say("@claude look", { files: [{ ...f.file("a.png"), path: path.join(f.profile, "missing.png") }] })).rejects.toThrow("moved or deleted");
  const large = path.join(f.profile, "log.txt");
  writeFileSync(large, Buffer.alloc(3 * 1024 * 1024));
  await expect(f.say("@claude look", { files: [{ name: "log.txt", path: large, size: 1 }] })).rejects.toThrow("up to 2 MB");
  expect(f.posts()).toEqual([]);
});

it("removes what was pasted with the channel, and never the person's own file", async () => {
  const f = await open();
  const pasted = f.file("pasted.png"), own = f.file("own.png", 3, f.profile);
  await f.say("Two pictures", { files: [pasted, own] });
  // The agent's conversation still shows one of them.
  const shared = f.file("shared.png");
  await f.say("@claude look", { files: [shared] });
  await f.done(1);
  await f.engine.deleteChannel(f.channel.id);
  expect([pasted, own, shared].map((file) => existsSync(file.path))).toEqual([false, true, true]);
  await f.engine.deleteSession(f.claude);
  expect(existsSync(shared.path)).toBe(false);
});

it("keeps a file the channel shows when the conversation that had it goes", async () => {
  const f = await open();
  const shot = f.file("shot.png");
  await f.say("@claude look", { files: [shot] });
  await f.done(1);
  await f.engine.deleteSession(f.claude);
  expect(existsSync(shot.path)).toBe(true);
});
